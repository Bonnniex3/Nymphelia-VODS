// Ships vods.json in the compact form of src/lib/catalog.mjs. A build writes it as its own
// script, loaded by a tag in index.html: it is fetched alongside the app instead of after
// it, and a new VOD changes neither the app's chunks nor their hashes.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { encodeCatalog } from "../../src/lib/catalog.mjs";

const VODS = fileURLToPath(new URL("../../src/vods/data/vods.json", import.meta.url));
// Written by scripts/thumbnail-variants.js; absent before the first fetch-vods.
const THUMBS = fileURLToPath(new URL("../../public/thumbnails/variants.json", import.meta.url));
const ID = "\0vod-catalog";

const read = (file, fallback) => {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
};
// "<" is escaped so no title can ever close the script.
const data = () => JSON.stringify(encodeCatalog(read(VODS, []), read(THUMBS, {}))).replace(/</g, "\\u003c");

export default function vodsManifest() {
  let build = false;
  let script;
  return {
    name: "vods-manifest",
    enforce: "pre",
    configResolved(config) {
      build = config.command === "build";
    },
    // In mock mode the alias has already pointed this import at the sample archive.
    resolveId(source) {
      if (/^\.\..*\/vods\.json$/.test(source)) return ID;
    },
    load(id) {
      if (id !== ID) return;
      this.addWatchFile(VODS);
      let source = "globalThis.__VODS__";
      if (build) {
        const code = `globalThis.__VODS__=${data()};\n`;
        const hash = createHash("sha256").update(code).digest("base64url").slice(0, 8);
        script = `assets/vods-${hash}.js`;
        this.emitFile({ type: "asset", fileName: script, source: code });
      } else {
        source = data();
      }
      return [
        `import { decodeCatalog } from "/src/lib/catalog.mjs";`,
        `import { addThumbs } from "/src/lib/thumbs.js";`,
        `const { vods, thumbs } = decodeCatalog(${source});`,
        `addThumbs(thumbs);`,
        `export default vods;`,
      ].join("\n");
    },
    transformIndexHtml: {
      order: "post",
      handler(html) {
        if (!script) return html;
        // Deferred, ahead of the module script, so it has run by the time the app does.
        return html.replace('<script type="module"', `<script defer src="/${script}"></script>\n    $&`);
      },
    },
  };
}
