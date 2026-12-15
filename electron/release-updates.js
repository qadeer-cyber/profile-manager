const repository = 'qadeer-cyber/profile-manager';
const installer = 'Azwah-Setup-x64.exe';
const pattern = /^(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})(?:-beta\.(0|[1-9]\d{0,8}))?$/;
function versionParts(version) {
  const match = typeof version === 'string' && pattern.exec(version);
  return match ? [...match.slice(1, 4).map(Number), match[4] === undefined ? Infinity : Number(match[4])] : null;
}
function compare(a, b) {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] > b[i] ? 1 : -1;
  return 0;
}
// The installer (and optional block map) of one release, or null when its assets are missing or not fully uploaded.
function parseRelease(release, version) {
  const tag = `azwah-v${version}`;
  const url = `https://github.com/${repository}/releases/tag/${tag}`;
  const download = `https://github.com/${repository}/releases/download/${tag}/${installer}`;
  const assets = Array.isArray(release.assets) ? release.assets : [];
  const asset = assets.find(item => item?.name === installer && item.browser_download_url === download);
  if (!asset || asset.state !== 'uploaded' || !Number.isSafeInteger(asset.size) || asset.size <= 0 || !/^sha256:[a-f0-9]{64}$/.test(asset.digest ?? '')) return null;
  // The block map (optional) lets an installed copy download only the changed parts (electron/update-delta.js).
  const mapDownload = download + '.blockmap';
  const map = assets.find(item => item?.name === installer + '.blockmap' && item.browser_download_url === mapDownload);
  const blockmap = map && map.state === 'uploaded' && Number.isSafeInteger(map.size) && map.size > 0 ? { download: mapDownload, size: map.size } : null;
  return { version, url, download, size: asset.size, sha256: asset.digest.slice(7), blockmap,
    publishedAt: release.published_at, notes: typeof release.body === 'string' ? release.body.slice(0, 8000) : '' };
}

// The release of the version that is installed now (used to verify a copy of its own installer for delta updates).
export function installedRelease(releases, current) {
  if (!versionParts(current) || !Array.isArray(releases)) return null;
  const release = releases.find(r => r?.tag_name === `azwah-v${current}` && r.draft === false);
  return release ? parseRelease(release, current) : null;
}

export function selectUpdate(releases, current, channel) {
  const installed = versionParts(current);
  if (!installed || !['stable', 'beta'].includes(channel) || !Array.isArray(releases)) throw new Error('Invalid AZWAH update metadata.');
  let latest = null;
  for (const release of releases) {
    const tag = release?.tag_name;
    if (typeof tag !== 'string' || !tag.startsWith('azwah-v') || release.draft !== false) continue;
    const version = tag.slice(7);
    const parts = versionParts(version);
    if (!parts || release.prerelease !== (parts[3] !== Infinity) || (channel === 'stable' && release.prerelease) || compare(parts, installed) <= 0) continue;
    if (latest && compare(parts, versionParts(latest.version)) <= 0) continue;
    const parsed = parseRelease(release, version);
    if (parsed) latest = parsed;
  }
  return latest;
}
// --- github.com fallback (no api.github.com) -------------------------------------------------------------------
// Some networks block or rate-limit api.github.com while github.com (the download host) keeps working. The check then
// falls back to github.com's own releases feed and release assets, so updates keep working without the API.
function htmlToText(html) {
  return String(html)
    // GitHub's atom <content> is HTML escaped as entities; reveal the tags first (but decode &amp; last so
    // an ampersand in the text is never re-interpreted as the start of an entity).
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'")
    .replace(/<\/(p|div|h[1-6]|ul|ol)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '- ')
    .replace(/<\/li>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, 8000);
}

export function parseAtomFeed(xml) {
  const out = [];
  const chunks = String(xml).split(/<entry[\s>]/).slice(1);
  for (const chunk of chunks) {
    const end = chunk.indexOf('</entry>');
    const body = end >= 0 ? chunk.slice(0, end) : chunk;
    const tagMatch = /\/releases\/tag\/(azwah-v\d[\d.]*(?:-beta\.\d+)?)/.exec(body);
    if (!tagMatch) continue;
    const version = tagMatch[1].slice(7);
    const parts = versionParts(version);
    if (!parts || out.some(e => e.version === version)) continue;
    const updated = (/<updated>([^<]+)<\/updated>/.exec(body) || [])[1] || null;
    const content = /<content[^>]*>([\s\S]*?)<\/content>/.exec(body);
    out.push({ version, parts, updated, notes: content ? htmlToText(content[1]) : '' });
  }
  return out;
}

// Size of a release asset via a HEAD request (follows GitHub's redirect to the asset host). Size is not security
// critical: the downloaded installer is still verified against its SHA-256 before it is ever run.
async function assetSize(fetchRelease, url, signal) {
  const resp = await fetchRelease(url, { method: 'HEAD', redirect: 'follow', signal });
  await resp.body?.cancel?.();
  if (!resp.ok) return null;
  const len = Number(resp.headers.get('content-length'));
  return Number.isSafeInteger(len) && len > 0 ? len : null;
}

// The installer's SHA-256 from the release's own SHA256SUMS.txt (line "<sha>  Azwah-Setup-x64.exe").
async function fetchSha(fetchRelease, tag, signal) {
  const resp = await fetchRelease(`https://github.com/${repository}/releases/download/${tag}/SHA256SUMS.txt`, { redirect: 'follow', signal });
  if (!resp.ok) { await resp.body?.cancel?.(); return null; }
  const text = await resp.text();
  if (text.length > 100000) return null;
  const line = text.split(/\r?\n/).map(l => l.trim()).find(l => l.endsWith(' ' + installer));
  const m = line && /^([a-f0-9]{64})\s/.exec(line);
  return m ? m[1] : null;
}

async function buildFromGithub(fetchRelease, entry, signal) {
  const tag = `azwah-v${entry.version}`;
  const download = `https://github.com/${repository}/releases/download/${tag}/${installer}`;
  const sha256 = await fetchSha(fetchRelease, tag, signal);
  if (!sha256) return null;
  const size = await assetSize(fetchRelease, download, signal);
  if (!size) return null;
  const mapDownload = download + '.blockmap';
  const mapSize = await assetSize(fetchRelease, mapDownload, signal).catch(() => null);
  const blockmap = mapSize ? { download: mapDownload, size: mapSize } : null;
  return { version: entry.version, url: `https://github.com/${repository}/releases/tag/${tag}`, download, size, sha256, blockmap, publishedAt: entry.updated, notes: entry.notes };
}

// Check for updates through github.com only. Returns { latest, installed } like the API path.
export async function fetchViaAtom(fetchRelease, { version, channel, signal = AbortSignal.timeout(20000) }) {
  const installed = versionParts(version);
  if (!installed || !['stable', 'beta'].includes(channel)) throw new Error('Invalid AZWAH update metadata.');
  const resp = await fetchRelease(`https://github.com/${repository}/releases.atom`, { redirect: 'follow', signal, headers: { Accept: 'application/atom+xml' } });
  if (!resp.ok) { await resp.body?.cancel?.(); throw new Error('Release feed unavailable.'); }
  const entries = parseAtomFeed(await resp.text());
  let best = null;
  for (const e of entries) {
    if (channel === 'stable' && e.parts[3] !== Infinity) continue;
    if (compare(e.parts, installed) <= 0) continue;
    if (!best || compare(e.parts, best.parts) > 0) best = e;
  }
  const latest = best ? await buildFromGithub(fetchRelease, best, signal) : null;
  const self = entries.find(e => e.version === version);
  const installedRel = self ? await buildFromGithub(fetchRelease, self, signal).catch(() => null) : null;
  return { latest, installed: installedRel };
}

export function createUpdateChecker({ version, channel, fetchRelease = fetch }) {
  let state = { version, channel, status: 'idle', latest: null, checkedAt: null };
  let pending;
  // Once github.com answered after api.github.com failed, try github.com first next time (no slow failing API call).
  let preferAtom = false;
  async function viaApi() {
    const response = await fetchRelease(`https://api.github.com/repos/${repository}/releases?per_page=100`, {
      redirect: 'error', signal: AbortSignal.timeout(12000), headers: { Accept: 'application/vnd.github+json' },
    });
    if (!response.ok) throw new Error('Release feed unavailable.');
    const releases = await response.json();
    return { latest: selectUpdate(releases, version, channel), installed: installedRelease(releases, version) };
  }
  const viaAtom = () => fetchViaAtom(fetchRelease, { version, channel });
  return {
    status: () => state,
    check() {
      if (pending) return pending;
      state = { ...state, status: 'checking' };
      pending = (async () => {
        const order = preferAtom ? [['github.com', viaAtom], ['api.github.com', viaApi]] : [['api.github.com', viaApi], ['github.com', viaAtom]];
        let result = null, via = null;
        for (const [name, fn] of order) {
          try { result = await fn(); via = name; preferAtom = name === 'github.com'; break; }
          catch { /* try the next source */ }
        }
        if (result) state = { ...state, status: result.latest ? 'available' : 'current', latest: result.latest, installed: result.installed, source: via, checkedAt: new Date().toISOString() };
        else state = { ...state, status: 'unavailable' };
        return state;
      })().finally(() => { pending = undefined; });
      return pending;
    },
  };
}
