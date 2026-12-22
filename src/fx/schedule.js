/*
 * Effect start-up queue. Nothing heavy (canvas contexts, shaders, atlases, image sampling) runs
 * before the first contentful paint; after it, jobs run one per idle period, on-screen ones first.
 *
 *   const cancel = scheduleTask(job, { el, order });
 *
 * A job is a function. If it returns an iterator (a generator function), it is resumed in later
 * tasks until done, so long work can `yield` to stay under the long-task limit. If it returns a
 * promise, the next job waits for it.
 */
const IDLE_TIMEOUT = 500; // ms: a busy page still gets its effects
const PAINT_TIMEOUT = 4000; // ms: hidden tabs never report a paint
const SLICE = 10; // ms of generator steps per task

const queue = [];
let painted = false;
let waiting = false; // for the first paint
let pending = false; // an idle callback is booked
let holding = false; // a job's promise is still open
let booted = false;

function onIdle(fn) {
  if (typeof requestIdleCallback === "function") requestIdleCallback(fn, { timeout: IDLE_TIMEOUT });
  else setTimeout(fn, 32); // Safari
}

function afterFirstPaint(fn) {
  let done = false;
  let observer = null;
  const go = () => {
    if (done) return;
    done = true;
    observer?.disconnect();
    fn();
  };
  const types = globalThis.PerformanceObserver?.supportedEntryTypes;
  if (types?.includes("paint")) {
    observer = new PerformanceObserver((list) => {
      if (list.getEntriesByName("first-contentful-paint").length) go();
    });
    observer.observe({ type: "paint", buffered: true });
    setTimeout(go, PAINT_TIMEOUT);
  } else if (typeof requestAnimationFrame === "function") {
    requestAnimationFrame(() => setTimeout(go, 0));
    setTimeout(go, PAINT_TIMEOUT);
  } else setTimeout(go, 0);
}

// 0 while on screen, else the distance below/above the viewport.
function distance(el) {
  if (!el?.getBoundingClientRect) return 0;
  const r = el.getBoundingClientRect();
  return Math.max(0, r.top - window.innerHeight, -r.bottom);
}

// Lowest `order` first, then what is on (or nearest to) the screen, then first come.
function takeNext() {
  let best = 0;
  let bestDistance = queue.length > 1 ? distance(queue[0].el) : 0;
  for (let i = 1; i < queue.length; i++) {
    const d = distance(queue[i].el);
    const by = queue[i].order - queue[best].order || d - bestDistance;
    if (by < 0) {
      best = i;
      bestDistance = d;
    }
  }
  return queue.splice(best, 1)[0];
}

function run() {
  pending = false;
  const task = queue.length ? takeNext() : null;
  if (task) {
    try {
      if (task.steps) resume(task);
      else {
        const result = task.job();
        if (typeof result?.next === "function") {
          task.steps = result;
          resume(task);
        } else if (typeof result?.then === "function") {
          holding = true;
          const release = () => {
            holding = false;
            next();
          };
          result.then(release, release);
        }
      }
    } catch (err) {
      console.warn(err);
    }
  }
  if (!holding) next();
}

function next() {
  if (queue.length) pump();
  else booted = true;
}

function resume(task) {
  const start = performance.now();
  do {
    if (task.steps.next().done) return;
  } while (!task.cancelled && performance.now() - start < SLICE);
  if (!task.cancelled) queue.unshift(task);
}

function pump() {
  if (pending || holding || !queue.length) return;
  if (painted) {
    pending = true;
    onIdle(run);
  } else if (!waiting) {
    waiting = true;
    afterFirstPaint(() => {
      painted = true;
      pump();
    });
  }
}

/** Queue `job`; returns a cancel function. */
export function scheduleTask(job, { el = null, order = 0 } = {}) {
  const task = { job, el, order, steps: null, cancelled: false };
  queue.push(task);
  pump();
  return () => {
    task.cancelled = true;
    const i = queue.indexOf(task);
    if (i >= 0) queue.splice(i, 1);
  };
}

/** True once the start-up queue has drained; later mounts may draw straight away. */
export const isBooted = () => booted;

/** Soften an effect's first frame, which now lands after the page is already showing. */
export function fadeIn(canvas, duration = 240) {
  canvas.animate?.([{ opacity: 0 }, { opacity: getComputedStyle(canvas).opacity }], {
    duration,
    easing: "ease-out",
  });
}
