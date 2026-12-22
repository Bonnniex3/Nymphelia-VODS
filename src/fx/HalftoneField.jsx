import { useEffect, useRef, useState } from "react";
import { getDpr } from "./dpr.js";
import { reportSoftware, useLiteFx } from "./perf.js";
import { watchActivity } from "./observe.js";
import { getPointer, subscribePointer } from "./pointer.js";
import { fadeIn, scheduleTask } from "./schedule.js";

/*
 * HalftoneField: the living dot-matrix behind the whole site. This half watches the page
 * (size, scroll, pointer, visibility) and passes it on; halftone.js draws, in a worker wherever
 * the browser can hand it a canvas.
 */

const MAX_DPR = 1.5;
const UPDATE_GAP = 25; // ms between pointer or scroll updates: one per frame drawn
const START_TIMEOUT = 3000; // ms the other effects wait for this one

const BASE_STYLE = {
  position: "fixed",
  inset: 0,
  width: "100%",
  height: "100%",
  pointerEvents: "none",
};

const canUseWorker = () =>
  typeof Worker === "function" &&
  typeof OffscreenCanvas === "function" &&
  typeof HTMLCanvasElement.prototype.transferControlToOffscreen === "function";

/**
 * Start drawing in a new canvas inside `host`. `on(type, value)` gets what halftone.js reports.
 * Returns `{ send(type, ...args), stop() }`.
 */
function startInWorker(host, options, on) {
  const canvas = addCanvas(host);
  const worker = new Worker(new URL("./halftone.worker.js", import.meta.url), { type: "module" });
  worker.onmessage = ({ data }) => on(...data);
  worker.onerror = (e) => {
    e.preventDefault();
    on("failed");
  };
  const offscreen = canvas.transferControlToOffscreen();
  worker.postMessage(["start", offscreen, options], [offscreen]);
  return {
    canvas,
    send: (...message) => worker.postMessage(message),
    stop() {
      worker.terminate(); // takes its WebGL context with it
      canvas.remove();
    },
  };
}

function startOnPage(host, options, on) {
  const canvas = addCanvas(host);
  const queue = [];
  let field = null;
  let stopped = false;
  import("./halftone.js").then(
    ({ createHalftone }) => {
      if (stopped) return;
      field = createHalftone(canvas, { ...options, report: on });
      for (const [type, ...args] of queue) field[type](...args);
    },
    () => on("failed"),
  );
  return {
    canvas,
    send: (type, ...args) => (field ? field[type](...args) : queue.push([type, ...args])),
    stop() {
      stopped = true;
      field?.dispose();
      canvas.remove();
    },
  };
}

function addCanvas(host) {
  const canvas = document.createElement("canvas");
  canvas.style.cssText = "display:block;width:100%;height:100%";
  return host.appendChild(canvas);
}

/**
 * Full-page WebGL dot-matrix background. Fixed, transparent, pointer-events none: put the page
 * background colour behind it and use `className` for z-index.
 */
export default function HalftoneField({ className, cell = 14, intensity = 1 }) {
  const hostRef = useRef(null);
  const still = useLiteFx(); // still frame: reduced motion or lite effects
  const shown = useRef(false);
  const [noGL, setNoGL] = useState(false);
  const pitch = Math.max(4, cell);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return undefined;
    let field = null;
    let settle = null; // lets the next effect start
    let active = false;

    const sendSize = () => {
      // A single still frame doesn't need hi-dpi.
      field?.send("size", host.clientWidth || window.innerWidth, host.clientHeight || window.innerHeight, getDpr(still ? 1 : MAX_DPR));
    };
    let scrollTimer = 0;
    const sendScroll = () => {
      scrollTimer = 0;
      field?.send("scroll", window.scrollY);
    };
    const onScroll = () => {
      scrollTimer ||= setTimeout(sendScroll, UPDATE_GAP);
    };
    let pointerTimer = 0;
    const sendPointer = () => {
      clearTimeout(pointerTimer);
      pointerTimer = 0;
      const p = getPointer();
      field?.send("pointer", p.x, p.y, p.active);
    };
    const onMove = () => {
      pointerTimer ||= setTimeout(sendPointer, UPDATE_GAP);
    };

    const start = (run, fallback) => {
      field = run(host, { pitch, intensity, still }, (type, value) => {
        if (type === "software") reportSoftware(value);
        else if (type === "ready") {
          if (!shown.current) fadeIn(field.canvas);
          shown.current = true;
          settle?.();
        } else {
          field.stop();
          field = null;
          fallback();
        }
      });
      sendSize();
      sendScroll();
      field.send("active", active);
    };
    const giveUp = () => {
      settle?.();
      setNoGL(true);
    };

    const cancelStart = scheduleTask(
      () =>
        new Promise((resolve) => {
          settle = resolve;
          setTimeout(resolve, START_TIMEOUT);
          if (canUseWorker()) start(startInWorker, () => start(startOnPage, giveUp));
          else start(startOnPage, giveUp);
        }),
      { order: -1 }, // behind everything, and it answers the acceleration check for the rest
    );

    const ro = new ResizeObserver(sendSize);
    ro.observe(host);
    window.addEventListener("resize", sendSize); // catches DPR changes (zoom, monitor swap)
    if (!still) window.addEventListener("scroll", onScroll, { passive: true });
    const unsubPointer = still
      ? null
      : subscribePointer({
          move: onMove,
          leave: sendPointer,
          down: (p) => {
            sendPointer();
            field?.send("tap", p.x, p.y);
          },
        });
    const unwatch = watchActivity(null, (on) => {
      active = on;
      field?.send("active", on);
    });

    return () => {
      cancelStart();
      settle?.();
      clearTimeout(pointerTimer);
      clearTimeout(scrollTimer);
      ro.disconnect();
      window.removeEventListener("resize", sendSize);
      window.removeEventListener("scroll", onScroll);
      unsubPointer?.();
      unwatch();
      field?.stop();
      field = null;
    };
  }, [pitch, intensity, still]);

  return (
    <div
      ref={hostRef}
      aria-hidden="true"
      className={className}
      style={
        noGL
          ? {
              ...BASE_STYLE,
              backgroundImage: "radial-gradient(circle, rgba(247,143,196,0.1) 0 1.2px, transparent 1.7px)",
              backgroundSize: `${pitch}px ${pitch}px`,
              backgroundPosition: "center top",
            }
          : BASE_STYLE
      }
    />
  );
}
