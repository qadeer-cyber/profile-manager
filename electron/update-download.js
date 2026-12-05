import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { copyFile, mkdir, mkdtemp, open, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { assembleDelta, parseBlockmap, planDelta } from './update-delta.js';

const source = 'https://github.com/qadeer-cyber/profile-manager/releases/download/';
const maxBytes = 1024 ** 3;

const versionPattern = /^[0-9]+\.[0-9]+\.[0-9]+(?:-beta\.[0-9]+)?$/;
const cachedName = (version, ext) => `Azwah-Setup-x64-${version}${ext}`;

// Follows the release download redirect to the asset host (the only allowed redirect target) and returns that URL.
async function resolveAsset(url, fetchAsset, signal) {
  const first = await fetchAsset(url, { redirect: 'manual', signal });
  if (![301, 302, 303, 307, 308].includes(first.status)) return { response: first, url };
  await first.body?.cancel();
  const next = new URL(first.headers.get('location'));
  if (next.origin !== 'https://release-assets.githubusercontent.com' || next.username || next.password) {
    throw new Error('Unexpected installer redirect.');
  }
  return { response: null, url: next };
}

async function fetchBlockmap(asset, fetchAsset, signal) {
  const map = asset.blockmap;
  if (!map) return null;
  const url = new URL(map.download);
  if (!url.href.startsWith(source) || !/^azwah-v[0-9.]+(?:-beta\.[0-9]+)?\/Azwah-Setup-x64\.exe\.blockmap$/.test(url.href.slice(source.length)) ||
      !Number.isSafeInteger(map.size) || map.size <= 0 || map.size > 8 * 1024 ** 2) return null;
  const resolved = await resolveAsset(url, fetchAsset, signal);
  const response = resolved.response ?? await fetchAsset(resolved.url, { redirect: 'error', signal });
  if (response.status !== 200) { await response.body?.cancel(); return null; }
  const bytes = Buffer.from(await response.arrayBuffer());
  return bytes.length === map.size ? bytes : null;
}

// Builds the new installer from the cached one plus the changed ranges. Returns the file path, or null when a delta is not
// possible or not worthwhile (the caller then downloads the full installer). Never returns a file that failed verification.
async function deltaDownload(asset, { cacheDir, currentVersion, fetchAsset, signal, progress, folder, newMapBytes }) {
  if (!cacheDir || !versionPattern.test(currentVersion || '') || !newMapBytes) return null;
  let oldFile;
  const target = join(folder, 'installer.delta');
  try {
    const oldMap = parseBlockmap(await readFile(join(cacheDir, cachedName(currentVersion, '.exe.blockmap'))));
    const plan = planDelta(oldMap, parseBlockmap(newMapBytes), asset.size);
    if (!plan.worthwhile) return null;
    oldFile = await open(join(cacheDir, cachedName(currentVersion, '.exe')), 'r');
    if ((await oldFile.stat()).size !== oldMap.total) return null;
    let resolved = null;
    let uses = 0;
    const fetchRange = async (start, end) => {
      for (let attempt = 0; attempt < 2; attempt += 1) {
        if (!resolved || uses >= 100 || attempt > 0) { resolved = (await resolveAsset(new URL(asset.download), fetchAsset, signal)).url; uses = 0; }
        uses += 1;
        const response = await fetchAsset(resolved, { redirect: 'error', signal, headers: { Range: `bytes=${start}-${end}` } });
        if (response.status === 206) return Buffer.from(await response.arrayBuffer());
        await response.body?.cancel();
      }
      throw new Error('Range request failed.');
    };
    const handle = await open(target, 'wx');
    let result;
    try { result = await assembleDelta(plan, { oldFile, target: handle, fetchRange, progress, signal }); }
    finally { await handle.close(); }
    if (result.size !== asset.size || result.sha256 !== asset.sha256) throw new Error('Delta result failed verification.');
    return target;
  } catch (error) {
    if (signal?.aborted) throw error;
    await rm(target, { force: true }).catch(() => {});
    return null;
  } finally {
    await oldFile?.close().catch(() => {});
  }
}

// Keeps the verified installer (and its block map) as the base for the next delta, and removes older cached versions.
async function cacheInstaller(file, asset, cacheDir, mapBytes) {
  if (!cacheDir || !versionPattern.test(asset.version || '')) return file;
  try {
    await mkdir(cacheDir, { recursive: true });
    const keep = new Set([cachedName(asset.version, '.exe'), cachedName(asset.version, '.exe.blockmap')]);
    for (const name of await readdir(cacheDir)) if (/^Azwah-Setup-x64-/.test(name) && !keep.has(name)) await rm(join(cacheDir, name), { force: true });
    const cached = join(cacheDir, cachedName(asset.version, '.exe'));
    await rm(cached, { force: true });
    try { await rename(file, cached); } catch { await copyFile(file, cached); await rm(file, { force: true }); }
    const mapFile = join(cacheDir, cachedName(asset.version, '.exe.blockmap'));
    if (mapBytes) await writeFile(mapFile, mapBytes); else await rm(mapFile, { force: true });
    return cached;
  } catch {
    return file;
  }
}

export async function downloadUpdate(asset, { fetchAsset = fetch, signal, progress = () => {}, directory = tmpdir(), cacheDir = null, currentVersion = null } = {}) {
  const initial = new URL(asset.download);
  if (!initial.href.startsWith(source) || !/^azwah-v[0-9.]+(?:-beta\.[0-9]+)?\/Azwah-Setup-x64\.exe$/.test(initial.href.slice(source.length)) ||
      !Number.isSafeInteger(asset.size) || asset.size <= 0 || asset.size > maxBytes ||
      !/^[a-f0-9]{64}$/.test(asset.sha256)) throw new Error('Invalid installer metadata.');
  const deadline = AbortSignal.timeout(20 * 60 * 1000);
  const requestSignal = signal ? AbortSignal.any([signal, deadline]) : deadline;
  const folder = await mkdtemp(join(directory, 'azwah-update-'));
  const partial = join(folder, 'installer.partial');
  const file = join(folder, 'Azwah-Setup-x64.exe');
  try {
    const mapBytes = cacheDir ? await fetchBlockmap(asset, fetchAsset, requestSignal).catch(() => null) : null;
    const delta = await deltaDownload(asset, { cacheDir, currentVersion, fetchAsset, signal: requestSignal, progress, folder, newMapBytes: mapBytes });
    if (delta) {
      await rename(delta, file);
      return await cacheInstaller(file, asset, cacheDir, mapBytes);
    }
    const first = await fetchAsset(initial, { redirect: 'manual', signal: requestSignal });
    let response = first;
    if ([301, 302, 303, 307, 308].includes(first.status)) {
      await first.body?.cancel();
      const next = new URL(first.headers.get('location'));
      if (next.origin !== 'https://release-assets.githubusercontent.com' || next.username || next.password) {
        throw new Error('Unexpected installer redirect.');
      }
      response = await fetchAsset(next, { redirect: 'error', signal: requestSignal });
    }
    if (response.status !== 200 || !response.body) {
      await response.body?.cancel();
      throw new Error('Installer unavailable.');
    }
    let received = 0;
    const hash = createHash('sha256');
    const count = new Transform({
      transform(chunk, _encoding, callback) {
        received += chunk.length;
        if (received > asset.size) return callback(new Error('Installer exceeds its expected size.'));
        hash.update(chunk);
        progress(received);
        callback(null, chunk);
      },
    });
    await pipeline(Readable.fromWeb(response.body), count, createWriteStream(partial, { flags: 'wx' }), { signal: requestSignal });
    if (received !== asset.size || hash.digest('hex') !== asset.sha256) throw new Error('Installer integrity check failed.');
    requestSignal.throwIfAborted();
    await rename(partial, file);
    return await cacheInstaller(file, asset, cacheDir, mapBytes);
  } catch (error) {
    await rm(folder, { recursive: true, force: true }).catch(() => {});
    throw error;
  }
}
