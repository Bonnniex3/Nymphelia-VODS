import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import vodsManifest from "./scripts/vite/vods-manifest.mjs";
import bootShell from "./scripts/vite/boot-shell.mjs";
import fontSubset from "./scripts/vite/font-subset.mjs";
import preloadRoutes from "./scripts/vite/preload-routes.mjs";

// Placeholder archive: while the real manifest is empty (no IA collections yet), or
// with `vite --mode mock`, the VOD manifest is swapped for a sample archive so the
// site is fully browsable. As soon as `npm run fetch-vods` writes real VODs, every
// build (including production) uses them and the samples drop out automatically.
const SAMPLE_VODS = fileURLToPath(new URL("./src/vods/data/vods.sample.js", import.meta.url));
const REAL_VODS = new URL("./src/vods/data/vods.json", import.meta.url);
const hasRealVods = () => {
  try {
    return JSON.parse(readFileSync(REAL_VODS, "utf8")).length > 0;
  } catch {
    return false;
  }
};

// The VODs are plain MP4 (or MKV / WebM) files the browser plays itself, so take the
// Video.js build without the HLS/DASH engine. The alias covers videojs-hotkeys too,
// which has to register on the same instance.
const videoJsCore = { find: /^video\.js$/, replacement: "video.js/core.es.js" };
// Nothing here has captions or subtitles, so the WebVTT parser is left out too.
// (Adding a text track means removing this line.)
const noVtt = { find: /^videojs-vtt\.js$/, replacement: fileURLToPath(new URL("./src/watch/noVtt.js", import.meta.url)) };

export default defineConfig(({ mode }) => ({
  plugins: [vodsManifest(), fontSubset(), react(), tailwindcss(), preloadRoutes(), bootShell()],
  resolve: {
    alias: [videoJsCore, noVtt, ...(mode === "mock" || !hasRealVods() ? [{ find: /^.*\/vods\.json$/, replacement: SAMPLE_VODS }] : [])],
  },
  server: { port: 3000 },
  preview: { port: 3000 },
  build: {
    // Vercel and Netlify are both configured to serve `prod/`.
    outDir: "prod",
    emptyOutDir: true,
    chunkSizeWarningLimit: 800,
    rolldownOptions: {
      output: {
        // The framework changes far less often than the site, so it stays cached across deploys.
        codeSplitting: {
          groups: [{ name: "react", test: /node_modules[\\/](react|react-dom|scheduler|react-router|react-router-dom|cookie|set-cookie-parser)[\\/]/ }],
        },
      },
    },
    // Never base64 fonts into CSS; the unicode-range subsets should load on demand.
    assetsInlineLimit: (file) => (/\.(woff2?|ttf|otf)$/.test(file) ? false : undefined),
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.js"],
  },
}));
