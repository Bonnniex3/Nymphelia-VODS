// Resized AVIF/WebP copies of the thumbnails, written by scripts/thumbnail-variants.js during the
// build. A thumbnail with no entry (external URL, mock data, failed encode) is used as is.
const VARIANTS = new Map();

export function addThumbs(entries) {
  for (const [url, entry] of Object.entries(entries)) VARIANTS.set(url, entry);
}

export const variantPath = (hash, width, format) => `/thumbnails/v/${hash}-${width}.${format}`;

export function srcSets(url) {
  const entry = VARIANTS.get(url);
  if (!entry) return null;
  const [hash, ...widths] = entry;
  const set = (format) => widths.map((w) => `${variantPath(hash, w, format)} ${w}w`).join(", ");
  return { avif: set("avif"), webp: set("webp") };
}

// A tiny AVIF, to tell whether <picture> will have picked AVIF. Resolves long before a player mounts.
let avif = false;
if (typeof Image !== "undefined") {
  const probe = new Image();
  probe.onload = () => {
    avif = true;
  };
  probe.src =
    "data:image/avif;base64,AAAAHGZ0eXBhdmlmAAAAAG1pZjFhdmlmbWlhZgAAANZtZXRhAAAAAAAAACFoZGxyAAAAAAAAAABwaWN0AAAAAAAAAAAAAAAAAAAAACJpbG9jAAAAAERAAAEAAQAAAAAA+gABAAAAAAAAAB4AAAAjaWluZgAAAAAAAQAAABVpbmZlAgAAAAABAABhdjAxAAAAAA5waXRtAAAAAAABAAAAVmlwcnAAAAA4aXBjbwAAAAxhdjFDgSACAAAAABRpc3BlAAAAAAAAAAIAAAACAAAAEHBpeGkAAAAAAwgICAAAABZpcG1hAAAAAAAAAAEAAQOBAgMAAAAmbWRhdBIACgc4ADbQENBpMhEcQmLk4AAWAAAAkDWOPH6IUA==";
}

/** A single URL for places that can't use <picture> (video poster, canvas sampling). */
export function posterOf(url, width = 720) {
  const entry = VARIANTS.get(url);
  if (!entry) return url;
  const [hash, ...widths] = entry;
  const w = widths.find((x) => x >= width) ?? widths[widths.length - 1];
  return variantPath(hash, w, avif ? "avif" : "webp");
}

// The player's rendered width; Watch's <Thumb> underlay uses the same `sizes`.
export const PLAYER_SIZES = "(min-width: 1024px) 70vw, 100vw";

/** The player's poster: the copy the underlay already picked, so it isn't fetched twice. */
export const playerPoster = (url) => posterOf(url, window.innerWidth * (window.innerWidth >= 1024 ? 0.7 : 1) * (window.devicePixelRatio || 1));
