// The VOD manifest in the compact form the bundle ships: scripts/vite/vods-manifest.mjs
// encodes vods.json at build time and the app decodes it back here. Anything that follows
// from the item id and file name is left out; anything that doesn't is kept as written.

const DOWNLOAD = "https://archive.org/download";
const MIDNIGHT = "T00:00:00.000Z";
const LISTS = ["drive", "youtube", "games", "chapters"];
// Read by the build only, never by the app.
const DROPPED = ["thumbnail_source"];

const stem = (name) => name.replace(/\.(mp4|mkv|webm)$/i, "");

// What a record looks like when nothing about it is unusual.
function defaults(item, fileName) {
  return {
    id: `${item}/${fileName}`,
    thumbnail_url: `/thumbnails/${item}_${fileName.replace(/[^a-z0-9]/gi, "_").toLowerCase()}.jpg`,
    video_url: `${DOWNLOAD}/${item}/${encodeURIComponent(fileName)}`,
  };
}
const chatUrl = (item, fileName) => `${DOWNLOAD}/${item}/${encodeURIComponent(`${stem(fileName)}.chat.json`)}`;

const PER_ITEM = ["item_id", "category", "featured"];
const PER_ROW = ["file_name", "title", "createdAt", "duration"];

/**
 * `thumbs` maps a thumbnail_url to its generated variants, `[hash, ...widths]`.
 * Rows are [item, name, title, date, duration, extras?, thumb?].
 */
export function encodeCatalog(vods, thumbs = {}) {
  const items = [];
  const itemIndex = new Map();
  const rows = vods.map((vod) => {
    const group = PER_ITEM.map((key) => vod[key] ?? null);
    const groupKey = JSON.stringify(group);
    if (!itemIndex.has(groupKey)) itemIndex.set(groupKey, items.push(group) - 1);

    const { item_id: item, file_name: fileName, title, createdAt } = vod;
    // The title is normally part of the file name, so only what surrounds it is stored.
    const at = title ? fileName.indexOf(title) : -1;
    const name = at === -1 ? fileName : [fileName.slice(0, at), fileName.slice(at + title.length)];
    const date = createdAt.endsWith(MIDNIGHT) ? createdAt.slice(0, -MIDNIGHT.length) : createdAt;

    const base = defaults(item, fileName);
    const extras = {};
    for (const [key, value] of Object.entries(vod)) {
      if (PER_ITEM.includes(key) || PER_ROW.includes(key) || DROPPED.includes(key)) continue;
      if (LISTS.includes(key) && Array.isArray(value) && value.length === 0) continue;
      if (key === "chat" && value?.url === chatUrl(item, fileName) && Object.keys(value).length === 1) extras.$chat = 1;
      else if (value !== base[key]) extras[key] = value;
    }
    const missing = [...LISTS, "thumbnail_url", "video_url"].filter((key) => !(key in vod));
    if (missing.length) extras.$missing = missing;

    const row = [itemIndex.get(groupKey), name, title, date, vod.duration];
    const thumb = thumbs[vod.thumbnail_url];
    if (Object.keys(extras).length || thumb) row.push(Object.keys(extras).length ? extras : 0);
    if (thumb) row.push(thumb);
    return row;
  });
  return { items, rows };
}

/** Returns the records, plus `thumbs` keyed by thumbnail_url as passed to encodeCatalog. */
export function decodeCatalog({ items = [], rows = [] } = {}) {
  const thumbs = {};
  const vods = rows.map(([index, name, title, date, duration, extras, thumb]) => {
    const group = items[index];
    const fileName = typeof name === "string" ? name : name[0] + title + name[1];
    const vod = {
      ...defaults(group[0], fileName),
      file_name: fileName,
      title,
      createdAt: date.includes("T") ? date : date + MIDNIGHT,
      duration,
    };
    PER_ITEM.forEach((key, i) => {
      if (group[i] !== null) vod[key] = group[i];
    });
    for (const key of LISTS) vod[key] = [];
    if (extras) {
      const { $chat, $missing, ...rest } = extras;
      Object.assign(vod, rest);
      if ($chat) vod.chat = { url: chatUrl(group[0], fileName) };
      for (const key of $missing || []) delete vod[key];
    }
    if (thumb) thumbs[vod.thumbnail_url] = thumb;
    return vod;
  });
  return { vods, thumbs };
}
