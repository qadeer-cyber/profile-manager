import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dueProxies, startProxyHealthSampler } from '../server/proxy-health.js';

const minute = 60_000;
const now = Date.parse('2026-11-29T12:00:00Z');
const at = minutesAgo => new Date(now - minutesAgo * minute).toISOString();

test('off means nothing is due; otherwise untested and stale proxies are due, oldest first', () => {
  const rows = [{ id: 'fresh', last_tested_at: at(5) }, { id: 'stale', last_tested_at: at(45) }, { id: 'never', last_tested_at: null }, { id: 'older', last_tested_at: at(300) }];
  assert.deepEqual(dueProxies(rows, now, 0), []);
  assert.deepEqual(dueProxies(rows, now, 30).map(r => r.id), ['never', 'older', 'stale']);
  assert.deepEqual(dueProxies(rows, now, 15).map(r => r.id), ['never', 'older', 'stale']);
  assert.deepEqual(dueProxies(rows, now, 180).map(r => r.id), ['never', 'older']);
});

test('a pass tests at most perTick proxies, survives a failing test, and never overlaps itself', async () => {
  const tested = [];
  const errors = [];
  let release;
  const gate = new Promise(r => { release = r; });
  const stop = startProxyHealthSampler({
    getIntervalMinutes: () => 30,
    listCandidates: () => ['a', 'b', 'c', 'd', 'e'].map(id => ({ id, last_tested_at: null })),
    test: async id => { tested.push(id); if (id === 'b') throw new Error('boom'); if (id === 'c') await gate; },
    now: () => now, perTick: 3, tickMs: 3_600_000, setTimer: () => ({}), clearTimer: () => {}, onError: (id, e) => errors.push([id, e.message]),
  });
  const first = stop.pass();
  assert.deepEqual(await stop.pass(), { tested: 0, skipped: 'busy' }, 'a second pass while one runs does nothing');
  release();
  assert.deepEqual(await first, { tested: 2 }, 'b failed, a and c counted');
  assert.deepEqual(tested, ['a', 'b', 'c']);
  assert.deepEqual(errors, [['b', 'boom']]);
});

test('interval 0 tests nothing even when proxies were never tested', async () => {
  const stop = startProxyHealthSampler({ getIntervalMinutes: () => 0, listCandidates: () => [{ id: 'x', last_tested_at: null }], test: async () => assert.fail('no test expected'), setTimer: () => ({}), clearTimer: () => {} });
  assert.deepEqual(await stop.pass(), { tested: 0 });
});
