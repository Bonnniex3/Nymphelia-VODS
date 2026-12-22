import { createLoop } from "./loop.js";
import { watchActivity } from "./observe.js";

/*
 * CSS animations that move a gradient (background-position, an angle property) can't run on
 * the compositor: each one restyles and repaints the page at the display's refresh rate, and
 * drags every other animation on the page along. These are paused as they start and stepped by
 * the effects' shared ticker instead, only while on screen. If this never runs, the plain CSS
 * animation does.
 *
 * The looping ornaments that do run on the compositor (twinkles, the spinning ring) cost nothing
 * until the page scrolls: then every frame restyles each of them. All of it holds still for as
 * long as the page is moving.
 */
const FPS = 30;
const STEPPED = new Set(["holo-pan", "holo-spin", "shimmer", "static-shift", "ping"]);
const SCROLL_REST = 200; // ms without a scroll event = it has stopped

const held = new Map(); // CSSAnimation → { el, onScreen }
let resting = []; // CSSAnimations on hold while the page scrolls
let rest = 0; // timer, set while scrolling
let lastScroll = 0;
let active = true; // tab visible, nothing in fullscreen
let io = null;

const alive = (anim, { el }) => el.isConnected && anim.playState !== "idle";

function release(anim, entry) {
  held.delete(anim);
  if (![...held.values()].some((other) => other.el === entry.el)) io?.unobserve(entry.el);
}

const loop = createLoop((_now, dt) => {
  // Read everything first, then write: reading playState after a write restyles the page.
  const moving = [];
  for (const [anim, entry] of held) {
    if (!alive(anim, entry)) release(anim, entry);
    else if (entry.onScreen) moving.push([anim, anim.currentTime + dt * 1000]);
  }
  for (const [anim, time] of moving) anim.currentTime = time;
  return moving.length > 0;
}, FPS);

function sync() {
  if (active && !rest && [...held.values()].some((entry) => entry.onScreen)) loop.start();
  else loop.stop();
}

function onStart({ target, animationName, pseudoElement }) {
  if (!STEPPED.has(animationName) || !target.getAnimations) return;
  for (const [anim, entry] of held) if (!alive(anim, entry)) release(anim, entry);
  for (const anim of target.getAnimations({ subtree: true })) {
    const { target: el, pseudoElement: pseudo } = anim.effect;
    if (anim.animationName !== animationName || el !== target || (pseudo ?? "") !== pseudoElement || held.has(anim)) continue;
    anim.pause();
    held.set(anim, { el, onScreen: !io });
    io?.observe(el);
  }
  sync();
}

function onScroll() {
  lastScroll = performance.now();
  if (rest) return;
  rest = setTimeout(onRest, SCROLL_REST);
  resting = document.getAnimations().filter((anim) => anim.animationName && anim.playState === "running" && anim.effect.getTiming().iterations === Infinity);
  for (const anim of resting) anim.pause();
  sync();
}

function onRest() {
  const left = lastScroll + SCROLL_REST - performance.now();
  rest = left > 0 ? setTimeout(onRest, left) : 0;
  if (rest) return;
  const back = resting.filter((anim) => anim.playState === "paused"); // the rest have ended meanwhile
  resting = [];
  for (const anim of back) anim.play();
  sync();
}

/** Call once, before the first render. */
export function steadyCssAnimations() {
  if (typeof IntersectionObserver !== "undefined") {
    io = new IntersectionObserver(
      (entries) => {
        for (const { target, isIntersecting } of entries) {
          for (const entry of held.values()) if (entry.el === target) entry.onScreen = isIntersecting;
        }
        sync();
      },
      { rootMargin: "60px" }
    );
  }
  document.addEventListener("animationstart", onStart);
  if (typeof document.getAnimations === "function") window.addEventListener("scroll", onScroll, { passive: true });
  watchActivity(null, (next) => {
    active = next;
    sync();
  });
}
