//Parse seconds to 1h2m3s format
export const toHMS = (secs) => {
  let sec_num = parseInt(secs, 10);
  let hours = Math.floor(sec_num / 3600);
  let minutes = Math.floor(sec_num / 60) % 60;
  let seconds = sec_num % 60;

  return `${hours}h${minutes}m${seconds}s`;
};

const PART = String.raw`(-?\d*[.,]?\d+)`;
const TIMESTAMP = new RegExp(`^(?:${PART}H)?(?:${PART}M)?(?:${PART}S)?`);

/**
 * Parse Timestamp (1h2m3s) to seconds.
 */
export const convertTimestamp = (timestamp) => {
  if (typeof timestamp !== "string") return 0;
  const [, h, m, s] = TIMESTAMP.exec(timestamp.toUpperCase());
  const num = (part) => (part ? parseFloat(part.replace(",", ".")) : 0);
  return num(h) * 3600 + num(m) * 60 + num(s);
};

/**
 * HHMMSS/MMSS to seconds
 */
export const toSeconds = (hms) => {
  var p = hms.split(":"),
    s = 0,
    m = 1;

  while (p.length > 0) {
    s += m * parseInt(p.pop(), 10);
    m *= 60;
  }

  return s;
};

/**
 * Build a readable, shareable URL slug from a VOD record.
 * Format: <sanitized-title>-YYYY-MM-DD-HHMM (UTC)
 * e.g. "resident-evil-requiem-2026-04-04-0202"
 */
export const makeSlug = (vod) => {
  const title = (vod.title || "")
    .toLowerCase()
    // strip emoji / pictographs / dingbats
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, "")
    // non-letter/number → dash (unicode-aware so non-English titles survive)
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60)
    .replace(/-$/, "");
  const d = new Date(vod.createdAt);
  const pad = (n) => String(n).padStart(2, "0");
  const date = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  const hhmm = `${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}`;
  return `${title}-${date}-${hhmm}`;
};

/**
 * seconds to HHMMSS
 */
export const toHHMMSS = (secs) => {
  var sec_num = parseInt(secs, 10);
  var hours = Math.floor(sec_num / 3600);
  var minutes = Math.floor(sec_num / 60) % 60;
  var seconds = sec_num % 60;

  return [hours, minutes, seconds]
    .map((v) => (v < 10 ? "0" + v : v))
    .filter((v, i) => v !== "00" || i > 0)
    .join(":");
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const pad2 = (n) => String(n).padStart(2, "0");

/** Local date as "Sep 4, 2026". */
export const toShortDate = (iso) => {
  const d = new Date(iso);
  return `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
};

/** Local date as "09.04". */
export const toMonthDay = (iso) => {
  const d = new Date(iso);
  return `${pad2(d.getMonth() + 1)}.${pad2(d.getDate())}`;
};

// Whole-and-fraction calendar months from `b` to `a` (month ends clamp, as calendars do).
const addMonths = (date, n) => {
  const d = new Date(date);
  d.setDate(1);
  d.setMonth(d.getMonth() + n);
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(date.getDate(), last));
  return d;
};
const monthsBetween = (a, b) => {
  if (a.getDate() < b.getDate()) return -monthsBetween(b, a);
  const whole = (b.getFullYear() - a.getFullYear()) * 12 + (b.getMonth() - a.getMonth());
  const anchor = addMonths(a, whole);
  const before = b - anchor < 0;
  const next = addMonths(a, whole + (before ? -1 : 1));
  return -(whole + (b - anchor) / (before ? anchor - next : next - anchor)) || 0;
};

/**
 * "3 days ago" / "in a month". Same wording and thresholds as dayjs's relativeTime,
 * which this replaces.
 */
export const fromNow = (iso, now = new Date()) => {
  const then = new Date(iso);
  const ms = then - now;
  // Clock changes don't count: a day is a day on the calendar.
  const zone = (then.getTimezoneOffset() - now.getTimezoneOffset()) * 60_000;
  const months = () => monthsBetween(then, now);
  const steps = [
    [44, "a few seconds", () => ms / 1000],
    [89, "a minute"],
    [44, "%d minutes", () => ms / 60_000],
    [89, "an hour"],
    [21, "%d hours", () => ms / 3_600_000],
    [35, "a day"],
    [25, "%d days", () => (ms - zone) / 86_400_000],
    [45, "a month"],
    [10, "%d months", months],
    [17, "a year"],
    [Infinity, "%d years", () => months() / 12],
  ];
  let value = 0;
  for (let i = 0; i < steps.length; i++) {
    const [max, text, measure] = steps[i];
    if (measure) value = measure();
    const n = Math.round(Math.abs(value));
    if (n > max) continue;
    // "1 minutes" reads as "a minute".
    const phrase = (n <= 1 && i > 0 ? steps[i - 1][1] : text).replace("%d", n);
    return value > 0 ? `in ${phrase}` : `${phrase} ago`;
  }
  return "";
};
