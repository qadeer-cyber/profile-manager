// Re-tests the proxies that profiles actually use, on a schedule the owner chooses (off by default: every test is a request
// through the proxy, which costs traffic on metered residential plans). A failed test marks the proxy, which the profile table
// shows as "proxy failed" and which Strict profiles refuse to launch on, so a dead proxy is found before the next launch.
export const HEALTH_INTERVALS = Object.freeze([0, 15, 30, 60, 180]);

export function dueProxies(candidates, now, intervalMinutes) {
  if (!intervalMinutes) return [];
  const cutoff = now - intervalMinutes * 60_000;
  return candidates
    .filter(row => !row.last_tested_at || Date.parse(row.last_tested_at) <= cutoff)
    .sort((a, b) => (Date.parse(a.last_tested_at) || 0) - (Date.parse(b.last_tested_at) || 0));
}

// `perTick` bounds how many proxies one pass tests, so a large library is spread over passes instead of hitting every endpoint at once.
export function startProxyHealthSampler({ getIntervalMinutes, listCandidates, test, tickMs = 60_000, perTick = 3, now = Date.now, setTimer = setInterval, clearTimer = clearInterval, onError = () => {} }) {
  let running = false;
  const pass = async () => {
    if (running) return { tested: 0, skipped: 'busy' };
    running = true;
    let tested = 0;
    try {
      for (const row of dueProxies(listCandidates(), now(), getIntervalMinutes()).slice(0, perTick)) {
        try { await test(row.id); tested++; } catch (error) { onError(row.id, error); }
      }
    } finally { running = false; }
    return { tested };
  };
  const timer = setTimer(() => { pass().catch(() => {}); }, tickMs);
  timer.unref?.();
  const stop = () => clearTimer(timer);
  stop.pass = pass;
  return stop;
}
