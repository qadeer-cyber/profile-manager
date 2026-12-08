// Opt-in automatic relaunch of a profile whose browser crashed (exited unexpectedly), with a crash-loop guard.
// Pure decision logic + a small in-memory history of recent crash times per profile. No process control here:
// server/browsers.js calls plan() from its crash branch and does the actual relaunch.
//
// The guard stops a profile that keeps crashing from looping forever: at most `maxAttempts` relaunches inside a
// rolling `windowMs`. A healthy start or a user Stop clears the profile's history so the budget resets.

const DEFAULT_MAX_ATTEMPTS = 3;
const DEFAULT_WINDOW_MS = 5 * 60 * 1000;

// profileId -> array of crash timestamps (ms) still inside the window.
const history = new Map();

export function clearCrashHistory(id) {
  history.delete(id);
}

export function crashHistorySize(id) {
  return history.get(id)?.length ?? 0;
}

// Record one crash for `id` at `now` and decide whether to auto-restart.
// Returns { restart, attempt, maxAttempts, windowMs, reason }.
//  - attempt is 1-based: the Nth consecutive crash inside the window.
//  - restart is true while attempt <= maxAttempts; the (maxAttempts+1)th crash gives up (crash loop).
export function recordCrashAndPlan(id, now = Date.now(), {
  maxAttempts = DEFAULT_MAX_ATTEMPTS,
  windowMs = DEFAULT_WINDOW_MS,
} = {}) {
  const max = Number.isInteger(maxAttempts) && maxAttempts > 0 ? maxAttempts : DEFAULT_MAX_ATTEMPTS;
  const win = Number.isFinite(windowMs) && windowMs > 0 ? windowMs : DEFAULT_WINDOW_MS;
  const recent = (history.get(id) || []).filter(t => now - t < win);
  recent.push(now);
  history.set(id, recent);
  const attempt = recent.length;
  if (attempt > max) {
    return { restart: false, attempt, maxAttempts: max, windowMs: win, reason: 'crash-loop' };
  }
  return { restart: true, attempt, maxAttempts: max, windowMs: win, reason: 'restart' };
}

// Whether a closed profile is eligible for an auto-restart at all, before the crash-loop budget is consulted.
// Only a genuine crash of a profile the app did not stop and that nothing newer has taken over.
export function eligibleForAutoRestart({ enabled, stopping, superseded, outcome }) {
  return !!enabled && !stopping && !superseded && outcome === 'error';
}
