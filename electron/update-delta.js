// Delta updates: download only the parts of a new installer that differ from the installer of the version already installed.
//
// electron-builder writes a block map next to every NSIS installer (Azwah-Setup-x64.exe.blockmap: gzip JSON with the
// installer cut into content-defined chunks of 8-32 KB, a checksum and a size per chunk). Measured between beta.5 and beta.6:
// 2.5 MB of 748 MB differed. The previous installer is kept in AZWAH's update cache (with its block map) after each download.
// For the next update, chunks whose checksum the cached installer also has are copied from it, and only the others are
// fetched from the release with HTTP Range requests. The assembled file must still match the release's size and SHA-256
// exactly, so a wrong or stale block map can only make a delta fail; it then falls back to the full download.
import { createHash } from 'node:crypto';
import { open } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';

const MAX_BLOCKMAP_BYTES = 8 * 1024 ** 2;
// Missing chunks closer than this are fetched in one request (fewer round trips for a few extra bytes).
const MERGE_GAP = 64 * 1024;
// Above this share of new bytes, or this many requests, a full download is simpler and about as fast.
const MAX_DELTA_SHARE = 0.6;
const MAX_REQUESTS = 3000;

export function parseBlockmap(gz) {
  if (!Buffer.isBuffer(gz) || gz.length === 0 || gz.length > MAX_BLOCKMAP_BYTES) throw new Error('Invalid block map.');
  const json = JSON.parse(gunzipSync(gz, { maxOutputLength: 64 * 1024 ** 2 }).toString('utf8'));
  const file = json?.files?.[0];
  if (json?.version !== '2' || !Array.isArray(json.files) || json.files.length !== 1 || !file ||
      !Array.isArray(file.checksums) || !Array.isArray(file.sizes) || file.checksums.length !== file.sizes.length || file.checksums.length === 0 ||
      file.sizes.some(n => !Number.isSafeInteger(n) || n <= 0) || file.checksums.some(c => typeof c !== 'string' || !c)) {
    throw new Error('Invalid block map.');
  }
  const offset = Number.isSafeInteger(file.offset) ? file.offset : 0;
  if (offset !== 0) throw new Error('Unsupported block map.');
  return { checksums: file.checksums, sizes: file.sizes, total: file.sizes.reduce((a, b) => a + b, 0) };
}

// The plan: an ordered list of pieces covering the new installer, each copied from the old installer or fetched.
export function planDelta(oldMap, newMap, newSize) {
  if (newMap.total !== newSize) throw new Error('Block map does not describe this installer.');
  const known = new Map();
  let at = 0;
  oldMap.checksums.forEach((sum, i) => {
    const key = sum + ':' + oldMap.sizes[i];
    if (!known.has(key)) known.set(key, at);
    at += oldMap.sizes[i];
  });
  const pieces = [];
  let position = 0;
  let fetchBytes = 0;
  newMap.checksums.forEach((sum, i) => {
    const size = newMap.sizes[i];
    const from = known.get(sum + ':' + size);
    const last = pieces.at(-1);
    if (from !== undefined) {
      if (last?.kind === 'copy' && last.from + last.size === from) last.size += size;
      else pieces.push({ kind: 'copy', from, size });
    } else {
      fetchBytes += size;
      if (last?.kind === 'fetch') last.size += size;
      else pieces.push({ kind: 'fetch', start: position, size });
    }
    position += size;
  });
  // Merge fetches separated by small copies into one request: the copied bytes come over the network instead.
  const merged = [];
  for (const piece of pieces) {
    const prev = merged.at(-1);
    const beforePrev = merged.at(-2);
    if (piece.kind === 'fetch' && prev?.kind === 'copy' && prev.size < MERGE_GAP && beforePrev?.kind === 'fetch') {
      merged.pop();
      beforePrev.size += prev.size + piece.size;
      fetchBytes += prev.size;
      continue;
    }
    merged.push({ ...piece });
  }
  const requests = merged.filter(p => p.kind === 'fetch').length;
  return { pieces: merged, fetchBytes, requests, worthwhile: fetchBytes <= newSize * MAX_DELTA_SHARE && requests <= MAX_REQUESTS };
}

// Assembles the new installer into `target` (an open FileHandle opened for writing). `oldFile` is a FileHandle of the cached
// installer. `fetchRange(start, endInclusive)` returns a Buffer with exactly those bytes. Returns the SHA-256 of the result.
export async function assembleDelta(plan, { oldFile, target, fetchRange, progress = () => {}, signal }) {
  const hash = createHash('sha256');
  let written = 0;
  const COPY_CHUNK = 4 * 1024 ** 2;
  for (const piece of plan.pieces) {
    signal?.throwIfAborted();
    if (piece.kind === 'copy') {
      for (let done = 0; done < piece.size; done += COPY_CHUNK) {
        const length = Math.min(COPY_CHUNK, piece.size - done);
        const buffer = Buffer.alloc(length);
        const { bytesRead } = await oldFile.read(buffer, 0, length, piece.from + done);
        if (bytesRead !== length) throw new Error('Cached installer is shorter than its block map.');
        hash.update(buffer);
        await target.write(buffer, 0, length, written);
        written += length;
      }
    } else {
      const buffer = await fetchRange(piece.start, piece.start + piece.size - 1);
      if (!Buffer.isBuffer(buffer) || buffer.length !== piece.size) throw new Error('Range response has the wrong size.');
      hash.update(buffer);
      await target.write(buffer, 0, buffer.length, written);
      written += buffer.length;
    }
    progress(written);
  }
  return { sha256: hash.digest('hex'), size: written };
}

export async function readFileHandle(path) {
  return open(path, 'r');
}
