import { useSyncExternalStore } from "react";
import { probeContext } from "./glContext.js";
import { usePrefersReducedMotion } from "./media.js";

/*
 * Effects mode: "full" or "lite".
 *
 * Lite keeps the look but freezes the costly effects on a still frame (the same paths the
 * effects use for prefers-reduced-motion) and drops blur, sparkles and looping decoration.
 * It is picked automatically when the browser has no hardware acceleration, or when the page
 * keeps running under ~30 fps; the visitor's own choice (the "fx" toggle) always wins.
 * `<html data-fx="full|lite">` mirrors the mode for the CSS side.
 */

const MODE_KEY = "fx-mode"; // the visitor's choice: "full" | "lite"
const AUTO_KEY = "fx-auto"; // this session's frame-rate verdict: "lite"
const SOFTWARE_KEY = "fx-software"; // this session's acceleration check: "1" | "0"
const PROBE_AFTER = 10000; // ms

/** Median frame interval over the limit (ms) = the page is struggling. Needs enough samples. */
export function isSlow(frameTimes, limit = 34) {
  if (frameTimes.length < 60) return false;
  const sorted = [...frameTimes].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] > limit;
}

/** The visitor's choice beats anything automatic. */
export function resolveFx({ user, software, slow }) {
  if (user === "full" || user === "lite") return { lite: user === "lite", source: "user", reason: null };
  if (software) return { lite: true, source: "auto", reason: "no graphics acceleration" };
  if (slow) return { lite: true, source: "auto", reason: "running slowly" };
  return { lite: false, source: "auto", reason: null };
}

function read(area, key) {
  try {
    return window[area].getItem(key);
  } catch {
    return null;
  }
}

function write(area, key, value) {
  try {
    window[area].setItem(key, value);
  } catch {
    /* storage unavailable: the choice lasts until reload */
  }
}

let software = null; // unknown until probed
let state = resolveFx({ user: null, software: false, slow: false });
const listeners = new Set();

function update() {
  state = resolveFx({ user: read("localStorage", MODE_KEY), software: software === true, slow: read("sessionStorage", AUTO_KEY) === "lite" });
  document.documentElement.dataset.fx = state.lite ? "lite" : "full";
  for (const listener of listeners) listener();
}

/**
 * No hardware acceleration? The background finds out when it opens its WebGL context, so the
 * check costs no extra one; the answer is cached for the session.
 */
export function reportSoftware(value) {
  if (software === value) return;
  software = value;
  write("sessionStorage", SOFTWARE_KEY, value ? "1" : "0");
  update();
}

/**
 * Watch the frame rate once per session, after the page has settled. Two slow windows in a
 * row switch to lite (unless the visitor picked a mode themselves).
 */
function startFrameWatchdog() {
  if (state.source === "user" || state.lite) return;
  let strikes = 0;

  const sample = () => {
    const frames = [];
    let last = 0;
    const step = (now) => {
      const dt = now - last;
      // Skip the gap after a hidden tab comes back; rAF doesn't run while it's hidden.
      if (last && dt < 1000) frames.push(dt);
      last = now;
      if (frames.length < 90) requestAnimationFrame(step);
      else judge(frames);
    };
    requestAnimationFrame(step);
  };

  const judge = (frames) => {
    if (state.source === "user" || state.lite || !isSlow(frames)) return;
    strikes += 1;
    if (strikes < 2) return sample();
    write("sessionStorage", AUTO_KEY, "lite");
    update();
  };

  const begin = () => setTimeout(sample, 4000);
  if (document.readyState === "complete") begin();
  else window.addEventListener("load", begin, { once: true });
}

/** Call once before the first render, so the page never flashes the wrong mode. */
export function initFx() {
  if (typeof window === "undefined") return;
  const cached = read("sessionStorage", SOFTWARE_KEY);
  if (cached !== null) software = cached === "1";
  update();
  // Normally the background answers this with its own context; this covers it never starting.
  if (software === null) {
    setTimeout(() => {
      if (software === null) reportSoftware(probeContext(document.createElement("canvas")).software);
    }, PROBE_AFTER);
  }
  startFrameWatchdog();
}

/** The visitor's choice; remembered across visits. */
export function setFxMode(mode) {
  write("localStorage", MODE_KEY, mode);
  update();
}

const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
const getSnapshot = () => state;

/** `{ lite, source: "user" | "auto", reason, toggle }` */
export function useFx() {
  const fx = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  return { ...fx, toggle: () => setFxMode(fx.lite ? "full" : "lite") };
}

/** Effects show their still frame when lite is on or the OS asks for reduced motion. */
export function useLiteFx() {
  const { lite } = useFx();
  const reduced = usePrefersReducedMotion();
  return lite || reduced;
}
