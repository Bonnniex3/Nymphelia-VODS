import { Buffer } from "node:buffer";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const sharp = require("sharp");
const { buildThumbnailVariants, widthsFor } = require("../../scripts/thumbnail-variants.js");

describe("thumbnail variants", () => {
  it("never enlarges a source, and leaves tiny ones alone", () => {
    expect(widthsFor(720)).toEqual([240, 480, 720]);
    expect(widthsFor(180)).toEqual([]);
    expect(widthsFor(2000)).toEqual([240, 480, 720, 1280]);
  });

  it("writes both formats and leaves broken or external thumbnails as they are", async () => {
    const root = mkdtempSync(join(tmpdir(), "thumbs-"));
    try {
      mkdirSync(join(root, "thumbnails"));
      writeFileSync(join(root, "thumbnails/a.jpg"), await sharp({ create: { width: 500, height: 280, channels: 3, background: "#f8c" } }).jpeg().toBuffer());
      writeFileSync(join(root, "thumbnails/bad.jpg"), "not an image");
      const urls = ["/thumbnails/a.jpg", "/thumbnails/bad.jpg", "/thumbnails/missing.jpg", "https://example.com/x.jpg"];
      const map = await buildThumbnailVariants(urls, { publicDir: root, cacheDir: join(root, "cache") });
      expect(Object.keys(map)).toEqual(["/thumbnails/a.jpg"]);
      const [hash, ...widths] = map["/thumbnails/a.jpg"];
      expect(widths).toEqual([240, 480, 500]);
      for (const format of ["avif", "webp"]) expect(existsSync(join(root, `thumbnails/v/${hash}-240.${format}`))).toBe(true);
      expect(JSON.parse(readFileSync(join(root, "thumbnails/variants.json"), "utf8"))).toEqual(map);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("AVIF probe", () => {
  it("is a real image", async () => {
    const source = readFileSync(new URL("./thumbs.js", import.meta.url), "utf8");
    const base64 = source.match(/data:image\/avif;base64,([^"]+)/)[1];
    await expect(sharp(Buffer.from(base64, "base64")).raw().toBuffer()).resolves.toBeDefined();
  });
});
