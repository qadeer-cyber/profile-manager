import { test } from 'node:test';
import assert from 'node:assert/strict';
import { proxyExitRotated } from '../server/proxy-location.js';

const base = { ip: '1.1.1.1', timezone: 'America/New_York', country: 'US', latitude: 40.7, longitude: -74.0, accuracy: 1000000 };

test('a rotating proxy keeping the same timezone and country is NOT treated as a changed identity', () => {
  // Same city, new IP:
  assert.equal(proxyExitRotated({ ...base, ip: '2.2.2.2' }, base), false);
  // Small lat/long drift within the same timezone and country:
  assert.equal(proxyExitRotated({ ...base, ip: '2.2.2.2', latitude: 40.9, longitude: -73.8 }, base), false);
});

test('a real identity change (timezone or country) does require a relaunch', () => {
  assert.equal(proxyExitRotated({ ...base, timezone: 'America/Los_Angeles' }, base), true);
  assert.equal(proxyExitRotated({ ...base, country: 'CA', timezone: 'America/Toronto' }, base), true);
  assert.equal(proxyExitRotated({ ...base, country: 'GB' }, base), true); // same tz field value absent? here tz same -> country triggers
});

test('strict mode restores exact pinning of ip and coordinates', () => {
  assert.equal(proxyExitRotated({ ...base, ip: '2.2.2.2' }, base, { strict: true }), true);
  assert.equal(proxyExitRotated({ ...base, latitude: 40.9 }, base, { strict: true }), true);
  assert.equal(proxyExitRotated({ ...base }, base, { strict: true }), false);
});

test('a missing country on either side never triggers on country alone', () => {
  assert.equal(proxyExitRotated({ ...base, ip: '3.3.3.3', country: null }, base), false);
  assert.equal(proxyExitRotated({ ...base, ip: '3.3.3.3' }, { ...base, country: null }), false);
});
