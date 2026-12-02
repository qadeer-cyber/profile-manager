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
