// The plain profile list (GET /profiles) builds every profile; it now reads all extension assignments in one query. The
// response must be identical to building each profile with its own query, including profiles with extensions.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import Database from 'better-sqlite3';
import { spawnServer, stopServer, missedGracefulShutdowns } from './_ports.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-list-eq-'));
const TOKEN = 'list-eq';
const env = { ...process.env, PM_DATA_DIR: dir, PM_API_TOKEN: TOKEN };
const call = (srv, method, p, body) => fetch(`${srv.url}/api/v1${p}`, { method, headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) }).then(async r => ({ status: r.status, body: await r.json().catch(() => null) }));
after(() => { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 }); assert.equal(missedGracefulShutdowns(), 0); });

test('GET /profiles with batched extensions equals the per-profile result', { timeout: 200_000 }, async () => {
  let srv = await spawnServer(env);
  try {
    for (let i = 0; i < 40; i++) assert.equal((await call(srv, 'POST', '/profiles', { name: `P${i}`, tags: [`t${i % 3}`] })).status, 201);
  } finally { await stopServer(srv); }
  // Extensions and assignments: inserted directly (an unpacked extension is not needed to compare the list output).
  const sql = new Database(path.join(dir, 'profiles.db'));
  const cols = sql.prepare('PRAGMA table_info(extensions)').all();
  const ids = sql.prepare('SELECT id FROM profiles ORDER BY created_at').all().map(r => r.id);
  const now = new Date().toISOString();
  const extValues = (n) => Object.fromEntries(cols.map(c => [c.name, c.name === 'id' ? `00000000-0000-4000-8000-00000000000${n}` : c.name === 'name' ? `Ext ${'ZAM'[n]}` : c.name === 'storage_dir' ? `extensions/00000000-0000-4000-8000-00000000000${n}` : c.name === 'browser_engine' ? 'chromium' : /created_at|updated_at/.test(c.name) ? now : c.notnull && c.dflt_value == null ? (c.type.includes('INT') ? 1 : 'x') : c.dflt_value == null ? null : undefined]));
  for (let n = 0; n < 3; n++) {
    const v = Object.fromEntries(Object.entries(extValues(n)).filter(([, x]) => x !== undefined));
    sql.prepare(`INSERT INTO extensions (${Object.keys(v).join(',')}) VALUES (${Object.keys(v).map(() => '?').join(',')})`).run(...Object.values(v));
  }
  ids.forEach((id, i) => {
    if (i % 4 === 0) return;
    for (let n = 0; n < 3; n++) if ((i + n) % 3 !== 0 || i % 5 === 0) sql.prepare('INSERT INTO profile_extensions (profile_id,extension_id,enabled,created_at,updated_at) VALUES (?,?,?,?,?)').run(id, `00000000-0000-4000-8000-00000000000${n}`, (i + n) % 2, now, now);
  });
  sql.close();
  const fetchList = async extra => { const s = await spawnServer({ ...env, ...extra }); try { return (await call(s, 'GET', '/profiles')).body; } finally { await stopServer(s); } };
  const batched = await fetchList({});
  const single = await fetchList({ PM_PROFILE_LIST_PER_ROW: '1' });
  assert.equal(batched.length, 40);
  assert.ok(batched.some(p => p.extensions.length >= 2), 'some profiles have several extensions');
  assert.ok(batched.some(p => p.extensions.length === 0), 'some profiles have none');
  assert.deepEqual(batched, single);
});
