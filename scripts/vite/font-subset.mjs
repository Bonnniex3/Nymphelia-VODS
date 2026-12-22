// Build-time font subsetting. Each face is cut down to the characters the site can show (collected
// from the source and vods.json, so a new VOD's kanji is covered by the next build):
//   virtual:fonts.css       the small eager faces, part of the main stylesheet
//   virtual:fonts-full.css  every other character, for text the build can't know about (chat,
//                           typed or linked text); imported on demand by src/styles/fonts.js
// The two never overlap: the full faces' unicode-range excludes what the eager ones hold.
import { Buffer } from "node:buffer";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative } from "node:path";
import subsetFont from "subset-font";

// subset-font's own dependency for unpacking woff2.
const fontverter = createRequire(createRequire(import.meta.url).resolve("subset-font"))("fontverter");

const span = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
// Always in the eager faces, whatever the source holds today.
const ASCII = span(0x20, 0x7e);
const PUNCTUATION = [0x2013, 0x2014, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2026, 0x20ac, 0x2122, ...span(0x2190, 0x2193)];
const LATIN1 = span(0xa0, 0xff);
// Kana, Japanese punctuation, and what a Japanese-locale date in the top bar can use.
const KANA = [...span(0x3000, 0x3002), ...span(0x3040, 0x30ff), ...[..."年月日火水木金土曜時分（）"].map((c) => c.codePointAt(0))];

const FAMILIES = [
  // `prefer`: files to take glyphs from before falling back to the chunks listed in `css`.
  { key: "dot", css: ["@fontsource/dotgothic16/japanese-400.css", "@fontsource/dotgothic16/latin-400.css"], prefer: [], extra: KANA },
  ...[500, 700].map((w) => ({
    key: `sans-${w}`,
    css: [`@fontsource/m-plus-rounded-1c/${w}.css`],
    prefer: ["latin", "japanese"].map((s) => `m-plus-rounded-1c-${s}-${w}-normal.woff2`),
    extra: LATIN1, // kana the site shows is found in the source; typed kana loads the full set
    skip: "fx", // canvas glyphs are drawn in DotGothic16 only
  })),
  // Headings only use 500-900 of the variable weight axis.
  { key: "display", css: ["@fontsource-variable/unbounded/index.css"], prefer: ["unbounded-latin-wght-normal.woff2"], only: true, extra: [], wght: { min: 500, max: 900 } },
];
// Fetched by every page above the fold.
const PRELOAD = /(^|\/)(dot-0|display-0)-[\w-]+\.woff2$/;

/** Every character of `text`, including escaped ones, in both cases (CSS text-transform). */
export function collectChars(text, into = new Set()) {
  const decoded = text
    .replace(/\\u\{([0-9a-f]+)\}|\\u([0-9a-f]{4})|&#x([0-9a-f]+);/gi, (m, a, b, c) => {
      const code = parseInt(a || b || c, 16);
      return code <= 0x10ffff ? String.fromCodePoint(code) : m;
    })
    .replace(/&hearts;/g, "♥");
  for (const ch of decoded + decoded.toUpperCase() + decoded.toLowerCase()) {
    const code = ch.codePointAt(0);
    if (code >= 0x20) into.add(code);
  }
  return into;
}

/** "U+20-7E,U+A0" style list for a set of code points. */
export function toRanges(codes) {
  const sorted = [...codes].sort((a, b) => a - b);
  const out = [];
  for (let i = 0; i < sorted.length; i++) {
    const from = sorted[i];
    while (sorted[i + 1] === sorted[i] + 1) i++;
    out.push(range(from, sorted[i]));
  }
  return out.join(",");
}

const hex = (n) => n.toString(16).toUpperCase();
const range = (from, to) => (from === to ? `U+${hex(from)}` : `U+${hex(from)}-${hex(to)}`);

/** Every code point except `codes`, as a unicode-range list. */
export function complement(codes) {
  const out = [];
  let from = 0;
  for (const c of [...codes].sort((a, b) => a - b)) {
    if (c > from) out.push(range(from, c - 1));
    from = c + 1;
  }
  out.push(range(from, 0x10ffff));
  return out.join(",");
}

export function parseRanges(list) {
  return list.split(",").flatMap((part) => {
    const [from, to = from] = part.trim().slice(2).split("-");
    return span(parseInt(from, 16), parseInt(to, 16));
  });
}

/** Code points a TrueType font has a glyph for (cmap formats 4 and 12). */
function coverage(ttf) {
  let cmap = 0;
  for (let i = 0; i < ttf.readUInt16BE(4); i++) {
    const rec = 12 + i * 16;
    if (ttf.toString("latin1", rec, rec + 4) === "cmap") cmap = ttf.readUInt32BE(rec + 8);
  }
  const codes = new Set();
  for (let i = 0; i < ttf.readUInt16BE(cmap + 2); i++) {
    const at = cmap + ttf.readUInt32BE(cmap + 8 + i * 8);
    const format = ttf.readUInt16BE(at);
    if (format === 12) {
      for (let g = 0; g < ttf.readUInt32BE(at + 12); g++) {
        const rec = at + 16 + g * 12;
        for (let c = ttf.readUInt32BE(rec); c <= ttf.readUInt32BE(rec + 4); c++) codes.add(c);
      }
    } else if (format === 4) {
      const size = ttf.readUInt16BE(at + 6);
      for (let s = 0; s < size; s += 2) {
        const end = ttf.readUInt16BE(at + 14 + s);
        const start = ttf.readUInt16BE(at + 16 + size + s);
        const delta = ttf.readUInt16BE(at + 16 + size * 2 + s);
        const offsetAt = at + 16 + size * 3 + s;
        const offset = ttf.readUInt16BE(offsetAt);
        for (let c = start; c <= end && c < 0xffff; c++) {
          const glyph = offset ? ttf.readUInt16BE(offsetAt + offset + (c - start) * 2) : (c + delta) & 0xffff;
          if (glyph) codes.add(c);
        }
      }
    }
  }
  return codes;
}

function readRules(cssFile) {
  return [...readFileSync(cssFile, "utf8").matchAll(/@font-face\s*{([^}]*)}/g)].map(([, body]) => {
    const prop = (name) => body.match(new RegExp(`${name}:\\s*([^;\\n]+)`))?.[1].trim();
    return {
      family: prop("font-family"),
      weight: prop("font-weight"),
      file: join(dirname(cssFile), body.match(/url\(([^)]+\.woff2)\)/)[1].replace(/['"]/g, "")),
      range: prop("unicode-range"),
    };
  });
}

function siteChars(root, skip) {
  const chars = collectChars(readFileSync(join(root, "index.html"), "utf8"));
  for (const entry of readdirSync(join(root, "src"), { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !/\.(jsx?|css|json)$/.test(entry.name) || entry.name.includes(".test.")) continue;
    if (skip && relative(join(root, "src"), entry.parentPath).split(/[\\/]/)[0] === skip) continue;
    collectChars(readFileSync(join(entry.parentPath, entry.name), "utf8"), chars);
  }
  return chars;
}

const face = (rule, url, range, weight = rule.weight) =>
  `@font-face{font-family:${rule.family};font-style:normal;font-display:swap;font-weight:${weight};src:url(${url}) format("woff2");unicode-range:${range}}`;

export async function buildFonts(root, outDir) {
  mkdirSync(outDir, { recursive: true });
  const require = createRequire(join(root, "package.json"));
  const url = (file) => relative(outDir, file).replaceAll("\\", "/");
  const eager = [];
  const full = []; // one list per family

  for (const family of FAMILIES) {
    const rules = family.css.flatMap((id) => readRules(require.resolve(id)));
    const dir = dirname(rules[0].file);
    const fonts = new Map(); // file → { ttf-less coverage, woff2 bytes }
    const load = async (file) => {
      if (!fonts.has(file)) {
        const bytes = readFileSync(file);
        fonts.set(file, { bytes, has: coverage(Buffer.from(await fontverter.convert(bytes, "truetype"))) });
      }
      return fonts.get(file);
    };

    const sources = family.prefer.map((name) => {
      const file = join(dir, name);
      const range = rules.find((r) => r.file === file)?.range;
      return { file, range };
    });
    if (!family.only) sources.push(...rules);

    const wanted = new Set([...siteChars(root, family.skip), ...ASCII, ...PUNCTUATION, ...family.extra]);
    const held = new Set();
    let n = 0;
    for (const source of sources) {
      if (!wanted.size) break;
      const inRange = source.range && new Set(parseRanges(source.range));
      let take = [...wanted].filter((c) => !inRange || inRange.has(c));
      if (!take.length) continue;
      const { bytes, has } = await load(source.file);
      take = take.filter((c) => has.has(c));
      if (!take.length) continue;
      for (const c of take) {
        wanted.delete(c);
        held.add(c);
      }
      const name = `${family.key}-${n++}.woff2`;
      const out = await subsetFont(bytes, String.fromCodePoint(...take), {
        targetFormat: "woff2",
        ...(family.wght && { variationAxes: { wght: family.wght } }),
      });
      writeFileSync(join(outDir, name), out);
      const weight = family.wght ? `${family.wght.min} ${family.wght.max}` : rules[0].weight;
      eager.push(face(rules[0], `./${name}`, toRanges(take), weight));
    }

    full.push([]);
    for (const [i, rule] of rules.entries()) {
      // A file without a unicode-range: the first of a family takes everything not held (a far
      // shorter list than its character map), a later one only what its map says.
      if (!rule.range && i === 0) {
        full.at(-1).push(face(rule, url(rule.file), complement(held)));
        continue;
      }
      const codes = rule.range ? parseRanges(rule.range) : [...(await load(rule.file)).has];
      const rest = codes.filter((c) => !held.has(c));
      const list = rest.length === codes.length && rule.range ? rule.range : toRanges(rest);
      if (rest.length) full.at(-1).push(face(rule, url(rule.file), list));
    }
  }

  writeFileSync(join(outDir, "fonts.css"), eager.join("\n"));
  // Interleaved, so the near-identical rules of the two weights sit side by side and compress well.
  const rows = Math.max(...full.map((list) => list.length));
  writeFileSync(join(outDir, "fonts-full.css"), span(0, rows - 1).flatMap((i) => full.map((list) => list[i]).filter(Boolean)).join("\n"));
}

export default function fontSubset() {
  let root;
  let outDir;
  return {
    name: "font-subset",
    enforce: "pre",
    configResolved(config) {
      root = config.root;
      outDir = join(root, "node_modules/.cache/font-subset");
    },
    async buildStart() {
      await buildFonts(root, outDir);
    },
    resolveId(id) {
      if (id === "virtual:fonts.css" || id === "virtual:fonts-full.css") return join(outDir, id.slice("virtual:".length)).replaceAll("\\", "/");
    },
    transformIndexHtml: {
      order: "post",
      handler(_html, { bundle }) {
        return Object.keys(bundle ?? {})
          .filter((file) => PRELOAD.test(file))
          .map((file) => ({
            tag: "link",
            attrs: { rel: "preload", as: "font", type: "font/woff2", href: `/${file}`, crossorigin: true },
            injectTo: "head",
          }));
      },
    },
  };
}
