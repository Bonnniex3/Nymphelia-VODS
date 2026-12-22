import { describe, expect, it } from "vitest";
import { convertTimestamp, fromNow, toMonthDay, toShortDate } from "./helpers";

// Expected strings are dayjs 1.11's, which these helpers replaced.
describe("fromNow", () => {
  const now = new Date(2026, 5, 15, 12);
  const at = (ms) => fromNow(new Date(now - ms), now);
  const SEC = 1000, MIN = 60 * SEC, HOUR = 60 * MIN, DAY = 24 * HOUR;
  it.each([
    [0, "a few seconds ago"],
    [44 * SEC, "a few seconds ago"],
    [45 * SEC, "a minute ago"],
    [89 * SEC, "a minute ago"],
    [90 * SEC, "2 minutes ago"],
    [44 * MIN, "44 minutes ago"],
    [45 * MIN, "an hour ago"],
    [90 * MIN, "2 hours ago"],
    [21 * HOUR, "21 hours ago"],
    [22 * HOUR, "a day ago"],
    [36 * HOUR, "2 days ago"],
    [25 * DAY, "25 days ago"],
    [26 * DAY, "a month ago"],
    [45 * DAY, "a month ago"],
    [46 * DAY, "2 months ago"],
    [300 * DAY, "10 months ago"],
    [330 * DAY, "a year ago"],
    [500 * DAY, "a year ago"],
    [900 * DAY, "2 years ago"],
    [-3 * DAY, "in 3 days"],
    [-30 * SEC, "in a few seconds"],
  ])("%i ms -> %s", (ms, text) => expect(at(ms)).toBe(text));
});

describe("date formats", () => {
  it("uses local calendar fields", () => {
    const d = new Date(2026, 8, 4, 12);
    expect(toShortDate(d)).toBe("Sep 4, 2026");
    expect(toMonthDay(d)).toBe("09.04");
  });
});

describe("convertTimestamp", () => {
  it.each([
    ["1h2m3s", 3723],
    ["2H", 7200],
    ["90m", 5400],
    ["42s", 42],
    ["1.5s", 1.5],
    ["1h5", 3600],
    ["90", 0],
    ["1d", 0],
    ["", 0],
    [null, 0],
  ])("%s -> %d", (text, secs) => expect(convertTimestamp(text)).toBe(secs));
});
