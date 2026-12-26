'use strict';

// Bounds how many thumbnails fetch-vods.js downloads at once: starting every file together made
// archive.org drop connections (and held every image in memory at the same time).
const CONCURRENCY = 6;

/** Run fn over items with at most `limit` in flight; results keep the input order. On the first
 *  error nothing new is started and the returned promise rejects with it. */
async function mapLimit(items, limit, fn) {
    const results = new Array(items.length);
    let next = 0, failed = false;
    const worker = async () => {
        while (!failed && next < items.length) {
            const i = next++;
            try { results[i] = await fn(items[i], i); } catch (err) { failed = true; throw err; }
        }
    };
    await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
    return results;
}

/** Calls with the same key at the same time share one in-flight call to fn(key, ...args).
 *  Nothing is kept once it settles, so no image stays in memory afterwards. */
function shareInflight(fn) {
    const pending = new Map();
    return (key, ...args) => {
        if (!pending.has(key)) pending.set(key, fn(key, ...args).finally(() => pending.delete(key)));
        return pending.get(key);
    };
}

module.exports = { CONCURRENCY, mapLimit, shareInflight };
