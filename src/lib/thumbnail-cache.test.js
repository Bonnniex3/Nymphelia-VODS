import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const require = createRequire(import.meta.url);
const { cachedImage } = require("../../scripts/thumbnail-cache.js");

const OLD = Buffer.from("old art");
const NEW = Buffer.from("new art");
const md5 = (image) => createHash("md5").update(image).digest("hex");

describe("thumbnail cache", () => {
  let root;
  let dir;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "thumb-cache-"));
    dir = join(root, "cache");
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it("loads an image once, and again when its checksum changes", async () => {
    const load = vi.fn().mockResolvedValueOnce(OLD).mockResolvedValueOnce(NEW);
    expect(await cachedImage({ md5: md5(OLD) }, load, dir)).toEqual(OLD);
    expect(await cachedImage({ md5: md5(OLD) }, load, dir)).toEqual(OLD);
    expect(load).toHaveBeenCalledTimes(1);
    expect(await cachedImage({ md5: md5(NEW) }, load, dir)).toEqual(NEW);
    expect(readdirSync(dir).sort()).toEqual([md5(OLD), md5(NEW)].sort());
  });

  it("doesn't keep a download that isn't the listed file, or a failed one", async () => {
    const load = vi.fn().mockResolvedValueOnce(Buffer.from("<html>busy</html>")).mockRejectedValueOnce(new Error("HTTP 503")).mockResolvedValueOnce(OLD);
    await cachedImage({ md5: md5(OLD) }, load, dir);
    await expect(cachedImage({ md5: md5(OLD) }, load, dir)).rejects.toThrow("HTTP 503");
    expect(await cachedImage({ md5: md5(OLD) }, load, dir)).toEqual(OLD);
  });

  it("keeps an image without a checksum by name, and nothing without either", async () => {
    const load = vi.fn(async () => OLD);
    await cachedImage({ name: "frame-1" }, load, dir);
    await cachedImage({ name: "frame-1" }, load, dir);
    expect(load).toHaveBeenCalledTimes(1);
    await cachedImage({}, load, dir);
    await cachedImage({ md5: md5(OLD) }, load, null);
    expect(load).toHaveBeenCalledTimes(3);
    expect(readdirSync(dir)).toEqual(["frame-1"]);
    expect(existsSync(join(dir, md5(OLD)))).toBe(false);
  });
});
