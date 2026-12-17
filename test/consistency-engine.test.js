import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assessProfileConsistency, gradeFor } from '../server/consistency-engine.js';

const US = { country: 'US', timezone: 'America/New_York', latitude: 40.71, longitude: -74.0 };

test('a clean US profile on a US proxy scores excellent', () => {
  const r = assessProfileConsistency({
    advanced: { runtime: 'azwah-native' },
    browserSettings: { timezoneId: 'America/New_York', languages: ['en-US', 'en'], locale: 'en-US' },
    webrtc: { mode: 'disable_non_proxied_udp' },
    proxy: { host: '1.2.3.4', port: 8080 },
    proxyLocation: US,
  });
  assert.equal(r.counts.risk, 0);
  assert.equal(r.counts.warn, 0);
  assert.equal(r.score, 100);
  assert.equal(r.grade, 'excellent');
});

test('proxy with browser-default WebRTC is a risk (real IP can leak)', () => {
  const r = assessProfileConsistency({
    advanced: {}, browserSettings: {}, webrtc: { mode: 'browser_default' },
    proxy: { host: '1.2.3.4', port: 8080 }, proxyLocation: US,
  });
  const f = r.findings.find(x => x.id === 'webrtc_leak');
  assert.equal(f.severity, 'risk');
  assert.ok(f.fix);
  assert.ok(r.score <= 70);
});

test('WebRTC modes that still leak are graded honestly', () => {
  const proxyBits = { proxy: { host: '1.2.3.4', port: 8080 }, proxyLocation: US, browserSettings: { timezoneId: 'America/New_York', languages: ['en-US'], locale: 'en-US' } };
  const sev = mode => assessProfileConsistency({ ...proxyBits, advanced: { runtime: 'azwah-native' }, webrtc: { mode } })
    .findings.find(x => x.id === 'webrtc_leak').severity;
  // Only disable_non_proxied_udp forces WebRTC through the proxy.
  assert.equal(sev('disable_non_proxied_udp'), 'ok');
  // Hides the LAN IP but the real public IP can still leak over the default route.
  assert.equal(sev('default_public_interface_only'), 'warn');
  // These expose the real IP outright.
  assert.equal(sev('default'), 'risk');
  assert.equal(sev('default_public_and_private_interfaces'), 'risk');
  assert.equal(sev('browser_default'), 'risk');
});

test('timezone that disagrees with the proxy exit is a warning; following the proxy is ok', () => {
  const mismatch = assessProfileConsistency({
    browserSettings: { timezoneId: 'Europe/Berlin' },
    webrtc: { mode: 'disable_non_proxied_udp' }, proxy: { host: 'h', port: 1 }, proxyLocation: US,
  });
  assert.equal(mismatch.findings.find(x => x.id === 'timezone_proxy').severity, 'warn');

  const follow = assessProfileConsistency({
    browserSettings: { timezoneId: '' },
    webrtc: { mode: 'disable_non_proxied_udp' }, proxy: { host: 'h', port: 1 }, proxyLocation: US,
  });
  assert.equal(follow.findings.find(x => x.id === 'timezone_proxy').severity, 'ok');
});

test('equivalent timezones (same offset) are treated as consistent', () => {
  const r = assessProfileConsistency({
    browserSettings: { timezoneId: 'America/Detroit' }, // same offset as America/New_York
    webrtc: { mode: 'disable_non_proxied_udp' }, proxy: { host: 'h', port: 1 }, proxyLocation: US,
  });
  assert.equal(r.findings.find(x => x.id === 'timezone_proxy').severity, 'ok');
});

test('language that does not match the proxy country is a warning', () => {
  const r = assessProfileConsistency({
    browserSettings: { timezoneId: 'America/New_York', languages: ['de-DE'] },
    webrtc: { mode: 'disable_non_proxied_udp' }, proxy: { host: 'h', port: 1 }, proxyLocation: US,
  });
  const f = r.findings.find(x => x.id === 'language_proxy');
  assert.equal(f.severity, 'warn');
});

test('manual coordinates far from the proxy exit are a warning; nearby is ok', () => {
  const far = assessProfileConsistency({
    advanced: { geolocation: { permission: 'allow', latitude: 48.85, longitude: 2.35 } }, // Paris
    browserSettings: { timezoneId: 'America/New_York' },
    webrtc: { mode: 'disable_non_proxied_udp' }, proxy: { host: 'h', port: 1 }, proxyLocation: US,
  });
  assert.equal(far.findings.find(x => x.id === 'geo_proxy').severity, 'warn');

  const near = assessProfileConsistency({
    advanced: { geolocation: { permission: 'allow', latitude: 40.73, longitude: -73.99 } }, // NYC
    browserSettings: { timezoneId: 'America/New_York' },
    webrtc: { mode: 'disable_non_proxied_udp' }, proxy: { host: 'h', port: 1 }, proxyLocation: US,
  });
  assert.equal(near.findings.find(x => x.id === 'geo_proxy').severity, 'ok');
});

test('AZWAH-only protection on a non-capable runtime warns that it will not apply', () => {
  const r = assessProfileConsistency({
    advanced: { runtime: 'stable-chrome', experimental: { canvasReadback: 'prototype' } },
    browserSettings: {}, webrtc: { mode: 'disable_non_proxied_udp' },
  });
  const f = r.findings.find(x => x.id === 'protection_runtime');
  assert.equal(f.severity, 'warn');

  const ok = assessProfileConsistency({
    advanced: { runtime: 'azwah-native', experimental: { canvasReadback: 'prototype' } },
    browserSettings: {}, webrtc: { mode: 'browser_default' },
  });
  assert.equal(ok.findings.find(x => x.id === 'protection_runtime'), undefined);
});

test('a proxy with no resolved location warns that location checks could not run', () => {
  const r = assessProfileConsistency({
    browserSettings: { timezoneId: 'America/New_York' },
    webrtc: { mode: 'disable_non_proxied_udp' }, proxy: { host: 'h', port: 1 }, proxyLocation: null,
  });
  assert.equal(r.findings.find(x => x.id === 'proxy_location_unknown').severity, 'warn');
  assert.equal(r.findings.find(x => x.id === 'timezone_proxy'), undefined, 'no tz check without a location');
});

test('a profile with no proxy skips all proxy-dependent checks', () => {
  const r = assessProfileConsistency({
    advanced: { runtime: 'azwah-native' }, browserSettings: { timezoneId: 'Europe/Berlin', languages: ['de-DE'] },
    webrtc: { mode: 'browser_default' }, proxy: null, proxyLocation: null,
  });
  for (const id of ['webrtc_leak', 'timezone_proxy', 'language_proxy', 'geo_proxy', 'proxy_location_unknown']) {
    assert.equal(r.findings.find(x => x.id === id), undefined, `${id} should not run without a proxy`);
  }
  assert.equal(r.score, 100);
});

test('score never goes below zero and grade bands are correct', () => {
  assert.equal(gradeFor(95), 'excellent');
  assert.equal(gradeFor(80), 'good');
  assert.equal(gradeFor(60), 'fair');
  assert.equal(gradeFor(10), 'poor');
  const bad = assessProfileConsistency({
    advanced: { runtime: 'stable-chrome', experimental: { canvasReadback: 'prototype', audioReadback: 'prototype' },
      geolocation: { permission: 'allow', latitude: 48.85, longitude: 2.35 } },
    browserSettings: { timezoneId: 'Europe/Berlin', languages: ['de-DE'] },
    webrtc: { mode: 'browser_default' }, proxy: { host: 'h', port: 1 }, proxyLocation: US,
  });
  assert.ok(bad.score >= 0);
});
