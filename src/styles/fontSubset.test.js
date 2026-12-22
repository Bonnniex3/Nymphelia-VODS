import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { buildFonts, collectChars, complement, parseRanges, toRanges } from "../../scripts/vite/font-subset.mjs";

const faces = (css) =>
  css.split("\n").map((rule) => ({
    face: `${rule.match(/font-family:([^;]+)/)[1].replace(/['"]/g, "")} ${rule.match(/font-weight:(\d+)/)[1]}`,
    codes: rule.match(/unicode-range:([^}]+)/)[1],
  }));

describe("font subsetting", () => {
  it("collects escaped characters in both cases", () => {
    const codes = collectChars("a \\u2665 &#x2605; é");
    for (const ch of "aA♥★éÉ") expect(codes.has(ch.codePointAt(0))).toBe(true);
  });

  it("round-trips unicode ranges and complements them", () => {
    expect(toRanges([66, 65, 160])).toBe("U+41-42,U+A0");
    expect(parseRanges("U+41-42,U+A0")).toEqual([65, 66, 160]);
    expect(complement([65, 66])).toBe("U+0-40,U+43-10FFFF");
  });

  it("builds eager and on-demand faces that never overlap", { timeout: 30000 }, async () => {
    const out = mkdtempSync(join(tmpdir(), "fonts-"));
    try {
      await buildFonts(fileURLToPath(new URL("../..", import.meta.url)), out);
      const eager = new Map();
      for (const { face, codes } of faces(readFileSync(join(out, "fonts.css"), "utf8"))) {
        const held = eager.get(face) ?? new Set();
        for (const c of parseRanges(codes)) held.add(c);
        eager.set(face, held);
      }
      expect([...eager.keys()].sort()).toEqual(["DotGothic16 400", "M PLUS Rounded 1c 500", "M PLUS Rounded 1c 700", "Unbounded Variable 500"]);
      for (const held of eager.values()) expect(held.has("A".codePointAt(0))).toBe(true);
      for (const { face, codes } of faces(readFileSync(join(out, "fonts-full.css"), "utf8"))) {
        const held = eager.get(face);
        if (held) expect(parseRanges(codes).some((c) => held.has(c))).toBe(false);
      }
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });
});
