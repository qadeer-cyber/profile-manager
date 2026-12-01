import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reapProfileProcesses } from '../server/profile-reaper.js';

const dir = 'C:\\Data\\profiles\\abc-123';
const rows = [
  { pid: 10, commandLine: `"C:\\x\\chrome.exe" --user-data-dir="${dir}" --flag` },
  { pid: 11, commandLine: `"C:\\x\\chrome.exe" --type=renderer --user-data-dir="${dir}"` },
  { pid: 20, commandLine: '"C:\\x\\chrome.exe" --user-data-dir="C:\\Data\\profiles\\abc-1234"' }, // a different profile that shares the prefix
  { pid: 30, commandLine: 'notepad.exe' },
  { pid: process.pid, commandLine: `node --user-data-dir="${dir}"` },
];

test('only processes of this profile are killed, browser process first, never this app', async () => {
  const killed = [];
  const result = await reapProfileProcesses(dir, { platform: 'win32', snapshot: async () => ({ rows }), kill: async (pid, opts) => { killed.push([pid, opts.expect]); return true; } });
  assert.deepEqual(killed.map(k => k[0]), [10, 11]);
  assert.ok(killed.every(k => k[1] === dir), 'each kill is verified against the profile folder');
  assert.deepEqual(result, { found: 2, killed: 2 });
});

test('a failing kill does not stop the sweep or throw', async () => {
  const result = await reapProfileProcesses(dir, { platform: 'win32', snapshot: async () => ({ rows }), kill: async pid => { if (pid === 10) throw new Error('denied'); return pid === 11; } });
  assert.deepEqual(result, { found: 2, killed: 1 });
});

test('nothing running: nothing killed', async () => {
  const result = await reapProfileProcesses(dir, { platform: 'win32', snapshot: async () => ({ rows: [rows[3]] }), kill: async () => assert.fail('no kill expected') });
  assert.deepEqual(result, { found: 0, killed: 0 });
});
