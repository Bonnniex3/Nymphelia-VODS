'use strict';

// Offline: `node --test scripts/thumbnail-variants.test.js`. sharp is a mock (nothing is decoded,
// encoded or installed) that counts the sources it holds at once and the encodes it runs.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const Module = require('module');
const os = require('os');
const path = require('path');
const { buildThumbnailVariants } = require('./thumbnail-variants');

const tick = () => new Promise((resolve) => setImmediate(resolve));
const stats = { live: new Map(), peak: 0, encodes: 0, fail: false };
function mockSharp(source) {
    const run = async (fn) => {
        stats.live.set(source, (stats.live.get(source) || 0) + 1);
        stats.peak = Math.max(stats.peak, stats.live.size);
        try {
            for (let i = 0; i < 3; i++) await tick();
            return fn();
        } finally {
            const left = stats.live.get(source) - 1;
            if (left) stats.live.set(source, left); else stats.live.delete(source);
        }
    };
    const chain = {
        resize: () => chain, avif: () => chain, webp: () => chain,
        metadata: () => run(() => ({ width: 720 })),
        toBuffer: () => run(() => {
            stats.encodes++;
            if (stats.fail) throw new Error('encode failed');
            return Buffer.from('encoded');
        }),
    };
    return chain;
}
mockSharp.concurrency = () => {};

const realLoad = Module._load, realParallelism = os.availableParallelism, realWarn = console.warn;
test.before(() => {
    Module._load = (request, ...rest) => (request === 'sharp' ? mockSharp : realLoad.call(Module, request, ...rest));
    os.availableParallelism = () => 16;
    console.warn = () => {};
});
test.after(() => {
    Module._load = realLoad;
    os.availableParallelism = realParallelism;
    console.warn = realWarn;
});

// `copies` identical files per picture, side by side, so they are in flight together.
function fixture(pictures, copies) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'thumbs-'));
    fs.mkdirSync(path.join(root, 'thumbnails'));
    const urls = [];
    for (let i = 0; i < pictures; i++) {
        for (let c = 0; c < copies; c++) {
            urls.push(`/thumbnails/${i}-${c}.jpg`);
            fs.writeFileSync(path.join(root, urls.at(-1)), `picture ${i}`);
        }
    }
    return { root, urls, options: { publicDir: root, cacheDir: path.join(root, 'cache') } };
}

test('24 thumbnails (12 pictures, each twice): at most 4 sources at once, each picture encoded once', async () => {
    const { root, urls, options } = fixture(12, 2);
    Object.assign(stats, { peak: 0, encodes: 0, fail: false });
    try {
        const map = await buildThumbnailVariants(urls, options);
        console.log(`  sources at once: ${stats.peak}, encodes: ${stats.encodes}`);
        assert.equal(Object.keys(map).length, 24);
        const hashes = new Set(Object.values(map).map(([hash]) => hash));
        assert.equal(hashes.size, 12);
        assert.deepEqual(map[urls[0]], map[urls[1]]);
        assert.equal(map[urls[0]].length, 4); // hash + 240, 480, 720
        assert.equal(fs.readdirSync(path.join(root, 'thumbnails/v')).length, 12 * 3 * 2);
        assert.ok(stats.peak <= 4, `${stats.peak} sources at once`);
        assert.equal(stats.encodes, 12 * 3 * 2);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('a failed shared encode is not remembered: the next build tries again', async () => {
    const { root, urls, options } = fixture(1, 2);
    try {
        stats.fail = true;
        assert.deepEqual(await buildThumbnailVariants(urls, options), {});
        stats.fail = false;
        assert.equal(Object.keys(await buildThumbnailVariants(urls, options)).length, 2);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});
