import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recordCrashAndPlan, clearCrashHistory, crashHistorySize, eligibleForAutoRestart } from '../server/crash-restart.js';

test('eligibleForAutoRestart only fires for a genuine, un-superseded crash with the setting on', () => {
  assert.equal(eligibleForAutoRestart({ enabled: true, stopping: false, superseded: false, outcome: 'error' }), true);
  assert.equal(eligibleForAutoRestart({ enabled: false, stopping: false, superseded: false, outcome: 'error' }), false, 'off by default');
  assert.equal(eligibleForAutoRestart({ enabled: true, stopping: true, superseded: false, outcome: 'error' }), false, 'a requested Stop is not a crash');
  assert.equal(eligibleForAutoRestart({ enabled: true, stopping: false, superseded: true, outcome: 'error' }), false, 'a newer launch owns it');
  assert.equal(eligibleForAutoRestart({ enabled: true, stopping: false, superseded: false, outcome: 'stopped' }), false, 'a clean close is not a crash');
  assert.equal(eligibleForAutoRestart({ enabled: true, stopping: false, superseded: false, outcome: 'unknown' }), false, 'unknown is not a crash');
});

test('restarts up to the budget, then declares a crash loop', () => {
  const id = 'p-loop';
  clearCrashHistory(id);
  const opts = { maxAttempts: 3, windowMs: 60000 };
  const r1 = recordCrashAndPlan(id, 1000, opts);
  const r2 = recordCrashAndPlan(id, 2000, opts);
  const r3 = recordCrashAndPlan(id, 3000, opts);
  const r4 = recordCrashAndPlan(id, 4000, opts);
  assert.deepEqual([r1.restart, r2.restart, r3.restart], [true, true, true]);
  assert.deepEqual([r1.attempt, r2.attempt, r3.attempt], [1, 2, 3]);
  assert.equal(r4.restart, false);
  assert.equal(r4.attempt, 4);
  assert.equal(r4.reason, 'crash-loop');
  clearCrashHistory(id);
});

test('crashes older than the window drop out, so the budget rolls', () => {
  const id = 'p-roll';
  clearCrashHistory(id);
  const opts = { maxAttempts: 2, windowMs: 10000 };
  assert.equal(recordCrashAndPlan(id, 0, opts).restart, true); // attempt 1
  assert.equal(recordCrashAndPlan(id, 5000, opts).restart, true); // attempt 2
  assert.equal(recordCrashAndPlan(id, 9000, opts).restart, false); // attempt 3 -> loop
  // 20s later, the first three are all outside the 10s window: a fresh crash is attempt 1 again.
  const later = recordCrashAndPlan(id, 29000, opts);
  assert.equal(later.restart, true);
  assert.equal(later.attempt, 1);
  clearCrashHistory(id);
});

test('a healthy start / user stop clears the history and resets the budget', () => {
  const id = 'p-clear';
  clearCrashHistory(id);
  const opts = { maxAttempts: 1, windowMs: 60000 };
  assert.equal(recordCrashAndPlan(id, 1000, opts).restart, true);
  assert.equal(recordCrashAndPlan(id, 2000, opts).restart, false, 'budget 1 used up');
  clearCrashHistory(id);
  assert.equal(crashHistorySize(id), 0);
  assert.equal(recordCrashAndPlan(id, 3000, opts).restart, true, 'budget restored after clear');
  clearCrashHistory(id);
});

test('bad guard values fall back to safe defaults (3 attempts)', () => {
  const id = 'p-default';
  clearCrashHistory(id);
  const bad = { maxAttempts: 0, windowMs: -1 };
  const results = [1, 2, 3, 4].map(n => recordCrashAndPlan(id, n * 1000, bad).restart);
  assert.deepEqual(results, [true, true, true, false], 'defaults to 3 attempts');
  clearCrashHistory(id);
});
