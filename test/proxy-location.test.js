import assert from 'node:assert/strict';
import test from 'node:test';
import { classifyProxyProbeError, isTransientProxyProbeError, publicIp, probeProxyExit, resolveProxyLocation, resolveProxyLocationWithRetry, validateProxyLocation, manualPin, MANUAL_SOURCE } from '../server/proxy-location.js';

const ip = '8.8.8.8';
const fixture = {
  traits: { ip_address: ip },
  location: { latitude: 37.4, longitude: -122.1, accuracy_radius: 65, time_zone: 'America/Los_Angeles' },
  country: { iso_code: 'US' },
};
const proxy = { id: 'first', type: 'socks5', host: '127.0.0.1', port: 1234, username: 'synthetic', password: 'secret' };

test('rejects private, local, special and invalid proxy IPs', () => {
  for (const candidate of ['10.1.1.1', '127.0.0.1', '100.64.0.1', '203.0.113.2', '::1', '::ffff:8.8.8.8', 'fe80::1', '2001:db8::1', '999.1.1.1', null]) {
    assert.equal(publicIp(candidate), null, String(candidate));
  }
  assert.equal(publicIp(ip), ip);
  assert.equal(publicIp('2606:4700:0000::1111'), '2606:4700::1111');
});

test('requires matching IP, IANA timezone and provider accuracy', () => {
  assert.equal(validateProxyLocation(fixture, ip).accuracy, 65000);
  assert.throws(() => validateProxyLocation(fixture, '1.1.1.1'), /did not confirm/);
  for (const patch of [{ accuracy_radius: undefined }, { time_zone: 'invalid/zone' }, { latitude: 100 }]) {
    assert.throws(() => validateProxyLocation({ ...fixture, location: { ...fixture.location, ...patch } }, ip), /GeoIP/);
  }
});

test('reprobes each launch, caches only matching live exit and rejects exit rotation', async () => {
  const { AZWAH_MAXMIND_ACCOUNT_ID: oldAccount, AZWAH_MAXMIND_LICENSE_KEY: oldKey } = process.env;
  process.env.AZWAH_MAXMIND_ACCOUNT_ID = 'fixture-account';
  process.env.AZWAH_MAXMIND_LICENSE_KEY = 'fixture-key';
  let cached, count = 0;
  const calls = [];
  const request = async (url, agent, headers) => {
    assert.equal(agent.shouldLookup, false, 'SOCKS performs remote target DNS');
    calls.push([new URL(url).hostname, Boolean(headers)]);
    if (url.includes('maxmind')) return fixture;
    return { ip: ++count >= 4 ? '1.1.1.1' : ip };
  };
  const config = { request, read: () => cached, save: value => { cached = value; }, now: () => 1000 };
  try {
    const first = await resolveProxyLocation(proxy, config);
    assert.equal(first.ip, ip);
    assert.equal(first.approximate, true);
    assert.equal(await resolveProxyLocation(proxy, config), first);
    assert.deepEqual(calls, [['api64.ipify.org', false], ['geoip.maxmind.com', true], ['api64.ipify.org', false], ['api64.ipify.org', false]]);
    await assert.rejects(resolveProxyLocation(proxy, config), /did not confirm/);
    count = 0;
    let observations = 0;
    await assert.rejects(resolveProxyLocation({ ...proxy, id: 'second' }, {
      ...config,
      request: async url => url.includes('maxmind') ? fixture : { ip: ++observations === 1 ? ip : '1.1.1.1' },
    }), /changed during/);
    assert.equal(cached, first);
  } finally {
    if (oldAccount == null) delete process.env.AZWAH_MAXMIND_ACCOUNT_ID; else process.env.AZWAH_MAXMIND_ACCOUNT_ID = oldAccount;
    if (oldKey == null) delete process.env.AZWAH_MAXMIND_LICENSE_KEY; else process.env.AZWAH_MAXMIND_LICENSE_KEY = oldKey;
  }
});

test('revalidates GeoIP after editing the assigned proxy even when its exit IP is unchanged', async () => {
  let cached;
  let lookups = 0;
  const options = {
    credentials: () => ({ account: 'fixture-account', license: 'fixture-key' }),
    read: () => cached,
    save: value => { cached = value; },
    now: () => 1000,
    request: async url => {
      if (!url.includes('maxmind')) return { ip };
      lookups++;
      return fixture;
    },
  };
  const assignment = { ...proxy, revision: 'revision-one' };
  const first = await resolveProxyLocation(assignment, options);
  assert.equal(first.proxyRevision, 'revision-one');
  assert.equal(await resolveProxyLocation(assignment, options), first);
  const updated = await resolveProxyLocation({ ...assignment, revision: 'revision-two' }, options);
  assert.equal(updated.proxyRevision, 'revision-two');
  assert.equal(updated.ip, first.ip);
  assert.equal(lookups, 2);
});

test('keeps simultaneous proxy GeoIP identities distinct and preserves IANA DST rules', async () => {
  const cases = [
    { ip: '8.8.8.8', timezone: 'America/Los_Angeles', offsets: ['GMT-08:00', 'GMT-07:00'] },
    { ip: '1.1.1.1', timezone: 'Europe/Berlin', offsets: ['GMT+01:00', 'GMT+02:00'] },
    { ip: '9.9.9.9', timezone: 'Asia/Karachi', offsets: ['GMT+05:00', 'GMT+05:00'] },
  ];
  const results = await Promise.all(cases.map((row, index) => resolveProxyLocation({ ...proxy, id: 'proxy-' + index }, {
    credentials: () => ({ account: 'fixture', license: 'fixture' }),
    request: async url => url.includes('maxmind') ? {
      traits: { ip_address: row.ip },
      location: { latitude: index, longitude: index, accuracy_radius: 25, time_zone: row.timezone },
    } : { ip: row.ip },
  })));
  for (const [index, result] of results.entries()) {
    const row = cases[index];
    assert.equal(result.ip, row.ip);
    assert.equal(result.timezone, row.timezone);
    assert.equal(result.latitude, index);
    assert.equal(result.accuracy, 25000);
    const format = new Intl.DateTimeFormat('en-US', { timeZone: result.timezone, timeZoneName: 'longOffset' });
    const offsets = ['2026-01-15T12:00:00Z', '2026-07-15T12:00:00Z']
      .map(date => format.formatToParts(new Date(date)).find(part => part.type === 'timeZoneName').value);
    assert.deepEqual(offsets, row.offsets);
  }
});

test('inventory probe verifies an exit without a GeoIP lookup and GeoLite uses its own trusted origin', async () => {
  const calls = [];
  const request = async (url, agent, headers) => {
    assert.equal(agent.shouldLookup, false);
    calls.push([new URL(url).hostname, Boolean(headers?.Authorization)]);
    return new URL(url).hostname === 'geolite.info' ? fixture : { ip };
  };
  assert.equal((await probeProxyExit(proxy, { request })).ip, ip);
  const result = await resolveProxyLocation(proxy, {
    request, service: 'geolite', credentials: () => ({ account: 'fixture', license: 'fixture' }),
    read: () => ({ ip, proxyId: proxy.id, expiresAt: Infinity, source: 'MaxMind GeoIP City' }),
  });
  assert.equal(result.source, 'MaxMind GeoLite City');
  assert.deepEqual(calls, [['api64.ipify.org', false], ['api64.ipify.org', false], ['geolite.info', true], ['api64.ipify.org', false]]);
});

test('proxy transport diagnostics are distinct, bounded-retry eligible only for transient failures and sanitized', () => {
  for (const [raw, type, code, retry] of [
    [{ code: 'ENOTFOUND' }, 'http', 'PROXY_DNS_FAILED', false],
    [{ code: 'ABORT_ERR' }, 'http', 'PROXY_PROBE_TIMEOUT', true],
    [{ code: 'ECONNREFUSED' }, 'http', 'PROXY_UPSTREAM_UNAVAILABLE', true],
    [{ message: 'Socks5 Authentication failed: secret-marker' }, 'socks5', 'PROXY_AUTH_REQUIRED', false],
  ]) {
    const error = classifyProxyProbeError(raw, type);
    assert.equal(error.code, code);
    assert.equal(isTransientProxyProbeError(error), retry);
    assert.ok(!error.message.includes('secret-marker'));
  }
});

test('launch retries one transient exit-probe failure and never retries a permanent one', async () => {
  const offlineLookup = async seen => ({ ...validateProxyLocation(fixture, seen) });
  const reset = () => Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' });
  const sleeps = [];
  const sleep = async ms => { sleeps.push(ms); };
  // One reset on the first exit service (seen on Windows CI): the next exit service answers at once, no retry needed.
  let probes = 0;
  const asked = [];
  const flaky = { offlineLookup, credentials: () => ({}), request: async url => { asked.push(new URL(url).host); if (++probes === 1) throw reset(); return { ip }; } };
  const ok = await resolveProxyLocationWithRetry(proxy, flaky, { sleep });
  assert.equal(ok.ip, ip);
  assert.deepEqual(asked.slice(0, 2), ['api64.ipify.org', 'api.ipify.org'], 'the next service answers after a reset');
  assert.deepEqual(sleeps, []);
  // Still down on the retry: the transient code reaches the caller, after exactly one retry.
  probes = 0; sleeps.length = 0;
  await assert.rejects(resolveProxyLocationWithRetry(proxy, { offlineLookup, credentials: () => ({}), request: async () => { probes++; throw reset(); } }, { sleep }),
    e => e.code === 'PROXY_UPSTREAM_UNAVAILABLE');
  assert.deepEqual([probes, sleeps.length], [6, 1], 'all three exit services, twice');
  // Permanent failures (authentication, rotation) are not retried.
  probes = 0; sleeps.length = 0;
  await assert.rejects(resolveProxyLocationWithRetry(proxy, { offlineLookup, credentials: () => ({}), request: async () => { probes++; throw Object.assign(new Error('x'), { code: 'PROXY_AUTH_REQUIRED' }); } }, { sleep }),
    e => e.code === 'PROXY_AUTH_REQUIRED');
  assert.deepEqual([probes, sleeps.length], [1, 0]);
});

test('manual pin overrides every GeoIP source, keeps the live exit IP and derives a timezone', async () => {
  const pinned = { ...proxy, id: 'pinned', locationOverride: { latitude: 31.9686, longitude: -99.9018 } }; // Texas
  const calls = [];
  const request = async (url) => { calls.push(new URL(url).hostname); return { ip }; };
  let saved;
  const result = await resolveProxyLocation(pinned, { request, read: () => null, save: v => { saved = v; }, now: () => 1000 });
  assert.equal(result.ip, ip, 'still reports the real observed exit IP');
  assert.equal(result.latitude, 31.9686);
  assert.equal(result.longitude, -99.9018);
  assert.equal(result.source, MANUAL_SOURCE);
  assert.equal(result.accuracy, 5000, 'defaults to a city-scale radius');
  assert.equal(result.timezone, 'America/Chicago', 'timezone derived from the pinned coordinates');
  assert.ok(!calls.some(h => h.includes('maxmind') || h.includes('db-ip')), 'no GeoIP provider is queried when a pin is set');
  assert.equal(saved.source, MANUAL_SOURCE, 'the pinned result is cached');
});

test('manual pin still fails when the proxy exit IP rotates mid-check', async () => {
  const pinned = { ...proxy, id: 'pinned-rotate', locationOverride: { latitude: 31.9686, longitude: -99.9018, timezone: 'America/Chicago', accuracy: 1200 } };
  let n = 0;
  await assert.rejects(resolveProxyLocation(pinned, { request: async () => ({ ip: ++n === 1 ? ip : '1.1.1.1' }), read: () => null, now: () => 1000 }), /changed during/);
  assert.equal(n, 2, 'observes the exit before and after applying the pin');
});

test('manualPin normalises coordinates, clamps accuracy and rejects bad input', () => {
  assert.equal(manualPin(null), null);
  assert.equal(manualPin({ latitude: 100, longitude: 0 }), null);
  const p = manualPin({ latitude: 31.9686, longitude: -99.9018, accuracy: 9_999_999 });
  assert.equal(p.accuracy, 500000, 'accuracy clamped to 500 km');
  assert.equal(p.timezone, 'America/Chicago');
});
