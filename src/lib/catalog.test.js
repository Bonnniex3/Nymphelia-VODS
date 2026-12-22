import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { decodeCatalog, encodeCatalog } from "./catalog.mjs";

const read = (name) => JSON.parse(readFileSync(new URL(`../vods/data/${name}`, import.meta.url), "utf8"));
const roundTrip = (vods, thumbs) => decodeCatalog(JSON.parse(JSON.stringify(encodeCatalog(vods, thumbs))));
// Everything the app can see: all of a record but the build-only thumbnail_source.
const visible = (vods) =>
  vods.map((vod) => {
    const copy = { ...vod };
    delete copy.thumbnail_source;
    return copy;
  });

describe("compact catalog", () => {
  it.each(["vods.json", "vods.mock.json"])("decodes %s back to the same records", (name) => {
    const vods = read(name);
    expect(roundTrip(vods).vods).toStrictEqual(visible(vods));
  });

  const item = "some-item";
  const record = {
    id: `${item}/[1-2-26] original ♡.mp4`,
    item_id: item,
    featured: false,
    file_name: "[1-2-26](2) original ♡.mp4",
    title: "original ♡",
    createdAt: "2026-01-02T03:04:05.000Z",
    duration: "01:00:00",
    thumbnail_url: "https://example.com/t.jpg",
    video_url: "https://archive.org/download/some-item/%5B1-2-26%5D(2)%20original%20%E2%99%A1.mp4",
    drive: [],
    youtube: [],
    games: [],
    chapters: [{ name: "a", start: 0, end: 1 }],
    chat: { url: "https://example.com/c.json", offsetSeconds: 3 },
  };

  it("keeps a repaired file's id and anything that differs from the usual shape", () => {
    const odd = [
      record,
      { ...record, category: "asmr", title: "not in the file name", chat: undefined },
      { id: "x", item_id: item, file_name: "a.mkv", title: "a", createdAt: "2026-01-01T00:00:00.000Z", duration: "00:00:00" },
    ];
    delete odd[1].chat;
    expect(roundTrip(odd).vods).toStrictEqual(odd);
  });

  it("carries thumbnail variants by URL", () => {
    const entry = ["abc", 240, 480];
    expect(roundTrip([record], { [record.thumbnail_url]: entry }).thumbs).toEqual({ [record.thumbnail_url]: entry });
  });
});
