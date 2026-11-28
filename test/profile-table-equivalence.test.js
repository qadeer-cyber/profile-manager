// The profile table is now filtered and sorted on light rows and only the returned page is built in full. This test proves
// the page equals what the original path (every profile built in full) returns, for many filter/sort/search combinations.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import Database from 'better-sqlite3';
import { spawnServer, stopServer, missedGracefulShutdowns } from './_ports.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-table-eq-'));
const TOKEN = 'table-eq';
const baseEnv = { ...process.env, PM_DATA_DIR: dir, PM_API_TOKEN: TOKEN };
const call = (srv, method, p, body) => fetch(`${srv.url}/api/v1${p}`, { method, headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) }).then(async r => ({ status: r.status, body: await r.json().catch(() => null) }));
after(async () => { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 }); assert.equal(missedGracefulShutdowns(), 0); });

const QUERIES = [
  {}, { pageSize: 10 }, { page: 2, pageSize: 10 }, { page: 3, pageSize: 25 }, { sort: 'name', dir: 'asc', pageSize: 20 }, { sort: 'name', dir: 'desc', pageSize: 20 },
  { sort: 'folder', dir: 'asc' }, { sort: 'tags', dir: 'asc' }, { sort: 'notes', dir: 'desc' }, { sort: 'proxy', dir: 'asc' }, { sort: 'engine', dir: 'desc' },
  { sort: 'status', dir: 'asc' }, { sort: 'updated_at', dir: 'asc' }, { sort: 'created_at', dir: 'desc' }, { sort: 'last_launched_at', dir: 'desc' }, { sort: 'storage' },
  { q: 'alpha' }, { q: 'ALPHA' }, { q: 'DESKTOP-WORK' }, { q: 'desktop-work' }, { q: 'note 7' }, { q: 'group 3' }, { q: 'tag-4' },
  { q: '02:AB:CD' }, { q: '02abcd' }, { q: 'nomatchatall' },
  { tag: 'tag-2' }, { tag: 'tag-2', q: 'beta' }, { folder: 'Group 1' }, { folder: 'Group 1', sort: 'name', dir: 'asc' }, { folder: '' }, { folder: '__all' },
  { status: 'stopped' }, { status: 'error' }, { status: 'running' }, { status: 'proxy_failed' },
  { favorite: 'true' }, { favorite: 'false' }, { engine: 'firefox' }, { engine: 'chromium', pageSize: 15 },
  { proxy: 'none' }, { proxy: 'assigned' }, { proxy: 'any' }, { proxy: 'PROXY_A' }, { proxy: 'PROXY_B', sort: 'name', dir: 'asc' },
  { status: 'error', favorite: 'true' }, { q: 'beta', status: 'stopped', sort: 'name', dir: 'asc', pageSize: 5 }, { engine: 'firefox', proxy: 'none', tag: 'tag-1' },
];

test('light-row paging returns exactly what the full path returns', { timeout: 300_000 }, async () => {
  // 1. Seed through the API.
  let srv = await spawnServer(baseEnv);
  let proxyA, proxyB;
  try {
    const mk = async name => { const r = await call(srv, 'POST', '/proxies', { name, type: 'http', host: `${name.toLowerCase()}.example.net`, port: 8080 }); assert.equal(r.status, 201, JSON.stringify(r.body)); return r.body.id; };
    proxyA = await mk('Pa'); proxyB = await mk('Pb');
    for (let i = 0; i < 120; i++) {
      const body = {
        name: `${['Alpha', 'Beta', 'Gamma', 'Delta'][i % 4]} ${i}`, notes: i % 3 === 0 ? `note ${i}` : '', folder: i % 7 === 0 ? '' : `Group ${i % 5}`, tags: [`tag-${i % 5}`, ...(i % 11 === 0 ? ['extra'] : [])],
        browserEngine: i % 9 === 0 ? 'firefox' : 'chromium',
        ...(i % 2 === 0 && { proxyId: i % 4 === 0 ? proxyA : proxyB }),
        advancedSettings: { ...(i % 6 === 0 && { deviceName: `DESKTOP-WORK${i}` }), ...(i % 13 === 0 && { macLabel: `02:AB:CD:00:00:${(i % 256).toString(16).padStart(2, '0').toUpperCase()}`, macLabelMode: 'manual' }) },
      };
      const r = await call(srv, 'POST', '/profiles', body);
      assert.equal(r.status, 201, `${i}: ${JSON.stringify(r.body)}`);
    }
  } finally { await stopServer(srv); }
  // 2. Vary what the API cannot set directly: errors, favorites, launch times, a failed proxy test, some deleted profiles.
  const sql = new Database(path.join(dir, 'profiles.db'));
  const ids = sql.prepare('SELECT id FROM profiles ORDER BY created_at').all().map(r => r.id);
  ids.forEach((id, i) => {
    if (i % 8 === 0) sql.prepare('UPDATE profiles SET last_error=? WHERE id=?').run('boom', id);
    if (i % 5 === 0) sql.prepare('UPDATE profiles SET favorite=1 WHERE id=?').run(id);
    if (i % 4 === 0) sql.prepare('UPDATE profiles SET last_launched_at=? WHERE id=?').run(new Date(Date.UTC(2026, 0, 1 + i)).toISOString(), id);
    if (i % 17 === 0) sql.prepare('UPDATE profiles SET deleted_at=? WHERE id=?').run(new Date().toISOString(), id);
  });
  sql.prepare("UPDATE proxies SET last_test_status='failed' WHERE name='Pb'").run();
  sql.prepare("UPDATE proxies SET last_test_status='ok' WHERE name='Pa'").run();
  sql.close();
  // 3. Same data, both paths.
  const collect = async env => {
    const s = await spawnServer(env);
    try {
      const out = [];
      for (const q of QUERIES) {
        const query = { ...q }; if (query.proxy === 'PROXY_A') query.proxy = proxyA; if (query.proxy === 'PROXY_B') query.proxy = proxyB;
        const r = await call(s, 'GET', '/profile-table?' + new URLSearchParams(query));
        out.push({ q, status: r.status, body: r.body });
      }
      return out;
    } finally { await stopServer(s); }
  };
  const fast = await collect(baseEnv);
  const full = await collect({ ...baseEnv, PM_PROFILE_TABLE_FULL: '1' });
  let nonEmpty = 0;
  for (let i = 0; i < QUERIES.length; i++) {
    assert.equal(fast[i].status, 200, JSON.stringify(QUERIES[i]));
    assert.deepEqual(fast[i].body, full[i].body, 'same page for ' + JSON.stringify(QUERIES[i]));
    if (fast[i].body.items.length) nonEmpty++;
  }
  assert.ok(nonEmpty >= 40, `most queries return rows (${nonEmpty})`);
});
