import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { downloadUpdate } from '../electron/update-download.js';
import { parseBlockmap, planDelta } from '../electron/update-delta.js';

const { buildBlockMap } = createRequire(import.meta.url)('app-builder-lib/out/targets/blockmap/blockmap');
const base = v => `https://github.com/qadeer-cyber/profile-manager/releases/download/azwah-v${v}/`;

async function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'azwah-delta-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const old = randomBytes(3 * 1024 * 1024);
  // The new installer: the old bytes with a changed region in the middle and some bytes inserted near the start.
  const changed = Buffer.from(old); randomBytes(40 * 1024).copy(changed, 1_500_000);
  const fresh = Buffer.concat([changed.subarray(0, 200_000), randomBytes(5000), changed.subarray(200_000)]);
  fs.writeFileSync(path.join(dir, 'old.exe'), old); fs.writeFileSync(path.join(dir, 'new.exe'), fresh);
  await buildBlockMap(path.join(dir, 'old.exe'), 'gzip', path.join(dir, 'old.blockmap'));
  await buildBlockMap(path.join(dir, 'new.exe'), 'gzip', path.join(dir, 'new.blockmap'));
  const cache = path.join(dir, 'cache'); fs.mkdirSync(cache);
  fs.copyFileSync(path.join(dir, 'old.exe'), path.join(cache, 'Azwah-Setup-x64-1.0.0-beta.1.exe'));
  fs.copyFileSync(path.join(dir, 'old.blockmap'), path.join(cache, 'Azwah-Setup-x64-1.0.0-beta.1.exe.blockmap'));
  const map = fs.readFileSync(path.join(dir, 'new.blockmap'));
  const asset = { version: '1.0.0-beta.2', download: base('1.0.0-beta.2') + 'Azwah-Setup-x64.exe', size: fresh.length,
    sha256: createHash('sha256').update(fresh).digest('hex'), blockmap: { download: base('1.0.0-beta.2') + 'Azwah-Setup-x64.exe.blockmap', size: map.length } };
  const stats = { full: 0, ranged: 0, rangeBytes: 0 };
  const server = (body = fresh) => async (url, opts = {}) => {
    const u = String(url);
    if (u.startsWith('https://github.com/')) return new Response(null, { status: 302, headers: { location: 'https://release-assets.githubusercontent.com/a/' + u.split('/').pop() } });
    const content = u.endsWith('.blockmap') ? map : body;
    const range = opts.headers?.Range;
    if (range) { const [a, b] = range.slice(6).split('-').map(Number); stats.ranged++; stats.rangeBytes += b - a + 1; return new Response(content.subarray(a, b + 1), { status: 206 }); }
    if (!u.endsWith('.blockmap')) stats.full++;
    return new Response(content, { status: 200 });
  };
  return { dir, cache, old, fresh, map, asset, stats, server };
}

test('delta: only changed ranges are downloaded and the result equals the release installer byte for byte', async t => {
  const f = await fixture(t);
  const file = await downloadUpdate(f.asset, { fetchAsset: f.server(), directory: f.dir, cacheDir: f.cache, currentVersion: '1.0.0-beta.1' });
  assert.equal(f.stats.full, 0, 'no full download');
  assert.ok(f.stats.rangeBytes < f.fresh.length / 5, `downloaded ${f.stats.rangeBytes} of ${f.fresh.length}`);
  assert.deepEqual(fs.readFileSync(file), f.fresh);
  // The new installer and its block map replace the old ones as the base for the next update.
  // The new installer becomes the delta base; the installed version's installer stays for going back.
  assert.deepEqual(fs.readdirSync(f.cache).sort(), ['Azwah-Setup-x64-1.0.0-beta.1.exe', 'Azwah-Setup-x64-1.0.0-beta.1.exe.blockmap', 'Azwah-Setup-x64-1.0.0-beta.2.exe', 'Azwah-Setup-x64-1.0.0-beta.2.exe.blockmap', 'Azwah-Setup-x64-1.0.0-beta.2.exe.json']);
});

test('delta: a corrupted cached installer never produces an installer; it falls back to the full download', async t => {
  const f = await fixture(t);
  const cached = path.join(f.cache, 'Azwah-Setup-x64-1.0.0-beta.1.exe');
  const bad = fs.readFileSync(cached); bad[2_500_000] ^= 0xff; fs.writeFileSync(cached, bad);
  const file = await downloadUpdate(f.asset, { fetchAsset: f.server(), directory: f.dir, cacheDir: f.cache, currentVersion: '1.0.0-beta.1' });
  assert.equal(f.stats.full, 1, 'full download after the delta failed verification');
  assert.deepEqual(fs.readFileSync(file), f.fresh);
});

test('delta: without a cache (fresh install) the full installer is downloaded and then cached', async t => {
  const f = await fixture(t);
  fs.rmSync(f.cache, { recursive: true });
  const file = await downloadUpdate(f.asset, { fetchAsset: f.server(), directory: f.dir, cacheDir: f.cache, currentVersion: '1.0.0-beta.1' });
  assert.equal(f.stats.full, 1);
  assert.deepEqual(fs.readFileSync(file), f.fresh);
  assert.ok(fs.existsSync(path.join(f.cache, 'Azwah-Setup-x64-1.0.0-beta.2.exe.blockmap')));
});

test('delta: a server serving wrong bytes is still caught by the final SHA-256', async t => {
  const f = await fixture(t);
  const tampered = Buffer.from(f.fresh); tampered[1_510_000] ^= 1;
  await assert.rejects(downloadUpdate(f.asset, { fetchAsset: f.server(tampered), directory: f.dir, cacheDir: f.cache, currentVersion: '1.0.0-beta.1' }), /integrity/);
  assert.equal(fs.readdirSync(f.cache).some(n => n.includes('beta.2')), false, 'nothing cached');
});

test('planDelta refuses a block map that does not describe the installer, and parseBlockmap rejects junk', () => {
  const m = { checksums: ['a', 'b'], sizes: [10, 20], total: 30 };
  assert.throws(() => planDelta(m, m, 31));
  assert.equal(planDelta(m, m, 30).fetchBytes, 0);
  assert.throws(() => parseBlockmap(Buffer.from('not gzip')));
});
