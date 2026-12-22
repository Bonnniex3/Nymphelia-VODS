import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let schedule;
let paint;

beforeEach(async () => {
  vi.resetModules();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
  vi.stubGlobal("window", { innerHeight: 800 });
  vi.stubGlobal(
    "PerformanceObserver",
    class {
      static supportedEntryTypes = ["paint"];
      constructor(fn) {
        paint = () => fn({ getEntriesByName: () => [{}] });
      }
      observe() {}
      disconnect() {}
    },
  );
  schedule = await import("./schedule.js");
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const at = (top) => ({ getBoundingClientRect: () => ({ top, bottom: top + 100 }) });
const step = () => vi.advanceTimersByTimeAsync(32); // one idle period without requestIdleCallback

describe("scheduleTask", () => {
  it("waits for the first paint, then runs one job per task, on-screen ones first", async () => {
    const ran = [];
    schedule.scheduleTask(() => void ran.push("footer"), { el: at(3000) });
    schedule.scheduleTask(() => void ran.push("hero"), { el: at(100) });
    schedule.scheduleTask(() => void ran.push("background"), { order: -1 });
    await vi.advanceTimersByTimeAsync(1000);
    expect(ran).toEqual([]);
    paint();
    await step();
    expect(ran).toEqual(["background"]);
    await step();
    await step();
    expect(ran).toEqual(["background", "hero", "footer"]);
    expect(schedule.isBooted()).toBe(true);
  });

  it("does not wait forever for a paint", async () => {
    const job = vi.fn();
    schedule.scheduleTask(job);
    await vi.advanceTimersByTimeAsync(4100);
    expect(job).toHaveBeenCalled();
  });

  it("splits a long generator job over several tasks", async () => {
    let done = 0;
    schedule.scheduleTask(function* () {
      for (let i = 0; i < 4; i++) {
        vi.advanceTimersByTime(8); // 8 ms of work
        done++;
        yield;
      }
    });
    paint();
    await step();
    expect(done).toBe(2);
    await step();
    expect(done).toBe(4);
  });

  it("holds the next job until a promise settles", async () => {
    let settle;
    const second = vi.fn();
    schedule.scheduleTask(() => new Promise((resolve) => (settle = resolve)));
    schedule.scheduleTask(second);
    paint();
    await step();
    await vi.advanceTimersByTimeAsync(500);
    expect(second).not.toHaveBeenCalled();
    expect(schedule.isBooted()).toBe(false);
    settle();
    await step();
    await step();
    expect(second).toHaveBeenCalled();
  });

  it("drops cancelled jobs and survives one that throws", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const cancelled = vi.fn();
    const after = vi.fn();
    schedule.scheduleTask(cancelled)();
    schedule.scheduleTask(() => {
      throw new Error("boom");
    });
    schedule.scheduleTask(after);
    paint();
    await step();
    await step();
    expect(cancelled).not.toHaveBeenCalled();
    expect(after).toHaveBeenCalled();
    warn.mockRestore();
  });
});
