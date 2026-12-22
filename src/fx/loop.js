/**
 * Every effect's frame loop, driven by one shared ticker.
 *
 *   const loop = createLoop((now, dt) => { ...draw...; return keepGoing; }, 30);
 *   loop.start(); loop.stop();
 *
 * `onFrame(now, dt)` gets the rAF timestamp (ms) and the seconds since the previous rendered frame
 * (clamped to 0.1s so a resumed tab doesn't teleport physics). Returning `false` stops the loop.
 * Imperative on purpose: effects own a loop and stop it in cleanup, which keeps StrictMode's
 * double-mount trivially safe.
 *
 * The ticker sleeps on a timer until the next frame is due and only then asks for an animation
 * frame, so a 20-30 fps effect doesn't wake the page at the display's refresh rate. Due times sit
 * on a common grid, so loops with compatible rates draw in the same frame.
 */
const LEAD = 6; // ms: ask for the frame this long before it is due
const SLACK = 3; // ms: absorbs vsync jitter

const running = new Set();
let epoch = null;
let raf = 0;
let timer = 0;
let timerDue = 0;
let ticking = false;

const slot = (now, interval) =>
  epoch + (Math.floor((now - epoch + SLACK) / interval) + 1) * interval;

function requestFrame() {
  clearTimeout(timer);
  timer = 0;
  raf = requestAnimationFrame(tick);
}

function schedule() {
  if (raf || ticking) return; // tick() schedules once, after every due loop has run
  if (!running.size) {
    clearTimeout(timer);
    timer = 0;
    return;
  }
  let due = Infinity;
  for (const loop of running) due = Math.min(due, loop.due);
  const wait = due - performance.now() - LEAD;
  if (wait <= 1) requestFrame();
  else if (!timer || due < timerDue) {
    clearTimeout(timer);
    timerDue = due;
    timer = setTimeout(requestFrame, wait);
  }
}

function tick(now) {
  raf = 0;
  if (epoch === null) epoch = now;
  ticking = true;
  for (const loop of running) {
    if (now < loop.due - SLACK) continue;
    const dt = loop.last === null ? loop.interval : now - loop.last;
    loop.last = now;
    loop.due += loop.interval;
    if (loop.due < now + SLACK) loop.due = slot(now, loop.interval); // first frame, or fell behind
    if (loop.onFrame(now, Math.min(dt, 100) / 1000) === false) running.delete(loop);
  }
  ticking = false;
  schedule();
}

export function createLoop(onFrame, fps = 60) {
  const loop = { onFrame, interval: 1000 / fps, due: 0, last: null };
  return {
    start() {
      if (running.has(loop)) return;
      loop.last = null;
      loop.due = 0; // draw on the next frame
      running.add(loop);
      schedule();
    },
    stop() {
      if (running.delete(loop) && !running.size && raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
      schedule();
    },
    setFps(n) {
      const interval = 1000 / n;
      if (interval === loop.interval) return;
      const faster = interval < loop.interval;
      loop.interval = interval;
      if (!faster || !running.has(loop) || loop.last === null) return;
      loop.due = Math.min(loop.due, loop.last + interval);
      schedule();
    },
    get running() {
      return running.has(loop);
    },
  };
}
