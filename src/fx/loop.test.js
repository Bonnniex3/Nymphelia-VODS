import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const VSYNC = 1000 / 175;
let createLoop;
let requests;

beforeEach(async () => {
  vi.resetModules();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
  requests = 0;
  // a 175 Hz display: callbacks run on the next vsync
  vi.stubGlobal("requestAnimationFrame", (fn) => {
    requests++;
    const next = (Math.floor(performance.now() / VSYNC) + 1) * VSYNC;
    return setTimeout(() => fn(performance.now()), next - performance.now());
  });
  vi.stubGlobal("cancelAnimationFrame", (id) => clearTimeout(id));
  ({ createLoop } = await import("./loop.js"));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const run = (ms) => vi.advanceTimersByTimeAsync(ms);

describe("shared ticker", () => {
  it("holds the frame rate without asking for every display frame", async () => {
    const frame = vi.fn();
    createLoop(frame, 20).start();
    await run(2000);
    expect(frame.mock.calls.length).toBeGreaterThanOrEqual(38);
    expect(frame.mock.calls.length).toBeLessThanOrEqual(42);
    expect(requests).toBeLessThan(100); // 175 Hz would be 350
  });

  it("draws compatible rates in the same frame", async () => {
    const slow = [];
    const fast = [];
    createLoop((now) => void slow.push(now), 20).start();
    await run(7);
    createLoop((now) => void fast.push(now), 60).start();
    await run(1000);
    expect(fast.length).toBeGreaterThan(55);
    const shared = slow.filter((t) => fast.includes(t));
    expect(shared.length).toBeGreaterThan(slow.length * 0.7);
  });

  it("stops when asked, or when the frame returns false, and then sleeps", async () => {
    let n = 0;
    const once = createLoop(() => ++n < 3, 60);
    once.start();
    const other = createLoop(() => {}, 30);
    other.start();
    await run(500);
    expect(n).toBe(3);
    expect(once.running).toBe(false);
    other.stop();
    const before = requests;
    await run(500);
    expect(requests).toBe(before);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("speeds up at once when a loop asks for a higher rate", async () => {
    const times = [];
    const loop = createLoop(() => void times.push(performance.now()), 2);
    loop.start();
    await run(100);
    loop.setFps(50);
    await run(100);
    expect(times.length).toBeGreaterThan(4);
  });
});
