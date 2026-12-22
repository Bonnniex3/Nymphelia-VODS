import { afterEach, beforeEach, expect, it, vi } from "vitest";

const listeners = {};
let frame;

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  frame = null;
  vi.stubGlobal("requestAnimationFrame", (fn) => ((frame = fn), 1));
  vi.stubGlobal("cancelAnimationFrame", () => (frame = null));
  vi.stubGlobal("IntersectionObserver", undefined);
  vi.stubGlobal("window", { addEventListener: (type, fn) => (listeners[type] = fn) });
  vi.stubGlobal("document", { hidden: false, fullscreenElement: null, addEventListener: (type, fn) => (listeners[type] = fn), removeEventListener() {} });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const element = (...names) => {
  const el = { isConnected: true };
  const anims = names.map((animationName) => ({
    animationName,
    effect: { target: el, pseudoElement: null, getTiming: () => ({ iterations: Infinity }) },
    currentTime: 0,
    playState: "running",
    pause() {
      this.playState = "paused";
    },
    play() {
      this.playState = "running";
    },
  }));
  el.getAnimations = () => anims;
  return { el, anims };
};
const draw = (now) => {
  const fn = frame;
  frame = null;
  fn?.(now);
};

it("steps gradient animations itself and leaves the others alone", async () => {
  const { steadyCssAnimations } = await import("./steadyCss.js");
  steadyCssAnimations();
  const { el, anims } = element("holo-pan", "spin");
  for (const animationName of ["holo-pan", "spin"]) listeners.animationstart({ target: el, animationName, pseudoElement: "" });
  expect(anims.map((a) => a.playState)).toEqual(["paused", "running"]);
  draw(1000);
  expect(anims[0].currentTime).toBeGreaterThan(0);
  expect(anims[1].currentTime).toBe(0);
});

it("lets go of an element that left the page, and rests in a hidden tab", async () => {
  const { steadyCssAnimations } = await import("./steadyCss.js");
  steadyCssAnimations();
  const { el, anims } = element("holo-pan");
  listeners.animationstart({ target: el, animationName: "holo-pan", pseudoElement: "" });
  document.hidden = true;
  listeners.visibilitychange();
  expect(frame).toBeNull();
  document.hidden = false;
  listeners.visibilitychange();
  el.isConnected = false;
  draw(1000);
  expect(anims[0].currentTime).toBe(0);
  vi.runAllTimers();
  expect(frame).toBeNull();
});

it("holds every ornament still while the page scrolls", async () => {
  const { anims, el } = element("holo-pan", "spin", "fade");
  anims[2].effect.getTiming = () => ({ iterations: 1 });
  document.getAnimations = () => anims;
  const { steadyCssAnimations } = await import("./steadyCss.js");
  steadyCssAnimations();
  listeners.animationstart({ target: el, animationName: "holo-pan", pseudoElement: "" });
  listeners.scroll();
  expect(anims.map((a) => a.playState)).toEqual(["paused", "paused", "running"]);
  expect(frame).toBeNull();
  vi.advanceTimersByTime(150);
  listeners.scroll();
  vi.advanceTimersByTime(150);
  expect(anims[1].playState).toBe("paused"); // still scrolling
  vi.advanceTimersByTime(100);
  expect(anims.map((a) => a.playState)).toEqual(["paused", "running", "running"]);
  draw(1000);
  expect(anims[0].currentTime).toBeGreaterThan(0);
});
