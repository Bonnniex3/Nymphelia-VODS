// Downloaded thumbnails, kept between builds. public/thumbnails isn't committed, so a deploy
// would otherwise fetch every one of them from archive.org again.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

// Vercel keeps node_modules/.cache between builds.
const CACHE_DIR = path.join(__dirname, '../node_modules/.cache/thumbnail-originals');

/**
 * The image from the cache, else from `load()`. `md5` is the checksum archive.org lists for it:
 * replaced art has a new one, and a download that doesn't match (an error page) isn't kept.
 * An image without a checksum needs a `name` that changes whenever the image would. With
 * neither, or with no `cacheDir`, the image is loaded every time.
 */
async function cachedImage({ md5, name = md5 }, load, cacheDir = CACHE_DIR) {
    if (!name || !cacheDir) return load();
    const cached = path.join(cacheDir, name);
    if (fs.existsSync(cached)) return fs.readFileSync(cached);

    const image = await load();
    if (md5 && crypto.createHash('md5').update(image).digest('hex') !== md5) return image;
    fs.mkdirSync(cacheDir, { recursive: true });
    // Renamed into place so an interrupted build never leaves half a file.
    const partial = `${cached}.${process.pid}`;
    fs.writeFileSync(partial, image);
    fs.renameSync(partial, cached);
    return image;
}

module.exports = { CACHE_DIR, cachedImage };
