// Puts the boot screen (src/shell/Loading.jsx) into index.html itself, so it shows as soon as
// the page arrives instead of once React is running; the app replaces it on its first render.
// The stylesheet moves below it: a stylesheet in <head> holds back everything, one in <body>
// only what follows, and the browser still waits for it before running the app.
import { Buffer } from "node:buffer";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const at = (path) => fileURLToPath(new URL(`../../${path}`, import.meta.url));

/** The site's colours, from the design tokens in index.css. */
export function readTokens(css) {
  const token = (name) => {
    const value = css.match(new RegExp(`--${name}:\\s*([^;]+);`))?.[1];
    if (!value) throw new Error(`boot-shell: no --${name} in index.css`);
    return value.trim();
  };
  return { void: token("color-void"), ink: token("color-ink"), blush: token("color-blush"), line: token("color-line-strong"), holo: token("holo") };
}

// Same boxes as Loading.jsx, so nothing moves when React takes over.
export const shell = (c, avatar) => `<style>
body{margin:0}
#boot{display:grid;min-height:100dvh;place-items:center;padding:6rem 0;box-sizing:border-box}
#boot *{box-sizing:border-box}
#boot>div{display:flex;flex-direction:column;align-items:center;gap:1.25rem}
#boot .b-pfp{position:relative;width:5rem;height:5rem;animation:b-float 6s ease-in-out infinite}
#boot .b-ring{position:absolute;inset:-.375rem;border-radius:50%;background:${c.holo} 0 50%/200% 100%;opacity:.8;filter:blur(2px)}
#boot img{position:relative;display:block;width:5rem;height:5rem;border-radius:50%;border:2px solid ${c.void}}
#boot .b-load{width:11rem}
#boot .b-label{display:flex;justify-content:space-between;margin-bottom:.5rem;font:12px/16px "DotGothic16",ui-monospace,monospace;color:color-mix(in oklab,${c.blush} 80%,transparent)}
#boot .b-label :last-child{animation:b-blink 1.1s steps(1,end) infinite}
#boot .b-bar{position:relative;height:.625rem;overflow:hidden;border-radius:99px;border:1px solid ${c.line};background:${c.ink};padding:2px}
#boot .b-bar i{display:block;height:100%;width:40%;border-radius:99px;background:${c.holo} 0 50%/200% 100%;animation:b-slide 1.4s cubic-bezier(.2,.8,.2,1) infinite}
@keyframes b-float{50%{transform:translateY(-6px)}}@keyframes b-blink{50%{opacity:0}}@keyframes b-slide{0%{transform:translateX(-100%)}to{transform:translateX(250%)}}
@media (prefers-reduced-motion:reduce){#boot *{animation:none!important}}
</style><noscript><style>#boot{display:none}</style></noscript><div id="boot" role="status"><div><div class="b-pfp"><div class="b-ring"></div><img src="${avatar}" alt="" width="80" height="80"></div><div class="b-load"><div class="b-label"><span>booting</span><span>▮</span></div><div class="b-bar"><i></i></div></div></div></div>`;

export default function bootShell() {
  return {
    name: "boot-shell",
    apply: "build",
    transformIndexHtml: {
      order: "post",
      async handler(html) {
        const avatar = await sharp(Buffer.from(readFileSync(at("src/assets/pfp.webp")))).resize(144, 144).webp({ quality: 60 }).toBuffer();
        const body = shell(readTokens(readFileSync(at("src/styles/index.css"), "utf8")), `data:image/webp;base64,${avatar.toString("base64")}`);
        const styles = [];
        const rest = html.replace(/\s*<link rel="stylesheet"[^>]*>/g, (link) => (styles.push(link.trim()), ""));
        // Function replacements: "$" in the markup must stay as it is.
        return rest.replace('<div id="root"></div>', () => `<div id="root">${body.replace(/\n/g, "")}</div>\n    ${styles.join("\n    ")}`);
      },
    },
  };
}
