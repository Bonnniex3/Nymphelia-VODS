// Resized AVIF and WebP copies of the thumbnails, for src/ui/Thumb.jsx's <picture>.
// The originals keep their URLs: link previews and shared links use them.
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const PUBLIC_DIR = path.join(__dirname, '../public');
// Vercel keeps node_modules/.cache between builds, so only new thumbnails get encoded.
const CACHE_DIR = path.join(__dirname, '../node_modules/.cache/thumbnail-variants');
// Small list slots, cards on a 1x screen, cards on a phone or 2x screen.
const WIDTHS = [240, 480, 720];
// Only for sources big enough to fill a large player.
const LARGE = 1280;
// Smaller sources are stretched on screen, where a second encode shows, and are tiny already.
const SMALLEST = 480;
const FORMATS = { avif: { quality: 50, effort: 3 }, webp: { quality: 78 } };

function widthsFor(sourceWidth) {
    if (sourceWidth < SMALLEST) return [];
    const max = Math.min(sourceWidth, sourceWidth >= LARGE ? LARGE : WIDTHS[WIDTHS.length - 1]);
    return [...WIDTHS.filter((w) => w < max), max];
}

// Runs `work` over `items`, a few at a time.
async function pool(items, size, work) {
    let next = 0;
    await Promise.all(Array.from({ length: size }, async () => {
        while (next < items.length) await work(items[next++]);
    }));
}

// Identical files under two paths share a hash, so workers encoding them at the same time
// share one encode. Entries leave the map as soon as they settle: nothing is kept, and a
// failure isn't remembered.
const encoding = new Map();
function encodeOnce(cached, encode) {
    if (!encoding.has(cached)) encoding.set(cached, encode().finally(() => encoding.delete(cached)));
    return encoding.get(cached);
}

/**
 * Writes the variants of every local thumbnail in `urls`, and `variants.json` mapping each
 * url to `[hash, ...widths]`. A thumbnail that can't be encoded is left out of the map, so
 * the site shows its original.
 */
async function buildThumbnailVariants(urls, { publicDir = PUBLIC_DIR, cacheDir = CACHE_DIR } = {}) {
    const outDir = path.join(publicDir, 'thumbnails/v');
    const map = {};
    let sharp;
    try {
        sharp = require('sharp');
        sharp.concurrency(1);
    } catch (err) {
        console.warn('sharp is unavailable, serving original thumbnails:', err.message);
    }
    fs.mkdirSync(outDir, { recursive: true });
    fs.mkdirSync(cacheDir, { recursive: true });
    const local = sharp ? [...new Set(urls)].filter((url) => typeof url === 'string' && /^\/[^/]/.test(url)) : [];
    let failed = 0;

    // Each worker holds a source in memory; libuv's pool runs 4 at a time, so more only wait.
    await pool(local, Math.min(os.availableParallelism(), 4), async (url) => {
        try {
            // Read into a Buffer: the long file names can exceed what sharp can open on Windows.
            const source = fs.readFileSync(path.join(publicDir, url));
            const hash = crypto.createHash('sha256').update(source).update(JSON.stringify(FORMATS)).digest('base64url').slice(0, 10);
            const widths = widthsFor((await sharp(source).metadata()).width);
            if (!widths.length) return;
            for (const width of widths) {
                for (const [format, options] of Object.entries(FORMATS)) {
                    const name = `${hash}-${width}.${format}`;
                    const target = path.join(outDir, name);
                    if (fs.existsSync(target)) continue;
                    const cached = path.join(cacheDir, name);
                    if (!fs.existsSync(cached)) {
                        await encodeOnce(cached, async () => {
                            const output = await sharp(source).resize({ width, withoutEnlargement: true })[format](options).toBuffer();
                            // Renamed into place so an interrupted build never leaves half a file.
                            const partial = `${cached}.${process.pid}`;
                            fs.writeFileSync(partial, output);
                            fs.renameSync(partial, cached);
                        });
                    }
                    fs.copyFileSync(cached, target);
                }
            }
            map[url] = [hash, ...widths];
        } catch (err) {
            failed++;
            console.warn(`  -> No resized thumbnail for ${url}:`, err.message);
        }
    });

    fs.writeFileSync(path.join(publicDir, 'thumbnails/variants.json'), JSON.stringify(map));
    console.log(`Resized thumbnails: ${Object.keys(map).length} ready, ${failed} failed.`);
    return map;
}

module.exports = { buildThumbnailVariants, widthsFor };
