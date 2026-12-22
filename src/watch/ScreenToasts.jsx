import { useLayoutEffect, useRef } from "react";
import { History, VolumeX, X } from "lucide-react";
import { clock } from "./time";
import { EASE } from "../lib/anim";
import { useReducedMotion } from "../lib/hooks";
import Presence from "../ui/Presence";

const FROM = { opacity: 0, transform: "translateX(-10px) scale(0.96)" };

function Toast({ show, icon: Icon, children, action, onAction, onDismiss }) {
  return (
    <Presence
      show={show}
      from={FROM}
      duration={300}
      calm
      role="status"
      className="pointer-events-auto flex items-center gap-2 rounded-full border border-line-strong bg-void/90 py-1 pr-1 pl-3 font-dot text-[12px] text-blush shadow-[0_10px_30px_-10px_rgb(0_0_0/0.9),0_0_20px_-8px_rgb(247_143_196/0.5)]"
    >
      <Icon className="size-3.5 shrink-0 text-petal" strokeWidth={2.4} />
      <span className="whitespace-nowrap">{children}</span>
      <button
        type="button"
        onClick={onAction}
        className="rounded-full bg-petal/15 px-2.5 py-1 text-petal transition-colors hover:bg-petal hover:text-void"
      >
        {action}
      </button>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="dismiss"
        className="grid size-6 place-items-center rounded-full text-mute transition-colors hover:bg-panel-3 hover:text-cream"
      >
        <X className="size-3.5" strokeWidth={2.4} />
      </button>
    </Presence>
  );
}

// When a toast above leaves (or one arrives), glide the others into their new place.
function useGlide(ref, still) {
  const tops = useRef(new Map());
  useLayoutEffect(() => {
    const seen = new Map();
    const measure = () => {
      for (const el of ref.current.children) {
        const top = el.offsetTop;
        const from = tops.current.get(el);
        if (!still && from != null && from !== top) {
          el.animate?.([{ transform: `translateY(${from - top}px)` }, { transform: "none" }], { duration: 300, easing: EASE, composite: "add" });
        }
        seen.set(el, top);
      }
      tops.current = seen;
    };
    measure();
    // A toast leaves the DOM when its exit ends, without this component re-rendering.
    const observer = new MutationObserver(measure);
    observer.observe(ref.current, { childList: true });
    return () => observer.disconnect();
  });
}

// Little notices pinned to the top-left of the screen ("resumed at…", "sound off").
export default function ScreenToasts({ resumeAt, muted, onStartOver, onUnmute, onDismiss }) {
  const ref = useRef(null);
  useGlide(ref, useReducedMotion());
  return (
    <div ref={ref} className="pointer-events-none absolute top-2.5 left-2.5 z-20 flex max-w-[calc(100%-1.25rem)] flex-col items-start gap-2 sm:top-3.5 sm:left-3.5">
      <Toast show={resumeAt != null} icon={History} action="start over" onAction={onStartOver} onDismiss={() => onDismiss("resume")}>
        resumed at <span className="text-petal">{clock(resumeAt)}</span>
      </Toast>
      <Toast show={muted} icon={VolumeX} action="unmute" onAction={onUnmute} onDismiss={() => onDismiss("muted")}>
        sound off
      </Toast>
    </div>
  );
}
