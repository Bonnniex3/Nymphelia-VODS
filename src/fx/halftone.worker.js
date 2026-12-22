// Draws the page background off the page's own thread: opening WebGL alone can block for
// 100+ ms, and the field keeps drawing for as long as the page is open.
import { createHalftone } from "./halftone.js";

// Workers got animation frames later than OffscreenCanvas in some browsers.
self.requestAnimationFrame ??= (fn) => setTimeout(() => fn(performance.now()), 0);
self.cancelAnimationFrame ??= clearTimeout;

let field = null;

self.onmessage = ({ data: [type, ...args] }) => {
  if (type === "start") {
    const [canvas, options] = args;
    field = createHalftone(canvas, { ...options, report: (...message) => self.postMessage(message) });
  } else field?.[type](...args);
};
