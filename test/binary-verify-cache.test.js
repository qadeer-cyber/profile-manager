import { test } from 'node:test';
import assert from 'node:assert/strict';
import { binaryVerifyFresh, binaryVerifyRecord } from '../server/browser-runtime/binary-verify-cache.js';

const EXP = 'a'.repeat(64);
const stat = { size: 200_000_000, mtimeMs: 1_700_000_000_000 };

test('a record matching size, mtime and expected hash is fresh (skip re-hash)', () => {
  const rec = binaryVerifyRecord(stat, EXP);
  assert.equal(binaryVerifyFresh(rec, stat, EXP), true);
});

test('any change to size, mtime, or expected hash misses the cache (re-hash)', () => {
  const rec = binaryVerifyRecord(stat, EXP);
  assert.equal(binaryVerifyFresh(rec, { ...stat, size: stat.size + 1 }, EXP), false, 'size changed');
  assert.equal(binaryVerifyFresh(rec, { ...stat, mtimeMs: stat.mtimeMs + 1 }, EXP), false, 'mtime changed (e.g. an update)');
  assert.equal(binaryVerifyFresh(rec, stat, 'b'.repeat(64)), false, 'expected hash changed (new build)');
});

test('missing record or stat is never fresh', () => {
  assert.equal(binaryVerifyFresh(null, stat, EXP), false);
  assert.equal(binaryVerifyFresh(undefined, stat, EXP), false);
  assert.equal(binaryVerifyFresh(binaryVerifyRecord(stat, EXP), null, EXP), false);
});

test('record only carries size, mtime and expected (no secrets, no path)', () => {
  assert.deepEqual(binaryVerifyRecord(stat, EXP), { size: stat.size, mtimeMs: stat.mtimeMs, expected: EXP });
});
