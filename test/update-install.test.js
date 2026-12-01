import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { installerCommandLine, launchUpdateHelper, HELPER_SOURCE } from '../electron/update-install.js';

test('the installer command line is silent, keeps the install folder last and unquoted, and rejects odd folders', () => {
  assert.equal(installerCommandLine({ installDir: 'C:\\Program Files\\AZWAH' }), '/S --force-run /D=C:\\Program Files\\AZWAH');
  assert.equal(installerCommandLine({ installDir: 'C:\\x', relaunch: false }), '/S /D=C:\\x');
  for (const bad of ['', 'C:\\a"b', 'C:\\a\nb', undefined]) assert.throws(() => installerCommandLine({ installDir: bad }));
});

test('launchUpdateHelper starts a detached Node-mode helper with the job in its environment and refuses bad metadata', () => {
  const calls = [];
  const pid = launchUpdateHelper({ file: 'F', sha256: 'a'.repeat(64), size: 10, installDir: 'D', parentPid: 77, log: 'L', execPath: 'AZWAH.exe', platform: 'win32',
    spawnImpl: (cmd, args, options) => { calls.push({ cmd, args, options }); return { pid: 4242, unref() {} }; } });
  assert.equal(pid, 4242);
  assert.equal(calls[0].cmd, 'AZWAH.exe');
  assert.deepEqual(calls[0].args.slice(0, 1), ['-e']);
  assert.equal(calls[0].options.detached, true);
  assert.equal(calls[0].options.env.ELECTRON_RUN_AS_NODE, '1');
  const job = JSON.parse(calls[0].options.env.AZWAH_UPDATE_JOB);
  assert.deepEqual({ ...job, waitMs: 0 }, { file: 'F', sha256: 'a'.repeat(64), size: 10, args: '/S --force-run /D=D', parentPid: 77, waitMs: 0, log: 'L', windows: true });
  assert.throws(() => launchUpdateHelper({ file: 'F', sha256: 'zz', size: 10, installDir: 'D' }), /Invalid installer metadata/);
  assert.throws(() => launchUpdateHelper({ file: 'F', sha256: 'a'.repeat(64), size: 0, installDir: 'D' }), /Invalid installer metadata/);
});

// The helper itself, run for real: a fake "installer" (a Node script that records its arguments) stands in for the NSIS installer.
async function runHelper({ tamper = false, parentAlive = false, waitMs = 5000 }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'azwah-helper-'));
  const marker = path.join(dir, 'ran.txt');
  const installer = path.join(dir, 'installer.cmd');
  const body = process.platform === 'win32' ? `@echo off\r\necho %* > "${marker}"\r\n` : `#!/bin/sh\necho "$@" > "${marker}"\n`;
  fs.writeFileSync(installer, body, { mode: 0o755 });
  const bytes = fs.readFileSync(installer);
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  if (tamper) fs.appendFileSync(installer, '\n# changed after verification\n');
  const parent = parentAlive ? spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore' }) : null;
  const log = path.join(dir, 'helper.log');
  const job = { file: installer, sha256, size: bytes.length, args: '/S /D=X', parentPid: parent ? parent.pid : 2 ** 22 + 1234, waitMs, log, windows: false };
  const helper = spawn(process.execPath, ['-e', HELPER_SOURCE], { env: { ...process.env, AZWAH_UPDATE_JOB: JSON.stringify(job) }, stdio: 'ignore' });
  const code = await new Promise(resolve => helper.on('exit', resolve));
  await new Promise(r => setTimeout(r, 400));
  parent?.kill();
  return { code, ran: fs.existsSync(marker) ? fs.readFileSync(marker, 'utf8').trim() : null, log: fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '' };
}

test('helper: with AZWAH gone and the installer unchanged it runs the installer with the silent arguments', { skip: process.platform === 'win32' }, async () => {
  const r = await runHelper({});
  assert.equal(r.code, 0, r.log);
  assert.equal(r.ran, '/S /D=X');
  assert.match(r.log, /Installer verified/);
});

test('helper: a changed installer is never run', { skip: process.platform === 'win32' }, async () => {
  const r = await runHelper({ tamper: true });
  assert.equal(r.code, 5);
  assert.equal(r.ran, null);
  assert.match(r.log, /changed since it was verified/);
});

test('helper: while AZWAH is still running it waits, and gives up without installing when it never exits', { skip: process.platform === 'win32' }, async () => {
  const r = await runHelper({ parentAlive: true, waitMs: 1200 });
  assert.equal(r.code, 3);
  assert.equal(r.ran, null);
  assert.match(r.log, /did not exit in time/);
});
