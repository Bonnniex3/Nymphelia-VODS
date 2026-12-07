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
