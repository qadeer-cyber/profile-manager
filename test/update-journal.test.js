import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { recordInstall, noteStart, markHealthy, takeReport, rollbackInfo, readJournal } from '../electron/update-journal.js';

function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), 'azwah-journal-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'old.exe');
  writeFileSync(file, Buffer.alloc(16));
  return { dir, previous: { version: '2.0.0-beta.7', file, sha256: 'a'.repeat(64), size: 16 } };
}

test('after an update the running profiles are reported once, then never again', t => {
  const { dir, previous } = setup(t);
  recordInstall(dir, { from: '2.0.0-beta.7', to: '2.0.0-beta.8', runningIds: ['p1', 'p2', '../evil', 42], previous, schema: 22 });
  assert.equal(noteStart(dir, { version: '2.0.0-beta.8', schema: 22 }).kind, 'updated');
  assert.deepEqual(takeReport(dir, '2.0.0-beta.8'), { from: '2.0.0-beta.7', to: '2.0.0-beta.8', runningIds: ['p1', 'p2'] });
  assert.equal(takeReport(dir, '2.0.0-beta.8'), null);
  assert.equal(noteStart(dir, { version: '2.0.0-beta.7' }).kind, 'none');
});

test('going back is offered only with the previous installer present and an unchanged database', t => {
  const { dir, previous } = setup(t);
  recordInstall(dir, { from: '2.0.0-beta.7', to: '2.0.0-beta.8', runningIds: [], previous, schema: 22 });
  noteStart(dir, { version: '2.0.0-beta.8', schema: 22 });
  assert.deepEqual(rollbackInfo(dir, '2.0.0-beta.8', 22), { available: true, version: '2.0.0-beta.7' });

  recordInstall(dir, { from: '2.0.0-beta.7', to: '2.0.0-beta.8', runningIds: [], previous, schema: 22 });
  noteStart(dir, { version: '2.0.0-beta.8', schema: 23 });
  assert.equal(rollbackInfo(dir, '2.0.0-beta.8', 23).reason, 'database-changed');

  recordInstall(dir, { from: '2.0.0-beta.7', to: '2.0.0-beta.8', runningIds: [], previous: { ...previous, size: 17 }, schema: 22 });
  noteStart(dir, { version: '2.0.0-beta.8', schema: 22 });
  assert.equal(rollbackInfo(dir, '2.0.0-beta.8', 22).reason, 'installer-missing');
});

test('a version that keeps failing to start is detected; a healthy start clears it', t => {
  const { dir, previous } = setup(t);
  recordInstall(dir, { from: '2.0.0-beta.7', to: '2.0.0-beta.8', runningIds: [], previous, schema: 22 });
  const kinds = [1, 2, 3].map(() => noteStart(dir, { version: '2.0.0-beta.8', schema: 22 }).kind);
  assert.deepEqual(kinds, ['updated', 'updated', 'failing']);
  markHealthy(dir, '2.0.0-beta.8');
  assert.equal(noteStart(dir, { version: '2.0.0-beta.8', schema: 22 }).kind, 'updated');
  assert.equal(readJournal(dir).healthy, true);
});
