import { test } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { migrations, migrate, SAVED_MAC_LABEL_SQL } from '../server/migrations.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-mac-index-'));
const open = () => new Database(path.join(dir, 'p.db'));

test('migration 22 adds only an index: no column, existing rows untouched, odd settings tolerated', () => {
  const db = open();
  // Bring a database to schema 21 with profiles of every shape, then migrate.
  migrate(db, migrations.filter(m => m.version <= 21));
  const now = new Date().toISOString();
  const insert = db.prepare('INSERT INTO profiles (id,name,tags,folder,notes,created_at,updated_at,advanced_settings) VALUES (?,?,?,?,?,?,?,?)');
  insert.run('a', 'saved', '[]', '', '', now, now, JSON.stringify({ macLabel: '02:AA:BB:CC:DD:01' }));
  insert.run('b', 'not json', '[]', '', '', now, now, '{broken');
  insert.run('c', 'empty label', '[]', '', '', now, now, JSON.stringify({ macLabel: '' }));
  insert.run('d', 'no label', '[]', '', '', now, now, JSON.stringify({ runtime: 'azwah-native' }));
  insert.run('e', 'empty settings', '[]', '', '', now, now, '');
  const before = db.prepare('SELECT * FROM profiles ORDER BY id').all();
  const columnsBefore = db.prepare('PRAGMA table_info(profiles)').all().map(c => c.name);
  // Apply up to migration 22 only, so this stays a focused test of migration 22 as later migrations are added.
  const upTo22 = migrations.filter(m => m.version <= 22);
  const result = migrate(db, upTo22);
  assert.deepEqual(result.applied, [22]);
  assert.deepEqual(db.prepare('SELECT * FROM profiles ORDER BY id').all(), before, 'profile rows are byte-for-byte unchanged');
  assert.deepEqual(db.prepare('PRAGMA table_info(profiles)').all().map(c => c.name), columnsBefore, 'no column was added');
  assert.ok(db.prepare("SELECT 1 FROM sqlite_master WHERE type='index' AND name='idx_profiles_saved_mac_label'").get());
  assert.deepEqual(migrate(db, upTo22).applied, [], 'running it again does nothing');

  // The lookups the app uses: correct results ...
  const saved = db.prepare(`SELECT id FROM profiles WHERE (${SAVED_MAC_LABEL_SQL}) = ?`);
  assert.deepEqual(saved.all('02:AA:BB:CC:DD:01').map(r => r.id), ['a']);
  assert.deepEqual(saved.all('02:AA:BB:CC:DD:99'), []);
  const unsavedSql = `SELECT id FROM profiles WHERE (${SAVED_MAC_LABEL_SQL}) IS NULL UNION ALL SELECT id FROM profiles WHERE (${SAVED_MAC_LABEL_SQL}) = ''`;
  assert.deepEqual(db.prepare(unsavedSql).all().map(r => r.id).sort(), ['b', 'c', 'd', 'e'], 'every profile without a usable saved label');
  // ... and they use the index rather than reading every row.
  const plan = sql => db.prepare('EXPLAIN QUERY PLAN ' + sql).all().map(r => r.detail).join(' | ');
  assert.match(plan(`SELECT id FROM profiles WHERE (${SAVED_MAC_LABEL_SQL}) = 'x'`), /USING (COVERING )?INDEX idx_profiles_saved_mac_label/);
  assert.match(plan(`SELECT id FROM profiles WHERE (${SAVED_MAC_LABEL_SQL}) IS NULL`), /USING (COVERING )?INDEX idx_profiles_saved_mac_label/);
  db.close();
});

test('a database written by a newer schema is still refused', () => {
  const db = open();
  db.prepare('INSERT INTO schema_version VALUES (?,?,?)').run(999, 'future', new Date().toISOString());
  assert.throws(() => migrate(db, migrations), /newer version of AZWAH/);
  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});
