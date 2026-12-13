import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { applyMemorySaver } from '../server/browser-runtime/memory-saver.js';
import { validateAdvancedSettings } from '../server/advanced-settings.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ms-'));
const read = dir => JSON.parse(fs.readFileSync(path.join(dir, 'Local State'), 'utf8'));

test('on writes Chromium MemorySaverModeState kEnabled (2) into Local State', () => {
  const dir = tmp();
  assert.equal(applyMemorySaver(dir, 'on'), true);
  assert.equal(read(dir).performance_tuning.high_efficiency_mode.state, 2);
});

test('off writes 0 and keeps every other Local State value', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'Local State'), JSON.stringify({ os_crypt: { encrypted_key: 'k' }, performance_tuning: { high_efficiency_mode: { state: 2, aggressiveness: 1 }, battery_saver_mode: { state: 1 } } }));
  assert.equal(applyMemorySaver(dir, 'off'), true);
  const s = read(dir);
  assert.deepEqual(s.os_crypt, { encrypted_key: 'k' });
  assert.deepEqual(s.performance_tuning, { high_efficiency_mode: { state: 0, aggressiveness: 1 }, battery_saver_mode: { state: 1 } });
});

test('a profile without the setting is left untouched', () => {
  const dir = tmp();
  assert.equal(applyMemorySaver(dir, undefined), false);
  assert.equal(fs.existsSync(path.join(dir, 'Local State')), false);
  fs.writeFileSync(path.join(dir, 'Local State'), '{"a":1}');
  applyMemorySaver(dir, null);
  assert.equal(fs.readFileSync(path.join(dir, 'Local State'), 'utf8'), '{"a":1}');
});

test('an unreadable Local State is never overwritten', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'Local State'), '{broken');
  assert.equal(applyMemorySaver(dir, 'on'), false);
  assert.equal(fs.readFileSync(path.join(dir, 'Local State'), 'utf8'), '{broken');
});

test('advanced settings keep memorySaver only when chosen, and reject other values', () => {
  assert.equal(validateAdvancedSettings({ experimental: { memorySaver: 'on' } }).experimental.memorySaver, 'on');
  assert.equal(validateAdvancedSettings({ experimental: { memorySaver: 'off' } }).experimental.memorySaver, 'off');
  assert.equal('memorySaver' in validateAdvancedSettings({ experimental: {} }).experimental, false);
  assert.throws(() => validateAdvancedSettings({ experimental: { memorySaver: 'yes' } }));
});
