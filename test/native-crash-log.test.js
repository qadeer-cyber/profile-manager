import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { nativeCrashLines, NATIVE_LOG_ARGS } from '../server/browser-runtime/native-crash-log.js';

test('only crash lines are reported, without URLs, paths or long numbers', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'crashlog-'));
  fs.writeFileSync(path.join(dir, 'chrome_debug.log'), [
    '[1:2:1202/101010.123:INFO:CONSOLE(1)] "secret page text", source: https://admin.shopify.com/store/x (1)',
    '[1:2:1202/101010.124:ERROR:gpu_init.cc(1)] Passthrough is not supported',
    '[1:2:1202/101010.125:FATAL:font_cache.cc(321)] Check failed: family. https://shop.example/a C:\\Users\\Qadeer\\x.dll 12345678',
  ].join('\r\n'));
  const lines = nativeCrashLines(dir);
  assert.equal(lines.length, 1);
  assert.match(lines[0], /FATAL:font_cache\.cc\(321\)\] Check failed: family\./);
  assert.doesNotMatch(lines[0], /shopify|example|Qadeer|12345678/);
  assert.deepEqual(nativeCrashLines(path.join(dir, 'missing')), []);
  assert.ok(NATIVE_LOG_ARGS.includes('--log-level=2'), 'ERROR and FATAL only, never INFO console messages');
});

test('crashLogFollower reports only crash lines written after it started, once', async () => {
  const { crashLogFollower } = await import('../server/browser-runtime/native-crash-log.js');
  const fsm = await import('node:fs'); const osm = await import('node:os'); const pm = await import('node:path');
  const dir = fsm.mkdtempSync(pm.join(osm.tmpdir(), 'cf-'));
  const log = pm.join(dir, 'chrome_debug.log');
  fsm.writeFileSync(log, '[1:2:ERROR] old\n[3:4:FATAL:layout_grid.cc(137)] Check failed: old one\n');
  const f = crashLogFollower(dir);
  assert.deepEqual(f.poll(), []);
  fsm.appendFileSync(log, '[5:6:ERROR] noise https://shop.example/admin\n[7:8:FATAL:layout_grid.cc(137)] Check failed: HasCachedPlacementData() at https://admin.shopify.com/x\n');
  const lines = f.poll();
  assert.equal(lines.length, 1);
  assert.match(lines[0], /Check failed: HasCachedPlacementData\(\)/);
  assert.doesNotMatch(lines[0], /shopify\.com/);
  assert.deepEqual(f.poll(), []);
  fsm.writeFileSync(log, '[9:9:FATAL] Check failed: new log\n');
  assert.equal(f.poll().length, 1);
});
