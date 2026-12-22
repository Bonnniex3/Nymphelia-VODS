// The eager faces in main.jsx only hold the characters the site itself can show (see
// scripts/vite/font-subset.mjs). Anything else (chat, typed or linked text) comes from the full
// set; the browser then fetches just the files the characters on screen need.
let requested = false;

export function loadChatFonts() {
  if (requested) return;
  requested = true;
  import("virtual:fonts-full.css").catch(() => {
    requested = false; // offline or a new deploy: try again next time
  });
}

const BEYOND_ASCII = /[^\t\n\r -~]/;

/** Watch for text that could hold any character: typed into a field, or carried in a link. */
export function watchForWideText() {
  addEventListener(
    "input",
    (e) => {
      if (BEYOND_ASCII.test(e.target.value ?? "")) loadChatFonts();
    },
    true,
  );
  let url = location.href;
  try {
    url = decodeURIComponent(url.replace(/\+/g, " "));
  } catch {
    /* malformed escapes: nothing to decode */
  }
  if (BEYOND_ASCII.test(url)) loadChatFonts();
}
