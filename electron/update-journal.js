// What happened around an in-app update, kept in <userData>/update-state.json so the next start of AZWAH can:
//  - say "Updated from X to Y" and offer to start again the profiles that were running when the update began;
//  - notice a version that keeps failing to start (crash loop) and offer to go back to the previous version;
//  - offer going back at all only when it is safe: the previous installer is cached and verified, and the new version did not
//    change the database schema (an older AZWAH refuses a newer database, and restoring an older copy would lose data).
// Only profile ids are stored (no names, URLs, proxies or other user data).
import { readFileSync, writeFileSync, renameSync, statSync } from 'node:fs';
import { join } from 'node:path';

const FILE = 'update-state.json';
// Starts without reaching "healthy" (window loaded and backend up for a while) before going back is offered automatically.
export const FAILED_STARTS_FOR_ROLLBACK = 2;

export function readJournal(userData) {
  try {
    const state = JSON.parse(readFileSync(join(userData, FILE), 'utf8'));
    return state && typeof state === 'object' ? state : null;
  } catch { return null; }
}

function writeJournal(userData, state) {
  const file = join(userData, FILE);
  writeFileSync(file + '.tmp', JSON.stringify(state, null, 2));
  renameSync(file + '.tmp', file);
}

const ids = list => (Array.isArray(list) ? list : []).filter(id => typeof id === 'string' && /^[\w-]{1,64}$/.test(id)).slice(0, 500);

// Called just before the installer helper starts. `previous` is the cached installer of the running version, when there is one.
export function recordInstall(userData, { from, to, runningIds, previous = null, schema }) {
  writeJournal(userData, {
    from, to, runningIds: ids(runningIds), at: new Date().toISOString(),
    previous: previous && { version: previous.version, file: previous.file, sha256: previous.sha256, size: previous.size },
    fromSchema: Number.isInteger(schema) ? schema : null, starts: 0, healthy: false, reported: false,
  });
}

// Called once per start of AZWAH, before the backend starts. `schema` is the database's schema version as found on disk now.
// Returns 'failing' when this version has already failed to start several times and going back is safe.
export function noteStart(userData, { version, schema }) {
  const state = readJournal(userData);
  if (!state || state.to !== version) return { kind: 'none' };
  state.starts = (state.starts || 0) + 1;
  writeJournal(userData, state);
  if (!state.healthy && state.starts > FAILED_STARTS_FOR_ROLLBACK && rollbackAvailable(state, schema)) return { kind: 'failing', state };
  return { kind: 'updated', state };
}

export function markHealthy(userData, version) {
  const state = readJournal(userData);
  if (!state || state.to !== version || state.healthy) return;
  state.healthy = true;
  writeJournal(userData, state);
}

// The banner "Updated from X to Y" is shown once; the restart list goes with it.
export function takeReport(userData, version) {
  const state = readJournal(userData);
  if (!state || state.to !== version || state.reported) return null;
  state.reported = true;
  writeJournal(userData, state);
  return { from: state.from, to: state.to, runningIds: ids(state.runningIds) };
}

// Safe only while the database is still at the schema the previous version wrote (an older AZWAH refuses a newer one).
export function rollbackAvailable(state, schema) {
  const p = state?.previous;
  if (!p || !Number.isInteger(schema) || state.fromSchema !== schema) return false;
  try { return statSync(p.file).size === p.size && /^[a-f0-9]{64}$/.test(p.sha256); } catch { return false; }
}

// What the Settings page shows about going back.
export function rollbackInfo(userData, version, schema) {
  const state = readJournal(userData);
  if (!state || state.to !== version || !state.previous) return { available: false, reason: 'none' };
  if (state.fromSchema !== schema) return { available: false, reason: 'database-changed', version: state.previous.version };
  if (!rollbackAvailable(state, schema)) return { available: false, reason: 'installer-missing', version: state.previous.version };
  return { available: true, version: state.previous.version };
}
