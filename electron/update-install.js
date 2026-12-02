// One-click update: hand a verified installer to a small detached helper, then quit AZWAH.
//  - The helper is AZWAH's own executable running as plain Node (ELECTRON_RUN_AS_NODE), so no script file or shell is involved.
//  - It waits until this process is gone (the installer must not overwrite files a running AZWAH holds, and AZWAH must finish
//    its normal shutdown first: browsers closed, database checkpointed), re-checks the installer's size and SHA-256 immediately
//    before running it, then starts it silently over the current installation and exits.
//  - If AZWAH does not exit in time, or the file changed, nothing is installed.
import { spawn } from 'node:child_process';

// NSIS reads "/D=" as the rest of the command line (it must be last and unquoted), so the arguments are passed verbatim.
export function installerCommandLine({ installDir, relaunch = true }) {
  if (typeof installDir !== 'string' || !installDir || /["\r\n]/.test(installDir)) throw new Error('Invalid install folder.');
  return `/S${relaunch ? ' --force-run' : ''} /D=${installDir}`;
}

// Runs inside the helper process. Written as source text so it can be passed with -e; it has no dependencies of its own.
export const HELPER_SOURCE = String.raw`
const { createHash } = require('node:crypto');
const { createReadStream, statSync, appendFileSync } = require('node:fs');
const { spawn } = require('node:child_process');
const job = JSON.parse(process.env.AZWAH_UPDATE_JOB);
const note = text => { try { appendFileSync(job.log, new Date().toISOString() + ' ' + text + '\n'); } catch {} };
const alive = pid => { try { process.kill(pid, 0); return true; } catch (error) { return error.code === 'EPERM'; } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const deadline = Date.now() + job.waitMs;
  while (alive(job.parentPid)) {
    if (Date.now() > deadline) { note('AZWAH did not exit in time; the update was not installed.'); process.exit(3); }
    await sleep(250);
  }
  note('AZWAH exited.');
  let size;
  try { size = statSync(job.file).size; } catch { note('The installer is missing; nothing was installed.'); process.exit(4); }
  const hash = createHash('sha256');
  await new Promise((resolve, reject) => createReadStream(job.file).on('data', c => hash.update(c)).on('end', resolve).on('error', reject)).catch(() => {});
  if (size !== job.size || hash.digest('hex') !== job.sha256) { note('The installer changed since it was verified; nothing was installed.'); process.exit(5); }
  note('Installer verified; starting it.');
  const child = job.windows
    ? spawn(job.file, [job.args], { windowsVerbatimArguments: true, detached: true, stdio: 'ignore', windowsHide: true })
    : spawn(job.file, job.args.split(' ').filter(Boolean), { detached: true, stdio: 'ignore' });
  child.on('error', error => { note('Could not start the installer: ' + error.message); process.exit(6); });
  child.unref();
  setTimeout(() => process.exit(0), 500);
})();
`;

// Starts the helper. `spawnImpl` and `execPath` are injectable for tests. Returns the helper's pid.
export function launchUpdateHelper({ file, sha256, size, installDir, relaunch = true, parentPid = process.pid, log, waitMs = 180_000,
  execPath = process.execPath, platform = process.platform, spawnImpl = spawn }) {
  if (!/^[a-f0-9]{64}$/.test(sha256) || !Number.isSafeInteger(size) || size <= 0) throw new Error('Invalid installer metadata.');
  const args = installerCommandLine({ installDir, relaunch });
  const job = { file, sha256, size, args, parentPid, waitMs, log, windows: platform === 'win32' };
  const helper = spawnImpl(execPath, ['-e', HELPER_SOURCE], {
    detached: true, stdio: 'ignore', windowsHide: true,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', AZWAH_UPDATE_JOB: JSON.stringify(job) },
  });
  helper.unref?.();
  return helper.pid;
}
