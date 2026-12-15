import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { nativeDirFor } from '../server/browser-runtime/azwah-native.js';

const fresh = () => fs.mkdtempSync(path.join(os.tmpdir(), 'nativedir-'));

test('each profile gets its own browser folder name (separate taskbar buttons)', () => {
  const a = nativeDirFor(fresh(), 'profile-a');
  const b = nativeDirFor(fresh(), 'profile-b');
  assert.match(path.basename(a), /^azwah-native-[0-9a-f]{8}$/);
  assert.notEqual(path.basename(a), path.basename(b));
  assert.equal(nativeDirFor(path.dirname(a), 'profile-a'), a, 'stable');
});

test('an existing folder is renamed in place with its files, never copied or emptied', () => {
  const dir = fresh();
  fs.mkdirSync(path.join(dir, 'azwah-native', 'Default'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'azwah-native', 'Default', 'Cookies'), 'cookie-bytes');
  const moved = nativeDirFor(dir, 'profile-a');
  assert.equal(fs.readFileSync(path.join(moved, 'Default', 'Cookies'), 'utf8'), 'cookie-bytes');
  assert.ok(!fs.existsSync(path.join(dir, 'azwah-native')));
  // A folder copied from another profile (clone) is renamed to this profile's name too.
  const clone = fresh();
  fs.cpSync(moved, path.join(clone, path.basename(moved)), { recursive: true });
  const cloned = nativeDirFor(clone, 'profile-b');
  assert.notEqual(path.basename(cloned), path.basename(moved));
  assert.equal(fs.readFileSync(path.join(cloned, 'Default', 'Cookies'), 'utf8'), 'cookie-bytes');
});
