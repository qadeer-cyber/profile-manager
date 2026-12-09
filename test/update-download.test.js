import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { downloadUpdate } from '../electron/update-download.js';

const bytes = Buffer.from('controlled installer fixture');
const asset = {
  download: 'https://github.com/qadeer-cyber/profile-manager/releases/download/azwah-v0.5.0-beta.2/Azwah-Setup-x64.exe',
  size: bytes.length,
  sha256: createHash('sha256').update(bytes).digest('hex'),
};
test('only complete verified bytes are exposed as an installer', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'azwah-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  for (const bad of [Buffer.alloc(bytes.length), bytes.subarray(1), Buffer.concat([bytes, bytes])]) {
    await assert.rejects(downloadUpdate(asset, { directory, fetchAsset: async () => new Response(bad) }));
    assert.deepEqual(await readdir(directory), []);
  }
  const seen = [];
  const path = await downloadUpdate(asset, { directory, fetchAsset: async () => new Response(bytes), progress: n => seen.push(n) });
  assert.equal(seen.at(-1), bytes.length);
  assert.deepEqual(await readFile(path), bytes);
});
test('rejects untrusted redirects and cleans up cancelled downloads', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'azwah-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await assert.rejects(downloadUpdate(asset, { directory, fetchAsset: async () => Response.redirect('https://example.test/installer') }), /redirect/);
  const controller = new AbortController();
  await assert.rejects(downloadUpdate(asset, { directory, signal: controller.signal, fetchAsset: async () => {
    controller.abort();
    return new Response(bytes);
  } }));
  assert.deepEqual(await readdir(directory), []);
});

const resumeAsset = { ...asset, version: '0.5.0-beta.2' };
test('a dropped connection is retried and continues with a Range request from the bytes already on disk', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'azwah-test-'));
  const cacheDir = join(directory, 'cache');
  t.after(() => rm(directory, { recursive: true, force: true }));
  const ranges = [];
  let calls = 0;
  const fetchAsset = async (_url, options) => {
    if (String(_url).endsWith('.blockmap')) return new Response(null, { status: 404 });
    calls += 1;
    const range = options.headers?.Range;
    ranges.push(range ?? null);
    if (calls === 1) {
      // Sends the first 10 bytes, then the connection drops.
      let sent = false;
      const body = new ReadableStream({ pull(c) { if (sent) return c.error(new Error('ECONNRESET')); sent = true; c.enqueue(bytes.subarray(0, 10)); } });
      return new Response(body, { status: 200 });
    }
    const start = Number(/bytes=(\d+)-/.exec(range)[1]);
    return new Response(bytes.subarray(start), { status: 206, headers: { 'content-range': `bytes ${start}-${bytes.length - 1}/${bytes.length}` } });
  };
  const retries = [];
  const path = await downloadUpdate(resumeAsset, { directory, cacheDir, fetchAsset, retryDelays: [1, 1], onRetry: r => retries.push(r) });
  assert.deepEqual(await readFile(path), bytes);
  assert.deepEqual(ranges, [null, 'bytes=10-']);
  assert.deepEqual(retries, [{ attempt: 1, received: 10 }]);
});

test('an interrupted download is continued by the next download call, and a 200 reply restarts it cleanly', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'azwah-test-'));
  const cacheDir = join(directory, 'cache');
  t.after(() => rm(directory, { recursive: true, force: true }));
  const drop = async () => { let sent = false; return new Response(new ReadableStream({ pull(c) { if (sent) return c.error(new Error('offline')); sent = true; c.enqueue(bytes.subarray(0, 7)); } })); };
  await assert.rejects(downloadUpdate(resumeAsset, { directory, cacheDir, fetchAsset: drop, retryDelays: [] }));
  assert.deepEqual(await readdir(cacheDir), ['Azwah-Setup-x64-0.5.0-beta.2.exe.partial']);
  // Server ignores Range: full body from the start must replace the partial bytes, not be appended.
  const path = await downloadUpdate(resumeAsset, { directory, cacheDir, fetchAsset: async () => new Response(bytes), retryDelays: [] });
  assert.deepEqual(await readFile(path), bytes);
  assert.deepEqual((await readdir(cacheDir)).sort(), ['Azwah-Setup-x64-0.5.0-beta.2.exe', 'Azwah-Setup-x64-0.5.0-beta.2.exe.json']);
});

test('a corrupted resumed download is discarded, never installed', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'azwah-test-'));
  const cacheDir = join(directory, 'cache');
  t.after(() => rm(directory, { recursive: true, force: true }));
  const bad = Buffer.alloc(bytes.length, 1);
  await assert.rejects(downloadUpdate(resumeAsset, { directory, cacheDir, fetchAsset: async () => new Response(bad), retryDelays: [1] }), /integrity/);
  assert.deepEqual(await readdir(cacheDir), []);
});

test('client errors such as 404 are not retried', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'azwah-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  let calls = 0;
  await assert.rejects(downloadUpdate(asset, { directory, retryDelays: [1, 1, 1], fetchAsset: async () => { calls += 1; return new Response('no', { status: 404 }); } }));
  assert.equal(calls, 1);
});

test('a hand-installed copy adopts its own installer once it matches the release, so the first update can be a delta', async t => {
  const { adoptInstaller, cachedInstaller } = await import('../electron/update-download.js');
  const directory = await mkdtemp(join(tmpdir(), 'azwah-test-'));
  const cacheDir = join(directory, 'cache');
  t.after(() => rm(directory, { recursive: true, force: true }));
  const { writeFile } = await import('node:fs/promises');
  const good = join(directory, 'Azwah-Setup-x64.exe');
  const wrong = join(directory, 'other.exe');
  await writeFile(good, bytes);
  await writeFile(wrong, Buffer.alloc(bytes.length));
  const map = Buffer.from('gz-map');
  const release = { ...resumeAsset, blockmap: { download: asset.download + '.blockmap', size: map.length } };
  const fetchAsset = async () => new Response(map);
  assert.equal(await adoptInstaller({ cacheDir, version: '0.5.0-beta.2', release, candidates: [join(directory, 'missing.exe'), wrong, good], fetchAsset }), 'adopted');
  assert.equal((await cachedInstaller(cacheDir, '0.5.0-beta.2')).size, bytes.length);
  assert.equal(await adoptInstaller({ cacheDir, version: '0.5.0-beta.2', release, candidates: [good], fetchAsset }), 'cached');
  assert.equal(await adoptInstaller({ cacheDir: join(directory, 'c2'), version: '0.5.0-beta.2', release, candidates: [wrong], fetchAsset }), null);
});

test('an installer the NSIS install step seeded directly into the cache is adopted (no candidates needed)', async t => {
  const { adoptInstaller, cachedInstaller } = await import('../electron/update-download.js');
  const { mkdir, writeFile } = await import('node:fs/promises');
  const directory = await mkdtemp(join(tmpdir(), 'azwah-test-'));
  const cacheDir = join(directory, 'cache');
  t.after(() => rm(directory, { recursive: true, force: true }));
  await mkdir(cacheDir, { recursive: true });
  // What the installer leaves: the .exe at the cache path, but no block map and no .json note yet.
  await writeFile(join(cacheDir, 'Azwah-Setup-x64-0.5.0-beta.2.exe'), bytes);
  const map = Buffer.from('gz-map');
  const release = { ...resumeAsset, blockmap: { download: asset.download + '.blockmap', size: map.length } };
  assert.equal(await adoptInstaller({ cacheDir, version: '0.5.0-beta.2', release, candidates: [], fetchAsset: async () => new Response(map) }), 'adopted');
  const cached = await cachedInstaller(cacheDir, '0.5.0-beta.2');
  assert.equal(cached.sha256, asset.sha256);
  assert.deepEqual((await readdir(cacheDir)).sort(), ['Azwah-Setup-x64-0.5.0-beta.2.exe', 'Azwah-Setup-x64-0.5.0-beta.2.exe.blockmap', 'Azwah-Setup-x64-0.5.0-beta.2.exe.json']);
});
