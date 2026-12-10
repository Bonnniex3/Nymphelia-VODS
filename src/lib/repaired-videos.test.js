import { createRequire } from "node:module";
import { describe, expect, it, vi } from "vitest";
import { makeSlug } from "./helpers";

const { resolveRepairedVideos, REPAIRED_VIDEOS } = createRequire(import.meta.url)("../../scripts/fetch-vods.js");

const [RULE] = REPAIRED_VIDEOS;
const file = (name, extra = {}) => ({ name, size: "22714438326", length: "0", format: "MPEG4", ...extra });
const OTHER = file("[12-03-26] nyaphelia - something else.mp4", { length: "100.5" });

describe("resolveRepairedVideos (scripts/fetch-vods.js)", () => {
  it("lets a repaired file with a valid duration replace the original", () => {
    const original = file(RULE.original);
    const repaired = file(RULE.repaired, { length: "21600.25" });
    const { files, replaced } = resolveRepairedVideos(RULE.item, [OTHER, original, repaired]);
    expect(files).toEqual([OTHER, repaired]);
    expect(replaced.get(RULE.repaired)).toBe(original);
  });

  it("keeps the original when the repaired file has no valid duration", () => {
    const original = file(RULE.original);
    for (const length of ["0", "", undefined, "abc", "-5"]) {
      const repaired = file(RULE.repaired, { length });
      const { files, replaced } = resolveRepairedVideos(RULE.item, [OTHER, original, repaired]);
      expect(files).toEqual([OTHER, original]);
      expect(replaced.size).toBe(0);
    }
  });

  it("reads a valid duration from `duration` too", () => {
    const repaired = file(RULE.repaired, { length: undefined, duration: "60" });
    expect(resolveRepairedVideos(RULE.item, [file(RULE.original), repaired]).files).toEqual([repaired]);
  });

  it("leaves things alone when only one of the two files is present", () => {
    const original = file(RULE.original);
    const repaired = file(RULE.repaired, { length: "10" });
    const noDuration = file(RULE.repaired);
    expect(resolveRepairedVideos(RULE.item, [original]).files).toEqual([original]);
    expect(resolveRepairedVideos(RULE.item, [repaired]).files).toEqual([repaired]);
    expect(resolveRepairedVideos(RULE.item, [noDuration]).files).toEqual([noDuration]);
  });

  it("ignores old versions and deleted files, and other items", () => {
    const original = file(RULE.original);
    const repaired = file(RULE.repaired, { length: "10" });
    const list = [original, { ...repaired, old_version: "true" }];
    expect(resolveRepairedVideos(RULE.item, list).files).toEqual(list);
    const deleted = [original, { ...repaired, deleted: "true" }];
    expect(resolveRepairedVideos(RULE.item, deleted).files).toEqual(deleted);
    const both = [original, repaired];
    expect(resolveRepairedVideos("NYMPHELIA-2026-ASMR", both).files).toEqual(both);
  });

  it("matches exact names only", () => {
    const near = [file(RULE.original.replace("spotify", "Spotify")), file(RULE.repaired.replace("](2)", "] (2)"), { length: "10" })];
    expect(resolveRepairedVideos(RULE.item, near).files).toEqual(near);
  });

  it("does not mutate its input", () => {
    const list = [file(RULE.original), file(RULE.repaired, { length: "10" })];
    const copy = [...list];
    resolveRepairedVideos(RULE.item, list);
    expect(list).toEqual(copy);
  });

  it("logs which way it went", () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    resolveRepairedVideos(RULE.item, [file(RULE.original), file(RULE.repaired, { length: "10" })]);
    resolveRepairedVideos(RULE.item, [file(RULE.original), file(RULE.repaired)]);
    expect(log).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledTimes(1);
    log.mockRestore();
    warn.mockRestore();
  });
});

describe("the configured repair", () => {
  it("names two files that differ only by the (2) marker", () => {
    expect(RULE.repaired).toBe(RULE.original.replace("] nyaphelia", "](2) nyaphelia"));
    expect(RULE.repaired).not.toBe(RULE.original);
  });

  it("gives the same title, date and slug for both files", () => {
    const { parseDateAndTitle } = createRequire(import.meta.url)("../../scripts/fetch-vods.js");
    const a = parseDateAndTitle({ name: RULE.original });
    const b = parseDateAndTitle({ name: RULE.repaired });
    expect(b).toEqual(a);
    expect(makeSlug({ title: b.title, createdAt: b.date })).toBe(makeSlug({ title: a.title, createdAt: a.date }));
  });
});

describe("the November 30 gaming repair", () => {
  const NOV30 = {
    item: "NYMPHELIA-GAMING26",
    original: "[11-30-26] nyaphelia - i like drawing thick thighs i cant stop make me stop i - ♡ !links.mp4",
    repaired: "[11-30-26](2) nyaphelia - i like drawing thick thighs i cant stop make me stop i - ♡ !links.mp4",
  };
  const DEC4 = REPAIRED_VIDEOS[0];
  const { parseDateAndTitle } = createRequire(import.meta.url)("../../scripts/fetch-vods.js");

  it("is configured with the exact IA file names, in the same gaming item", () => {
    expect(REPAIRED_VIDEOS).toContainEqual(NOV30);
    expect(NOV30.repaired).toBe(NOV30.original.replace("] nyaphelia", "](2) nyaphelia"));
  });

  it("replaces the original with a repaired file that has a valid duration", () => {
    const original = file(NOV30.original);
    const repaired = file(NOV30.repaired, { length: "18000.5" });
    const { files, replaced } = resolveRepairedVideos(NOV30.item, [OTHER, original, repaired]);
    expect(files).toEqual([OTHER, repaired]);
    expect(replaced.get(NOV30.repaired)).toBe(original);
  });

  it("keeps the original until the repaired file has a valid duration", () => {
    const original = file(NOV30.original);
    for (const length of ["0", "", undefined, "abc", "-5"]) {
      const { files, replaced } = resolveRepairedVideos(NOV30.item, [OTHER, original, file(NOV30.repaired, { length })]);
      expect(files).toEqual([OTHER, original]);
      expect(replaced.size).toBe(0);
    }
  });

  it("leaves things alone with only one of the two files, in another item, or on near-miss names", () => {
    const original = file(NOV30.original);
    const repaired = file(NOV30.repaired, { length: "10" });
    expect(resolveRepairedVideos(NOV30.item, [original]).files).toEqual([original]);
    expect(resolveRepairedVideos(NOV30.item, [repaired]).files).toEqual([repaired]);
    expect(resolveRepairedVideos("NYMPHELIA-2026-ASMR", [original, repaired]).files).toEqual([original, repaired]);
    const near = [file(NOV30.original.replace("thick", "Thick")), file(NOV30.repaired.replace("](2)", "] (2)"), { length: "10" })];
    expect(resolveRepairedVideos(NOV30.item, near).files).toEqual(near);
  });

  it("is the same gaming item, with the same title, date, slug and id source for both files", () => {
    const a = parseDateAndTitle({ name: NOV30.original });
    const b = parseDateAndTitle({ name: NOV30.repaired });
    expect(b).toEqual(a);
    expect(a.title).toBe("i like drawing thick thighs i cant stop make me stop i - ♡ !links");
    expect(a.date).toBe("2026-11-30T00:00:00.000Z");
    expect(makeSlug({ title: b.title, createdAt: b.date })).toBe(makeSlug({ title: a.title, createdAt: a.date }));
    expect(NOV30.item).toBe(DEC4.item);
  });

  it("leaves one entry per stream and keeps the December 4 repair working alongside it", () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const nov30 = [file(NOV30.original), file(NOV30.repaired, { length: "100" })];
    const dec4 = [file(DEC4.original), file(DEC4.repaired, { length: "200" })];
    const { files, replaced } = resolveRepairedVideos(NOV30.item, [OTHER, ...nov30, ...dec4]);
    expect(files).toEqual([OTHER, nov30[1], dec4[1]]);
    expect([...replaced.keys()].sort()).toEqual([DEC4.repaired, NOV30.repaired].sort());
    expect(replaced.get(NOV30.repaired)).toBe(nov30[0]);
    expect(replaced.get(DEC4.repaired)).toBe(dec4[0]);
    vi.restoreAllMocks();
  });

  it("repairs one stream without touching the other when only one repaired file exists", () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const nov30 = [file(NOV30.original), file(NOV30.repaired, { length: "100" })];
    const dec4Original = file(DEC4.original);
    const { files } = resolveRepairedVideos(NOV30.item, [...nov30, dec4Original]);
    expect(files).toEqual([nov30[1], dec4Original]);
    const dec4 = [dec4Original, file(DEC4.repaired, { length: "200" })];
    const second = resolveRepairedVideos(NOV30.item, [nov30[0], ...dec4]);
    expect(second.files).toEqual([nov30[0], dec4[1]]);
    vi.restoreAllMocks();
  });
});

// The twelve NYMPHELIA-GAMING26 originals IA reports with a zero duration (read from the item's
// public metadata on 2026-12-10). Names are the exact IA file names, listed here on purpose so a
// slip in the rules fails this test instead of silently never matching.
const ZERO_DURATION_ORIGINALS = [
  "[09-11-26] nyaphelia - I SNEEZE REALLY HARD AND SOMETIMES IT MAKES ME PEE A LITTLE ♡ !discord.mp4",
  "[09-18-26] nyaphelia - gg fricking ez ♡ !discord.mp4",
  "[09-25-26] nyaphelia - when i wrote this title i was holding in a pee for an hour ♡ !discord.mp4",
  "[10-19-26] nyaphelia - DONT CLICK HERE ♡ !discord.mp4",
  "[10-26-26] nyaphelia - YAP SESSION ♡ !links.mp4",
  "[10-30-26] nyaphelia - scientists reveal the hi ♡ !links.mp4",
  "[11-02-26] nyaphelia - all im good for is drawing thick thighs ♡ !links.mp4",
  "[11-06-26] nyaphelia - no g00nbaiting, extremely family friendly chuubaa ♡ !links.mp4",
  "[11-20-26] nyaphelia - NOT playing gtavi (don't come and laugh at me) ♡ !links.mp4",
  "[11-27-26] nyaphelia - secret stream ♡ !links.mp4",
  "[11-30-26] nyaphelia - i like drawing thick thighs i cant stop make me stop i - ♡ !links.mp4",
  "[12-04-26] nyaphelia - show me ur spotify wrapped ♡ !links.mp4",
];
const ZERO_DURATION_DATES = [
  "09-11", "09-18", "09-25", "10-19", "10-26", "10-30", "11-02", "11-06", "11-20", "11-27", "11-30", "12-04",
];

describe("the zero-duration gaming originals (September to December 2026)", () => {
  const ITEM = "NYMPHELIA-GAMING26";
  const { parseDateAndTitle } = createRequire(import.meta.url)("../../scripts/fetch-vods.js");
  const repairedName = (original) => original.replace("] nyaphelia", "](2) nyaphelia");
  const ruleFor = (original) => REPAIRED_VIDEOS.find((r) => r.original === original);

  it("has one rule per original, in the gaming item, and no other rules", () => {
    expect(REPAIRED_VIDEOS).toHaveLength(ZERO_DURATION_ORIGINALS.length);
    expect(new Set(REPAIRED_VIDEOS.map((r) => r.original))).toEqual(new Set(ZERO_DURATION_ORIGINALS));
    expect(new Set(REPAIRED_VIDEOS.map((r) => r.repaired)).size).toBe(REPAIRED_VIDEOS.length);
    for (const r of REPAIRED_VIDEOS) expect(r.item).toBe(ITEM);
  });

  it("covers exactly the twelve known dates", () => {
    const dates = ZERO_DURATION_ORIGINALS.map((n) => n.slice(1, 6));
    expect(dates).toEqual(ZERO_DURATION_DATES);
    expect(REPAIRED_VIDEOS.map((r) => r.original.slice(1, 6)).sort()).toEqual([...ZERO_DURATION_DATES].sort());
    for (const n of ZERO_DURATION_ORIGINALS) expect(n.startsWith(`[${n.slice(1, 6)}-26] nyaphelia - `)).toBe(true);
  });

  it("names every repaired copy as the original with (2) after the date, exactly", () => {
    for (const original of ZERO_DURATION_ORIGINALS) {
      const rule = ruleFor(original);
      expect(rule.repaired).toBe(repairedName(original));
      expect(rule.repaired).not.toBe(original);
      expect(rule.repaired.replace("](2)", "]")).toBe(original);
    }
  });

  it("swaps in a repaired copy with a valid duration, one stream at a time", () => {
    for (const original of ZERO_DURATION_ORIGINALS) {
      const rule = ruleFor(original);
      const o = file(rule.original);
      const r = file(rule.repaired, { length: "20000.5" });
      const { files, replaced } = resolveRepairedVideos(ITEM, [OTHER, o, r]);
      expect(files).toEqual([OTHER, r]);
      expect(replaced.get(rule.repaired)).toBe(o);
    }
  });

  it("keeps the original until the repaired copy has a valid duration, or if it is missing", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    for (const original of ZERO_DURATION_ORIGINALS) {
      const rule = ruleFor(original);
      const o = file(rule.original);
      for (const length of ["0", "", undefined, "abc", "-5"]) {
        const { files, replaced } = resolveRepairedVideos(ITEM, [OTHER, o, file(rule.repaired, { length })]);
        expect(files).toEqual([OTHER, o]);
        expect(replaced.size).toBe(0);
      }
      expect(resolveRepairedVideos(ITEM, [OTHER, o]).files).toEqual([OTHER, o]);
    }
    vi.restoreAllMocks();
  });

  it("leaves a repaired copy alone when its original is missing, or in another item", () => {
    for (const original of ZERO_DURATION_ORIGINALS) {
      const rule = ruleFor(original);
      const o = file(rule.original);
      const r = file(rule.repaired, { length: "100" });
      expect(resolveRepairedVideos(ITEM, [r]).files).toEqual([r]);
      expect(resolveRepairedVideos("NYMPHELIA-2026-ASMR", [o, r]).files).toEqual([o, r]);
    }
  });

  it("repairs all twelve together and only the ones that have a valid repaired copy", () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const originals = ZERO_DURATION_ORIGINALS.map((n) => file(n));
    const repaired = ZERO_DURATION_ORIGINALS.map((n) => file(repairedName(n), { length: "9000" }));
    const all = resolveRepairedVideos(ITEM, [OTHER, ...originals, ...repaired]);
    expect(all.files).toEqual([OTHER, ...repaired]);
    expect(all.replaced.size).toBe(12);
    repaired.forEach((r, i) => expect(all.replaced.get(r.name)).toBe(originals[i]));

    // Only the first, middle and last have a usable repaired copy; one has a zero-length copy.
    const half = [0, 6, 11].map((i) => repaired[i]);
    const bad = file(repairedName(ZERO_DURATION_ORIGINALS[3]), { length: "0" });
    const some = resolveRepairedVideos(ITEM, [OTHER, ...originals, ...half, bad]);
    const keptOriginals = originals.filter((_, i) => ![0, 6, 11].includes(i));
    expect(some.files).toEqual([OTHER, ...keptOriginals, ...half]);
    expect(some.replaced.size).toBe(3);
    vi.restoreAllMocks();
  });

  it("gives each repaired copy the same title, date and slug as its original, one slug per stream", () => {
    const slugs = new Set();
    for (const original of ZERO_DURATION_ORIGINALS) {
      const a = parseDateAndTitle({ name: original });
      const b = parseDateAndTitle({ name: repairedName(original) });
      expect(b).toEqual(a);
      expect(a.date).toBe(`2026-${original.slice(1, 3)}-${original.slice(4, 6)}T00:00:00.000Z`);
      expect(a.title.startsWith("nyaphelia")).toBe(false);
      slugs.add(makeSlug({ title: b.title, createdAt: b.date }));
      expect(makeSlug({ title: b.title, createdAt: b.date })).toBe(makeSlug({ title: a.title, createdAt: a.date }));
    }
    expect(slugs.size).toBe(12);
  });

  it("does not touch other streams, including the other (2) re-uploads in the item", () => {
    const unrelated = [
      "[10-12-26] nyaphelia - im really bad with scary games ♡ !discord.mp4",
      "[10-12-26](20) nyaphelia - im really bad with scary games ♡ !discord.mp4",
      "[10-16-26] nyaphelia - RATING CHAT'S SETUPS TODAY ♡ !discord.mp4",
      "[10-16-26](61) nyaphelia - RATING CHAT'S SETUPS TODAY ♡ !discord.mp4",
      "[11-09-26] nyaphelia - YES IM THE ASMR CAT ONE ♡ !links.mp4",
      "[11-13-26] nyaphelia - sometimes i drool on my pillow and fall asleep on it ♡ !links.mp4",
      "[11-13-26](2) nyaphelia - sometimes i drool on my pillow and fall asleep on it ♡ !links.mp4",
      "[11-16-26] nyaphelia - bunny larping ♡ !links.mp4",
      "[11-23-26] nyaphelia - im on my period AMA ♡ !links.mp4",
      "[12-19-25] nymphelia - REACTING TO YOUR SLOP & CRIME SCENE CLEANER ♡ heartbeats & more! ♡ !plushie !links plushie buy = 5min trigger !.mp4",
      "[12-19-25](2) nymphelia - REACTING TO YOUR SLOP & CRIME SCENE CLEANER ♡ heartbeats & more! ♡ !plushie !links plushie buy = 5min trigger !.mp4",
    ];
    const files = unrelated.map((n) => file(n, { length: "5000" }));
    expect(resolveRepairedVideos(ITEM, files).files).toEqual(files);
    for (const n of unrelated) {
      expect(REPAIRED_VIDEOS.some((r) => r.original === n || r.repaired === n)).toBe(false);
    }
  });
});
