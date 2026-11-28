// Before a profile's data is deleted for good, make sure no browser process still holds its folder. engine.stop() only
// knows the processes this app started; a browser left over from an earlier session, a crash, or a detached helper keeps
// files locked on Windows and makes the delete fail with "Profile data remains locked".
import { refreshProcessSnapshot } from './process-snapshot.js';
import { profileDirInCommandLine, chromeProcessRole } from './process-catalog.js';
import { killTree } from './proc.js';

export async function reapProfileProcesses(userDataDir, { snapshot = refreshProcessSnapshot, kill = killTree, platform = process.platform, ownPid = process.pid } = {}) {
  const { rows = [] } = await snapshot({ force: true });
  const matching = rows.filter(row => row.pid !== ownPid && profileDirInCommandLine(row.commandLine, userDataDir, platform));
  // Browser (parent) processes first: killing the tree takes the helpers too; the rest are swept afterwards.
  const order = [...matching].sort((a, b) => Number(chromeProcessRole(b.commandLine) === 'browser') - Number(chromeProcessRole(a.commandLine) === 'browser'));
  const killed = [];
  for (const row of order) {
    try { if (await kill(row.pid, { expect: userDataDir, graceMs: 1500, waitMs: 4000 })) killed.push(row.pid); } catch { /* best effort */ }
  }
  return { found: matching.length, killed: killed.length };
}
