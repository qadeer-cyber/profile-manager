import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseAtomFeed, fetchViaAtom, createUpdateChecker } from '../electron/release-updates.js';

const repo = 'qadeer-cyber/profile-manager';
const dl = (v, f) => `https://github.com/${repo}/releases/download/azwah-v${v}/${f}`;
const atom = versions => `<?xml version="1.0"?>\n<feed xmlns="http://www.w3.org/2005/Atom">` +
  versions.map(v => `<entry><id>tag:github.com,2008:Repository/1/azwah-v${v}</id><updated>2026-12-05T10:00:00Z</updated>` +
    `<link rel="alternate" type="text/html" href="https://github.com/${repo}/releases/tag/azwah-v${v}"/>` +
    `<title>AZWAH ${v}</title><content type="html">&lt;h2&gt;Kya naya hai&lt;/h2&gt;&lt;ul&gt;&lt;li&gt;Chhote updates&lt;/li&gt;&lt;/ul&gt;</content></entry>`).join('') +
  `</feed>`;

// A fake github.com that serves the atom feed, SHA256SUMS.txt and HEAD sizes for the installer and block map.
function fakeGithub(shaByVersion, { noBlockmap = false } = {}) {
  return async (url, options = {}) => {
    const u = String(url);
    if (u.endsWith('/releases.atom')) return new Response(atom(Object.keys(shaByVersion)), { status: 200 });
    const sums = u.match(/azwah-v([0-9.]+(?:-beta\.[0-9]+)?)\/SHA256SUMS\.txt$/);
    if (sums) return new Response(`${shaByVersion[sums[1]]}  Azwah-Setup-x64.exe\n`, { status: 200 });
    if (options.method === 'HEAD' && u.endsWith('.exe.blockmap')) return noBlockmap ? new Response(null, { status: 404 }) : new Response(null, { status: 200, headers: { 'content-length': '5000' } });
    if (options.method === 'HEAD' && u.endsWith('.exe')) return new Response(null, { status: 200, headers: { 'content-length': '747919123' } });
    return new Response('no', { status: 404 });
  };
}

test('parseAtomFeed reads versions, dates and plain-text notes from GitHub’s atom feed', () => {
  const entries = parseAtomFeed(atom(['2.0.0-beta.8', '2.0.0-beta.7']));
  assert.deepEqual(entries.map(e => e.version), ['2.0.0-beta.8', '2.0.0-beta.7']);
  assert.match(entries[0].notes, /Kya naya hai/);
  assert.match(entries[0].notes, /- Chhote updates/);
  assert.equal(entries[0].updated, '2026-12-05T10:00:00Z');
});

test('fetchViaAtom finds the newest newer version and builds a verified-ready asset from github.com', async () => {
  const sha = 'a'.repeat(64);
  const { latest, installed } = await fetchViaAtom(fakeGithub({ '2.0.0-beta.9': sha, '2.0.0-beta.8': 'b'.repeat(64), '2.0.0-beta.7': 'c'.repeat(64) }), { version: '2.0.0-beta.8', channel: 'beta' });
  assert.equal(latest.version, '2.0.0-beta.9');
  assert.equal(latest.sha256, sha);
  assert.equal(latest.size, 747919123);
  assert.equal(latest.download, dl('2.0.0-beta.9', 'Azwah-Setup-x64.exe'));
  assert.deepEqual(latest.blockmap, { download: dl('2.0.0-beta.9', 'Azwah-Setup-x64.exe.blockmap'), size: 5000 });
  assert.equal(installed.version, '2.0.0-beta.8'); // the installed version's own release, for delta adoption
});

test('fetchViaAtom reports no update when nothing is newer, and skips prereleases on the stable channel', async () => {
  const feed = fakeGithub({ '2.0.0-beta.8': 'a'.repeat(64), '2.0.0-beta.7': 'b'.repeat(64) });
  assert.equal((await fetchViaAtom(feed, { version: '2.0.0-beta.8', channel: 'beta' })).latest, null);
  assert.equal((await fetchViaAtom(feed, { version: '2.0.0-beta.8', channel: 'stable' })).latest, null);
});

test('the checker falls back to github.com when api.github.com fails, then prefers github.com', async () => {
  const sha = 'd'.repeat(64);
  const github = fakeGithub({ '2.0.0-beta.9': sha, '2.0.0-beta.8': 'e'.repeat(64) });
  let apiCalls = 0;
  const fetchRelease = async (url, options) => {
    if (String(url).startsWith('https://api.github.com/')) { apiCalls += 1; return new Response('rate limited', { status: 403 }); }
    return github(url, options);
  };
  const checker = createUpdateChecker({ version: '2.0.0-beta.8', channel: 'beta', fetchRelease });
  const first = await checker.check();
  assert.equal(first.status, 'available');
  assert.equal(first.latest.version, '2.0.0-beta.9');
  assert.equal(first.source, 'github.com');
  assert.equal(apiCalls, 1);
  // Next check should try github.com first and not call the API again.
  await checker.check();
  assert.equal(apiCalls, 1);
});

test('the checker still uses api.github.com when it works, unchanged', async () => {
  const api = [{ tag_name: 'azwah-v2.0.0-beta.9', draft: false, prerelease: true, published_at: '2026-12-05T10:00:00Z', body: 'notes',
    assets: [{ name: 'Azwah-Setup-x64.exe', browser_download_url: dl('2.0.0-beta.9', 'Azwah-Setup-x64.exe'), state: 'uploaded', size: 10, digest: 'sha256:' + 'f'.repeat(64) }] }];
  let atomCalls = 0;
  const fetchRelease = async (url) => {
    if (String(url).startsWith('https://api.github.com/')) return new Response(JSON.stringify(api), { status: 200 });
    atomCalls += 1; return new Response('', { status: 500 });
  };
  const state = await createUpdateChecker({ version: '2.0.0-beta.8', channel: 'beta', fetchRelease }).check();
  assert.equal(state.status, 'available');
  assert.equal(state.source, 'api.github.com');
  assert.equal(atomCalls, 0);
});
