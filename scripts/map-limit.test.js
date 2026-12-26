'use strict';

// Offline and deterministic: `node --test scripts/map-limit.test.js` (no network, no timers).
const test = require('node:test');
const assert = require('node:assert/strict');
const { CONCURRENCY, mapLimit, shareInflight } = require('./map-limit');

const tick = () => new Promise((resolve) => setImmediate(resolve));
// Simulated download: finishes after `ticks` event-loop turns (later items finish sooner, so
// completion order differs from input order) while recording how many are in flight.
function simulate(items, ticksFor) {
    const stats = { inFlight: 0, peak: 0, started: 0 };
    const fn = async (item, i) => {
        stats.started++;
        stats.peak = Math.max(stats.peak, ++stats.inFlight);
        try {
            for (let t = ticksFor(item, i); t > 0; t--) await tick();
            if (item.fail) throw new Error(`item ${i} failed`);
            return { i, name: item.name };
        } finally {
            stats.inFlight--;
        }
    };
    return { fn, stats };
}
const items = Array.from({ length: 50 }, (_, i) => ({ name: `vod-${i}`, fail: false }));

test('limit is six', () => assert.equal(CONCURRENCY, 6));

test('50 items: output keeps input order and at most six run at once', async () => {
    const { fn, stats } = simulate(items, (_, i) => 1 + ((50 - i) % 7));
    const out = await mapLimit(items, CONCURRENCY, fn);
    assert.deepEqual(out.map((r) => r.i), items.map((_, i) => i));
    assert.equal(stats.peak, 6);
    assert.equal(stats.started, 50);
    assert.equal(stats.inFlight, 0);
});

test('unbounded Promise.all baseline starts all 50 together', async () => {
    const { fn, stats } = simulate(items, () => 2);
    await Promise.all(items.map(fn));
    assert.equal(stats.peak, 50);
});

test('fewer items than workers, and empty input', async () => {
    const { fn, stats } = simulate(items.slice(0, 3), () => 1);
    assert.equal((await mapLimit(items.slice(0, 3), CONCURRENCY, fn)).length, 3);
    assert.equal(stats.peak, 3);
    assert.deepEqual(await mapLimit([], CONCURRENCY, fn), []);
});

test('callers that handle their own errors (like downloadThumbnail) keep every slot in order', async () => {
    const flaky = items.map((it, i) => ({ ...it, fail: i % 5 === 0 }));
    const { fn, stats } = simulate(flaky, (_, i) => 1 + (i % 3));
    const out = await mapLimit(flaky, CONCURRENCY, (item, i) => fn(item, i).catch(() => ({ i, name: item.name, fallback: true })));
    assert.deepEqual(out.map((r) => r.i), flaky.map((_, i) => i));
    assert.equal(out.filter((r) => r.fallback).length, 10);
    assert.equal(stats.peak, 6);
});

test('an unhandled error rejects and stops starting new items', async () => {
    const bad = items.map((it, i) => ({ ...it, fail: i === 7 }));
    const { fn, stats } = simulate(bad, () => 2);
    await assert.rejects(mapLimit(bad, CONCURRENCY, fn), /item 7 failed/);
    for (let t = 0; t < 10; t++) await tick(); // let the other workers finish what they had
    assert.ok(stats.started < 50, `started ${stats.started}`);
    assert.equal(stats.inFlight, 0);
    assert.ok(stats.peak <= 6);
});

test('shareInflight: identical URLs in flight share one download, nothing is kept afterwards', async () => {
    let calls = 0;
    const urls = Array.from({ length: 50 }, (_, i) => `https://archive.org/img/${i % 5}`); // 5 distinct
    const download = shareInflight(async (url) => { calls++; await tick(); await tick(); return Buffer.from(url); });
    const out = await mapLimit(urls, CONCURRENCY, (url) => download(url));
    assert.deepEqual(out.map(String), urls);
    assert.ok(calls < 50, `${calls} downloads`);
    const before = calls;
    await download(urls[0]); // settled earlier, so a new call downloads again (nothing retained)
    assert.equal(calls, before + 1);
});

test('shareInflight: a failure is shared by concurrent callers, then retried by later ones', async () => {
    let calls = 0;
    const download = shareInflight(async () => { calls++; await tick(); if (calls === 1) throw new Error('boom'); return 'ok'; });
    const [a, b] = await Promise.allSettled([download('u'), download('u')]);
    assert.equal(a.status, 'rejected');
    assert.equal(b.status, 'rejected');
    assert.equal(calls, 1);
    assert.equal(await download('u'), 'ok');
});
