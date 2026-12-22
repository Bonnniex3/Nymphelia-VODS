// The home and watch pages are separate chunks the router asks for only once the app
// is running. This adds a few lines to index.html that request the landing page's
// chunk (and its CSS) alongside the entry instead of after it.
const ROUTES = [
  { test: 'p==="/"', entry: "src/home/Home.jsx" },
  { test: 'p.indexOf("/vod/")===0', entry: "src/watch/Watch.jsx" },
];

function filesFor(bundle, entry) {
  const chunks = Object.values(bundle).filter((c) => c.type === "chunk");
  const main = chunks.find((c) => c.isEntry);
  const already = new Set([main.fileName, ...main.imports]);
  const root = chunks.find((c) => c.facadeModuleId?.replaceAll("\\", "/").endsWith(entry));
  if (!root) return [];
  const files = [];
  const visit = (name) => {
    if (already.has(name)) return;
    already.add(name);
    const chunk = bundle[name];
    files.push(name, ...(chunk.viteMetadata?.importedCss ?? []));
    chunk.imports.forEach(visit);
  };
  visit(root.fileName);
  return files.map((f) => `/${f}`);
}

export default function preloadRoutes() {
  return {
    name: "preload-routes",
    apply: "build",
    transformIndexHtml: {
      order: "post",
      handler(html, { bundle }) {
        const list = ROUTES.map((r) => `${r.test}?${JSON.stringify(filesFor(bundle, r.entry))}:`).join("");
        const script =
          `<script>(function(p){(${list}[]).forEach(function(h){var l=document.createElement("link"),css=/\\.css$/.test(h);` +
          `l.rel=css?"preload":"modulepreload";if(css)l.as="style";l.crossOrigin="";l.href=h;document.head.appendChild(l)})})(location.pathname)</script>`;
        // After the charset declaration, ahead of anything that would hold the script back.
        return html.replace(/<meta charset="utf-8"\s*\/?>/i, (meta) => `${meta}\n    ${script}`);
      },
    },
  };
}
