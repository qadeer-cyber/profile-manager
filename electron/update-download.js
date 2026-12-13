import { createHash } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, open, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { assembleDelta, parseBlockmap, planDelta } from './update-delta.js';

const source = 'https://github.com/qadeer-cyber/profile-manager/releases/download/';
const maxBytes = 1024 ** 3;

const versionPattern = /^[0-9]+\.[0-9]+\.[0-9]+(?:-beta\.[0-9]+)?$/;
const cachedName = (version, ext) => `Azwah-Setup-x64-${version}${ext}`;

// Follows the release download redirect to the asset host (the only allowed redirect target) and returns that URL.
async function resolveAsset(url, fetchAsset, signal, headers) {
  const first = await fetchAsset(url, { redirect: 'manual', signal, ...(headers ? { headers } : {}) });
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

// Keeps the verified installer (and its block map) as the base for the next delta, and the installed version's installer for
// going back (electron/update-journal.js). Older cached versions are removed. Each cached installer has a .json note with its
// verified size and SHA-256.
async function cacheInstaller(file, asset, cacheDir, mapBytes, currentVersion) {
  if (!cacheDir || !versionPattern.test(asset.version || '')) return file;
  try {
    await mkdir(cacheDir, { recursive: true });
    const keep = new Set([asset.version, currentVersion].filter(Boolean).flatMap(v => ['.exe', '.exe.blockmap', '.exe.json'].map(ext => cachedName(v, ext))));
    for (const name of await readdir(cacheDir)) if (/^Azwah-Setup-x64-/.test(name) && !keep.has(name)) await rm(join(cacheDir, name), { force: true });
    const cached = join(cacheDir, cachedName(asset.version, '.exe'));
    await rm(cached, { force: true });
    try { await rename(file, cached); } catch { await copyFile(file, cached); await rm(file, { force: true }); }
    const mapFile = join(cacheDir, cachedName(asset.version, '.exe.blockmap'));
    if (mapBytes) await writeFile(mapFile, mapBytes); else await rm(mapFile, { force: true });
    await writeFile(join(cacheDir, cachedName(asset.version, '.exe.json')), JSON.stringify({ version: asset.version, sha256: asset.sha256, size: asset.size }));
    return cached;
  } catch {
    return file;
  }
}

export async function downloadUpdate(asset, { fetchAsset = fetch, signal, progress = () => {}, directory = tmpdir(), cacheDir = null, currentVersion = null,
  retryDelays = RETRY_DELAYS, onRetry = () => {} } = {}) {
  const initial = new URL(asset.download);
  if (!initial.href.startsWith(source) || !/^azwah-v[0-9.]+(?:-beta\.[0-9]+)?\/Azwah-Setup-x64\.exe$/.test(initial.href.slice(source.length)) ||
      !Number.isSafeInteger(asset.size) || asset.size <= 0 || asset.size > maxBytes ||
      !/^[a-f0-9]{64}$/.test(asset.sha256)) throw new Error('Invalid installer metadata.');
  const requestSignal = signal ?? new AbortController().signal;
  // With an update cache, an interrupted full download is kept there and continued with a Range request next time.
  const resumable = cacheDir && versionPattern.test(asset.version || '') ? join(cacheDir, cachedName(asset.version, '.exe.partial')) : null;
  if (resumable) await mkdir(cacheDir, { recursive: true });
  const folder = await mkdtemp(join(directory, 'azwah-update-'));
  const partial = join(folder, 'installer.partial');
  const file = join(folder, 'Azwah-Setup-x64.exe');
  try {
    const mapBytes = cacheDir ? await fetchBlockmap(asset, fetchAsset, requestSignal).catch(() => null) : null;
    const delta = await deltaDownload(asset, { cacheDir, currentVersion, fetchAsset, signal: requestSignal, progress, folder, newMapBytes: mapBytes });
    if (delta) {
      await rename(delta, file);
      return await cacheInstaller(file, asset, cacheDir, mapBytes, currentVersion);
    }
    await fullDownload(asset, { fetchAsset, signal: requestSignal, progress, partial: resumable ?? partial, retryDelays, onRetry });
    if (resumable) await rename(resumable, partial);
    requestSignal.throwIfAborted();
    await rename(partial, file);
    return await cacheInstaller(file, asset, cacheDir, mapBytes, currentVersion);
  } catch (error) {
    await rm(folder, { recursive: true, force: true }).catch(() => {});
    if (resumable && error?.code === 'INTEGRITY') await rm(resumable, { force: true }).catch(() => {});
    throw error;
  }
}

const RETRY_DELAYS = [2000, 5000, 15000, 30000, 60000];
// No bytes for this long counts as a dropped connection (then retried), however long the whole download takes.
const STALL_MS = 60_000;
const integrity = message => Object.assign(new Error(message), { code: 'INTEGRITY' });
const wait = (ms, signal) => new Promise((resolve, reject) => {
  const timer = setTimeout(resolve, ms);
  signal?.addEventListener('abort', () => { clearTimeout(timer); reject(signal.reason); }, { once: true });
});

async function hashExisting(path, limit) {
  const hash = createHash('sha256');
  let size = 0;
  try {
    const handle = await open(path, 'r');
    try {
      const buffer = Buffer.alloc(4 * 1024 ** 2);
      for (;;) {
        const { bytesRead } = await handle.read(buffer, 0, buffer.length, size);
        if (!bytesRead) break;
        size += bytesRead;
        hash.update(buffer.subarray(0, bytesRead));
      }
    } finally { await handle.close(); }
  } catch { return { hash: createHash('sha256'), size: 0 }; }
  if (size > limit) { await rm(path, { force: true }); return { hash: createHash('sha256'), size: 0 }; }
  return { hash, size };
}

// Downloads the installer into `partial`, continuing from bytes already there, retrying dropped connections.
// Throws an INTEGRITY error (and the bytes are discarded) when the result does not match the release's size and SHA-256.
async function fullDownload(asset, { fetchAsset, signal, progress, partial, retryDelays, onRetry }) {
  let { hash, size: received } = await hashExisting(partial, asset.size);
  for (let attempt = 0; ; attempt += 1) {
    signal.throwIfAborted();
    const stall = new AbortController();
    let stallTimer = setTimeout(() => stall.abort(new Error('Download stalled.')), STALL_MS);
    const attemptSignal = AbortSignal.any([signal, stall.signal]);
    try {
      if (received < asset.size) {
        const headers = received > 0 ? { Range: `bytes=${received}-` } : undefined;
        const resolved = await resolveAsset(new URL(asset.download), fetchAsset, attemptSignal, headers);
        const response = resolved.response ?? await fetchAsset(resolved.url, { redirect: 'error', signal: attemptSignal, ...(headers ? { headers } : {}) });
        const continuing = response.status === 206 && new RegExp(`^bytes ${received}-`).test(response.headers.get('content-range') || '');
        if (!(response.status === 200 || continuing) || !response.body) {
          await response.body?.cancel();
          throw Object.assign(new Error('Installer unavailable.'), { status: response.status });
        }
        if (!continuing && received > 0) { hash = createHash('sha256'); received = 0; }
        // Each chunk is on disk before the next is read, so a dropped connection loses nothing already received.
        const handle = await open(partial, continuing ? 'a' : 'w');
        try {
          for await (const chunk of response.body) {
            attemptSignal.throwIfAborted();
            if (received + chunk.length > asset.size) throw integrity('Installer exceeds its expected size.');
            await handle.write(chunk);
            received += chunk.length;
            hash.update(chunk);
            clearTimeout(stallTimer);
            stallTimer = setTimeout(() => stall.abort(new Error('Download stalled.')), STALL_MS);
            progress(received);
          }
        } finally {
          await handle.close();
        }
      }
      if (received !== asset.size || hash.digest('hex') !== asset.sha256) {
        await rm(partial, { force: true });
        throw integrity('Installer integrity check failed.');
      }
      return;
    } catch (error) {
      if (signal.aborted || error?.code === 'INTEGRITY' || error?.message === 'Unexpected installer redirect.' ||
          (error?.status && error.status < 500 && error.status !== 408 && error.status !== 429) || attempt >= retryDelays.length) {
        if (error?.code === 'INTEGRITY') await rm(partial, { force: true }).catch(() => {});
        throw error;
      }
      // The bytes on disk are the truth: re-read how many arrived intact before continuing.
      ({ hash, size: received } = await hashExisting(partial, asset.size));
      onRetry({ attempt: attempt + 1, received });
      await wait(retryDelays[attempt], signal);
    } finally {
      clearTimeout(stallTimer);
    }
  }
}

// The cached installer of `version`, with its verified size and SHA-256 re-checked now. Null when missing or changed.
export async function cachedInstaller(cacheDir, version) {
  if (!cacheDir || !versionPattern.test(version || '')) return null;
  try {
    const note = JSON.parse(await readFile(join(cacheDir, cachedName(version, '.exe.json')), 'utf8'));
    const file = join(cacheDir, cachedName(version, '.exe'));
    const { hash, size } = await hashExisting(file, Number.MAX_SAFE_INTEGER);
    if (note.version !== version || size !== note.size || hash.digest('hex') !== note.sha256) return null;
    return { version, file, sha256: note.sha256, size };
  } catch { return null; }
}

// First-update delta for copies installed by hand (item: the installer that installed this version is not in the cache yet).
// `candidates` are paths where that installer may still be (the path the installer recorded, the previous updater's temp
// folder). One whose size and SHA-256 match the release of `version` is copied into the cache with the release's block map.
export async function adoptInstaller({ cacheDir, version, release, candidates, fetchAsset = fetch, signal }) {
  if (!cacheDir || !versionPattern.test(version || '') || !release || release.version !== version) return null;
  if (await cachedInstaller(cacheDir, version)) return 'cached';
  const target = join(cacheDir, cachedName(version, '.exe'));
  // A cached installer without its .json note (cached by AZWAH 2.0.0-beta.7) only needs the note once it matches the release.
  for (const candidate of [target, ...candidates]) {
    try {
      const { hash, size } = await hashExisting(candidate, release.size);
      if (size !== release.size || hash.digest('hex') !== release.sha256) continue;
      const mapBytes = await fetchBlockmap(release, fetchAsset, signal).catch(() => null);
      if (!mapBytes) return null;
      await mkdir(cacheDir, { recursive: true });
      if (candidate !== target) {
        await copyFile(candidate, target + '.tmp');
        const check = await hashExisting(target + '.tmp', release.size);
        if (check.size !== release.size || check.hash.digest('hex') !== release.sha256) { await rm(target + '.tmp', { force: true }); return null; }
        await rename(target + '.tmp', target);
      }
      await writeFile(join(cacheDir, cachedName(version, '.exe.blockmap')), mapBytes);
      await writeFile(join(cacheDir, cachedName(version, '.exe.json')), JSON.stringify({ version, sha256: release.sha256, size: release.size }));
      return 'adopted';
    } catch { /* try the next candidate */ }
  }
  return null;
}
