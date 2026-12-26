const fs = require('fs');
const path = require('path');
const { cachedImage } = require('./thumbnail-cache');
const { buildThumbnailVariants } = require('./thumbnail-variants');
const { CONCURRENCY, mapLimit, shareInflight } = require('./map-limit');

// Featured items shown in the homepage spotlight hero.
// Map of IA identifier -> custom thumbnail path (served from /public), or null to use the IA thumbnail.
// Custom thumbnails must live in /public (committed) because /public/thumbnails is gitignored and
// regenerated on every build, so a path there wouldn't survive a fresh deploy.
const FEATURED_ITEMS = {
    '3-dio-asmr-do-you-like-a-pretty-girls-feet-rubs-no-talkingpanting': '/featured-thumbnail.png'
};
const ITEM_IDS = [
    'NYMPHELIA-2025-ASMR',
    'NYMPHELIA-GAMING26',
    'NYMPHELIA-2026-ASMR',
    'NYMPHELIA-2026-ASMR-2',
    'Nymphelia-2025-Archive',
    ...Object.keys(FEATURED_ITEMS)
];
// Archive "type" shown on cards and in the filters. The first rule whose pattern matches the
// item id wins; items matching none fall back to the site default (gaming for *GAMING* ids,
// otherwise stream).
const CATEGORY_RULES = [
    [/asmr/i, 'asmr'],
];
// One-off repairs: a re-uploaded copy of a VOD whose original has a broken duration.
// Exact IA file names only, never guessed. Once the repaired file is in the item with a valid
// duration it takes the original's place (a single entry, same title, date, slug and id); until
// then, or if it isn't valid, the original stays as it is.
const REPAIRED_VIDEOS = [
    {
        item: 'NYMPHELIA-GAMING26',
        original: '[12-04-26] nyaphelia - show me ur spotify wrapped ♡ !links.mp4',
        repaired: '[12-04-26](2) nyaphelia - show me ur spotify wrapped ♡ !links.mp4'
    },
    {
        item: 'NYMPHELIA-GAMING26',
        original: '[11-30-26] nyaphelia - i like drawing thick thighs i cant stop make me stop i - ♡ !links.mp4',
        repaired: '[11-30-26](2) nyaphelia - i like drawing thick thighs i cant stop make me stop i - ♡ !links.mp4'
    },
    {
        item: 'NYMPHELIA-GAMING26',
        original: '[09-11-26] nyaphelia - I SNEEZE REALLY HARD AND SOMETIMES IT MAKES ME PEE A LITTLE ♡ !discord.mp4',
        repaired: '[09-11-26](2) nyaphelia - I SNEEZE REALLY HARD AND SOMETIMES IT MAKES ME PEE A LITTLE ♡ !discord.mp4'
    },
    {
        item: 'NYMPHELIA-GAMING26',
        original: '[09-18-26] nyaphelia - gg fricking ez ♡ !discord.mp4',
        repaired: '[09-18-26](2) nyaphelia - gg fricking ez ♡ !discord.mp4'
    },
    {
        item: 'NYMPHELIA-GAMING26',
        original: '[09-25-26] nyaphelia - when i wrote this title i was holding in a pee for an hour ♡ !discord.mp4',
        repaired: '[09-25-26](2) nyaphelia - when i wrote this title i was holding in a pee for an hour ♡ !discord.mp4'
    },
    {
        item: 'NYMPHELIA-GAMING26',
        original: '[10-19-26] nyaphelia - DONT CLICK HERE ♡ !discord.mp4',
        repaired: '[10-19-26](2) nyaphelia - DONT CLICK HERE ♡ !discord.mp4'
    },
    {
        item: 'NYMPHELIA-GAMING26',
        original: '[10-26-26] nyaphelia - YAP SESSION ♡ !links.mp4',
        repaired: '[10-26-26](2) nyaphelia - YAP SESSION ♡ !links.mp4'
    },
    {
        item: 'NYMPHELIA-GAMING26',
        original: '[10-30-26] nyaphelia - scientists reveal the hi ♡ !links.mp4',
        repaired: '[10-30-26](2) nyaphelia - scientists reveal the hi ♡ !links.mp4'
    },
    {
        item: 'NYMPHELIA-GAMING26',
        original: '[11-02-26] nyaphelia - all im good for is drawing thick thighs ♡ !links.mp4',
        repaired: '[11-02-26](2) nyaphelia - all im good for is drawing thick thighs ♡ !links.mp4'
    },
    {
        item: 'NYMPHELIA-GAMING26',
        original: '[11-06-26] nyaphelia - no g00nbaiting, extremely family friendly chuubaa ♡ !links.mp4',
        repaired: '[11-06-26](2) nyaphelia - no g00nbaiting, extremely family friendly chuubaa ♡ !links.mp4'
    },
    {
        item: 'NYMPHELIA-GAMING26',
        original: '[11-20-26] nyaphelia - NOT playing gtavi (don\'t come and laugh at me) ♡ !links.mp4',
        repaired: '[11-20-26](2) nyaphelia - NOT playing gtavi (don\'t come and laugh at me) ♡ !links.mp4'
    },
    {
        item: 'NYMPHELIA-GAMING26',
        original: '[11-27-26] nyaphelia - secret stream ♡ !links.mp4',
        repaired: '[11-27-26](2) nyaphelia - secret stream ♡ !links.mp4'
    }
];
const OUTPUT_FILE = path.join(__dirname, '../src/vods/data/vods.json');
const THUMBNAILS_DIR = path.join(__dirname, '../public/thumbnails');

// Ensure thumbnails directory exists
if (!fs.existsSync(THUMBNAILS_DIR)) {
    fs.mkdirSync(THUMBNAILS_DIR, { recursive: true });
}

const FETCH_TIMEOUT_MS = 30000;

// archive.org drops some connections when many files are fetched at once, so try again before
// giving up: a thumbnail that isn't downloaded is served full size from archive.org instead.
async function download(url, attempts = 4) {
    for (let attempt = 1; ; attempt++) {
        try {
            // The signal also covers reading the body, so a stalled transfer fails (and is retried).
            const response = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
            if (response.ok) return Buffer.from(await response.arrayBuffer());
            const error = new Error(`HTTP ${response.status} - ${response.statusText}`);
            error.permanent = response.status < 500 && response.status !== 429;
            throw error;
        } catch (error) {
            if (error.permanent || attempt === attempts) throw error;
            await new Promise((resolve) => setTimeout(resolve, 1000 * attempt + Math.random() * 1000));
        }
    }
}

// Thumbnails that share a URL (e.g. the item-wide fallback image) are fetched once while in flight.
const downloadShared = shareInflight(download);

async function downloadThumbnail(url, filename, md5) {
    const destPath = path.join(THUMBNAILS_DIR, filename);
    if (fs.existsSync(destPath)) {
        return `/thumbnails/${filename}`;
    }

    try {
        const buffer = await cachedImage({ md5 }, () => downloadShared(url));
        fs.writeFileSync(destPath, buffer);
        console.log(`  -> Saved thumbnail: ${filename}`);
        return `/thumbnails/${filename}`;
    } catch (err) {
        console.error(`  -> Failed to download thumbnail ${url}:`, err.message);
        return url; // fallback to external url
    }
}

// Helper to parse date from filename: [M-D-YY] Title...
// Example: [1-11-26] Minorikyun...
function parseDateAndTitle(file) {
    const filename = file.name;
    let title = filename.replace(/(\.mp4|\.mkv|\.webm)$/i, '');
    let dateObj = null;

    // Pattern 1: [M-D-YY] or [MM-DD-YY] maybe with something like (2)
    // e.g. [2-3-26] nymphelia - ... or [12-19-25](2) nymphelia - ...
    // ny[ma]phelia covers the ASMR channel (nymphelia) and the gaming alt
    // (nyaphelia) - one letter apart. Without the alt, every gaming VOD
    // renders with a redundant "nyaphelia - " in front of its title.
    let m = filename.match(/^\[(\d{1,2})-(\d{1,2})-(\d{2,4})\](?:\(\d+\))?\s*(?:ny[ma]phelia\s*-\s*)?(.*?)(\.mp4|\.mkv|\.webm)$/i);
    if (m) {
        let [_, month, day, year, restTitle] = m;
        if (year.length === 2) year = '20' + year;
        dateObj = new Date(`${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}T00:00:00.000Z`);
        return { date: dateObj.toISOString(), title: restTitle.trim() || title };
    }

    // Pattern 2: twitch_nymphelia_YYYY-MM-DD HH-MM-SS
    m = filename.match(/^twitch_nymphelia_(\d{4})-(\d{2})-(\d{2})\s+(\d{2})-(\d{2})-(\d{2})_(.*?)(\.mp4|\.mkv|\.webm)$/i);
    if (m) {
        let [_, year, month, day, hr, min, sec, restTitle] = m;
        dateObj = new Date(`${year}-${month}-${day}T${hr}:${min}:${sec}.000Z`);
        // Cleanup title like "_1080p_Just Chatting_REACTING..."
        let cleanedTitle = restTitle.replace(/_([0-9]+p_)?(?:Just Chatting_)?/i, ' ').replace(/_/g, ' ').trim();
        return { date: dateObj.toISOString(), title: cleanedTitle || title };
    }

    // Pattern 3: nymphelia - YYYY-MM-DD - ...
    m = filename.match(/^nymphelia\s*-\s*(\d{4})-(\d{2})-(\d{2})\s*-\s*(.*?)(\.mp4|\.mkv|\.webm)$/i);
    if (m) {
        let [_, year, month, day, restTitle] = m;
        dateObj = new Date(`${year}-${month}-${day}T00:00:00.000Z`);
        // Sometimes title has [VOD_ID] at the end, that's fine to keep
        return { date: dateObj.toISOString(), title: restTitle.trim() || title };
    }

    // Pattern 4: DD.MM.YY-xxx.mp4
    m = filename.match(/^(\d{1,2})[\._](\d{1,2})[\._](\d{2,4})-(.*?)(\.mp4|\.mkv|\.webm)$/i);
    if (m) {
        let [_, day, month, year, restTitle] = m;
        if (year.length === 2) year = '20' + year;
        dateObj = new Date(`${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}T00:00:00.000Z`);
        return { date: dateObj.toISOString(), title: title };
    }

    // Pattern 5: Nymphelia_YYYY_MM_DD...
    m = filename.match(/^nymphelia_(\d{4})_(\d{2})_(\d{2})_*(.*?)(\.mp4|\.mkv|\.webm)$/i);
    if (m) {
        let [_, year, month, day, restTitle] = m;
        dateObj = new Date(`${year}-${month}-${day}T00:00:00.000Z`);
        return { date: dateObj.toISOString(), title: title };
    }

    // Fallback: Use file.mtime if available
    let fallbackDate = new Date();
    if (file.mtime) {
        // file.mtime is seconds since epoch
        fallbackDate = new Date(parseInt(file.mtime) * 1000);
    } else {
        fallbackDate = new Date('2024-01-01T00:00:00.000Z');
    }

    return {
        date: fallbackDate.toISOString(),
        title: title
    };
}

function formatDuration(seconds) {
    if (!seconds) return "00:00:00";
    const secNum = parseInt(seconds, 10);
    const hours   = Math.floor(secNum / 3600);
    const minutes = Math.floor((secNum - (hours * 3600)) / 60);
    const secs    = secNum - (hours * 3600) - (minutes * 60);

    const hDisplay = hours.toString().padStart(2, '0');
    const mDisplay = minutes.toString().padStart(2, '0');
    const sDisplay = secs.toString().padStart(2, '0');
    
    return `${hDisplay}:${mDisplay}:${sDisplay}`;
}

// Chat replay sidecar: "<video file name without extension>.chat.json", uploaded
// next to the video in the same IA item (written by scripts/chat-sync). Exact name match
// only - never guessed from the title, date or Twitch id. Returns the file entry
// or null.
const VIDEO_EXT = /\.(mp4|mkv|webm)$/i;
function findChatSidecar(files, videoName) {
    if (typeof videoName !== 'string' || !VIDEO_EXT.test(videoName)) return null;
    const current = files.filter(f => f && typeof f.name === 'string' && !f.old_version && !f.deleted);
    const stem = videoName.replace(VIDEO_EXT, '');
    // Count all current videos, even ones too small to appear in the manifest.
    if (current.filter(f => VIDEO_EXT.test(f.name) && f.name.replace(VIDEO_EXT, '') === stem).length > 1) return null;
    const expected = `${videoName.replace(VIDEO_EXT, '')}.chat.json`;
    const hits = current.filter(f => f.name === expected && Number.isFinite(Number(f.size)) && Number(f.size) > 0);
    return hits.length === 1 ? hits[0] : null;
}

// IA reports a video's length in seconds ("0" or missing when it couldn't read it).
function hasValidDuration(file) {
    const seconds = Number(file.length || file.duration);
    return Number.isFinite(seconds) && seconds > 0;
}

// Applies REPAIRED_VIDEOS to an item's video files. Returns the files to publish and a Map of
// repaired file name -> the original file entry it replaces. A rule acts only when both files
// are current in the item: a valid repaired file replaces the original, an invalid one is
// dropped and the original stays. With only one of the two present, nothing changes.
function resolveRepairedVideos(itemId, videoFiles, rules = REPAIRED_VIDEOS) {
    const current = (name) => videoFiles.filter(f => f.name === name && !f.old_version && !f.deleted);
    const replaced = new Map();
    let files = videoFiles;
    for (const rule of rules) {
        if (rule.item !== itemId) continue;
        const originals = current(rule.original);
        const repaired = current(rule.repaired);
        if (originals.length !== 1 || repaired.length !== 1) continue;
        if (hasValidDuration(repaired[0])) {
            files = files.filter(f => f !== originals[0]);
            replaced.set(repaired[0].name, originals[0]);
            console.log(`  -> Using repaired file for "${rule.original}"`);
        } else {
            files = files.filter(f => f !== repaired[0]);
            console.warn(`  -> Repaired file has no valid duration yet, keeping the original: "${rule.original}"`);
        }
    }
    return { files, replaced };
}

async function fetchVods() {
    let allVods = [];
    // Last good catalog: if an item can't be read this run, its VODs are kept from here
    // instead of disappearing from the site until the next successful build.
    let previous = [];
    try {
        previous = JSON.parse(fs.readFileSync(OUTPUT_FILE, 'utf8'));
    } catch {
        // first run: no catalog yet
    }
    const failed = [];

    for (const ITEM_ID of ITEM_IDS) {
        console.log(`Fetching metadata for ${ITEM_ID}...`);
        const METADATA_URL = `https://archive.org/metadata/${ITEM_ID}`;
        const DOWNLOAD_BASE = `https://archive.org/download/${ITEM_ID}`;
        
        try {
            const response = await fetch(METADATA_URL);
            if (!response.ok) {
                console.error(`HTTP error! status: ${response.status} for ${ITEM_ID}`);
                failed.push(ITEM_ID);
                continue;
            }
            
            const data = await response.json();
            const files = data.files;
            
            if (!files) {
                console.error(`No files found in metadata for ${ITEM_ID}.`);
                failed.push(ITEM_ID);
                continue;
            }

            // Filter for video files (mp4, mkv, webm) and exclude derivatives/thumbnails
            const allVideoFiles = files.filter(file => {
                const name = file.name.toLowerCase();
                const isVideo = name.endsWith('.mp4') || name.endsWith('.mkv') || name.endsWith('.webm');
                
                // Exclude common derivative suffixes
                if (name.endsWith('.ia.mp4')) return false; 
                if (name.endsWith('.512kb.mp4')) return false;
                
                return isVideo && file.format !== 'Thumbnail' && file.format !== 'Metadata' && file.size > 1000000; // >1MB
            });

            const { files: videoFiles, replaced } = resolveRepairedVideos(ITEM_ID, allVideoFiles);

            // Two videos sharing a base name (a.mp4 + a.mkv) would claim one sidecar: skip it.
            const baseCounts = new Map();
            for (const f of videoFiles) {
                const base = f.name.replace(VIDEO_EXT, '');
                baseCounts.set(base, (baseCounts.get(base) || 0) + 1);
            }

            const vods = await mapLimit(videoFiles, CONCURRENCY, async file => {
                // A repaired file keeps the identity (title, date, slug, id) of the original it replaces.
                const original = replaced.get(file.name);
                const { date, title } = parseDateAndTitle(original || file);

                // Construct direct download link
                const videoUrl = `${DOWNLOAD_BASE}/${encodeURIComponent(file.name)}`;

                // Try to find a thumbnail (the repaired file's own, then the original's)
                let thumbFile;
                for (const source of [file, original].filter(Boolean)) {
                    const baseName = source.name.substring(0, source.name.lastIndexOf('.'));

                    thumbFile = files.find(f =>
                        (f.name.includes(`${baseName}_000001.jpg`) || f.name.includes(`${baseName}.jpg`)) &&
                        f.format === 'Thumbnail'
                    );

                    if (!thumbFile) {
                         thumbFile = files.find(f => f.name.includes(baseName) && f.format === 'Thumbnail');
                    }
                    if (thumbFile) break;
                }

                const thumbnailUrl = thumbFile 
                    ? `${DOWNLOAD_BASE}/${encodeURIComponent(thumbFile.name)}`
                    : `https://archive.org/services/img/${ITEM_ID}`;

                const safeFilename = `${ITEM_ID}_${file.name.replace(/[^a-z0-9]/gi, '_').toLowerCase()}.jpg`;
                const localThumbnailUrl = await downloadThumbnail(thumbnailUrl, safeFilename, thumbFile?.md5);

                const sidecar = baseCounts.get(file.name.replace(VIDEO_EXT, '')) === 1 ? findChatSidecar(files, file.name) : null;

                return {
                    id: `${ITEM_ID}/${(original || file).name}`, // Create a composite ID to avoid collisions across items
                    item_id: ITEM_ID,
                    category: CATEGORY_RULES.find(([re]) => re.test(ITEM_ID))?.[1],
                    featured: ITEM_ID in FEATURED_ITEMS,
                    file_name: file.name,
                    title: title || file.name,
                    createdAt: date,
                    duration: formatDuration(file.length || file.duration), 
                    thumbnail_url: FEATURED_ITEMS[ITEM_ID] || localThumbnailUrl,
                    thumbnail_source: thumbnailUrl,
                    video_url: videoUrl,
                    drive: [], // Keep structure compatible
                    youtube: [],
                    games: [],
                    chapters: [],
                    // The sidecar owns the offset; do not silently override it with zero.
                    ...(sidecar && { chat: { url: `${DOWNLOAD_BASE}/${encodeURIComponent(sidecar.name)}` } })
                };
            });

            allVods = allVods.concat(vods);
            console.log(`Found ${vods.length} VODs in ${ITEM_ID}.`);

        } catch (error) {
            console.error(`Error fetching VODs for ${ITEM_ID}:`, error);
            failed.push(ITEM_ID);
        }
    }

    for (const ITEM_ID of failed) {
        const kept = previous.filter((v) => v.item_id === ITEM_ID);
        for (const v of kept) {
            // Generated thumbnails aren't committed, so fetch them again for kept VODs.
            if (v.thumbnail_source && String(v.thumbnail_url).startsWith('/thumbnails/')) {
                v.thumbnail_url = await downloadThumbnail(v.thumbnail_source, path.basename(v.thumbnail_url));
            }
        }
        if (kept.length) console.warn(`Keeping ${kept.length} VOD(s) for ${ITEM_ID} from the last catalog.`);
        allVods = allVods.concat(kept);
    }

    try {
        // Sort all accumulated vods by date descending
        allVods.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

        console.log(`\nTotal: Found ${allVods.length} VODs across all collections.`);
        
        // Write to file
        fs.writeFileSync(OUTPUT_FILE, JSON.stringify(allVods, null, 2));
        console.log(`Successfully saved to ${OUTPUT_FILE}`);
    } catch (error) {
        console.error('Error saving combined VODs:', error);
        process.exit(1);
    }

    try {
        await buildThumbnailVariants(allVods.map((v) => v.thumbnail_url));
    } catch (error) {
        console.warn('Skipping resized thumbnails:', error.message);
    }
}

if (require.main === module) fetchVods();

module.exports = { findChatSidecar, resolveRepairedVideos, parseDateAndTitle, REPAIRED_VIDEOS };
