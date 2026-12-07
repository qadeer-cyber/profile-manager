import { test } from 'node:test';
import assert from 'node:assert/strict';
import { proxySpeed, proxyTestState } from '../web/src/lib/fleet.js';

test('proxy speed bands', () => {
  assert.equal(proxySpeed(null), null);
  assert.equal(proxySpeed(120), 'fast');
  assert.equal(proxySpeed(400), 'medium');
  assert.equal(proxySpeed(1200), 'medium');
  assert.equal(proxySpeed(1201), 'slow');
});

test('proxyTestState carries the last test latency, and none for a failed or untested proxy', () => {
  const now = Date.parse('2026-12-04T12:00:00Z');
  const ok = proxyTestState({ proxy: { lastTest: { status: 'ok', latencyMs: 1500.4, testedAt: '2026-12-04T11:50:00Z' } } }, now);
  assert.equal(ok.latencyMs, 1500); assert.equal(ok.speed, 'slow'); assert.equal(ok.ageMinutes, 10);
  assert.equal(proxyTestState({ proxy: { lastTest: { status: 'ok' } } }, now).latencyMs, null);
  assert.equal(proxyTestState({ proxy: { lastTest: {} } }, now).state, 'untested');
  assert.equal(proxyTestState({}, now).state, 'none');
});
