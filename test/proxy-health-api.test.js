// End to end: with the schedule on, a proxy that profiles use is re-tested without anyone asking, and a dead one shows up as
// "proxy failed" in the profile table; with the schedule off nothing is tested.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnServer, stopServer, missedGracefulShutdowns } from './_ports.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-proxy-health-'));
const TOKEN = 'proxy-health';
let srv;
const v1 = (method, p, body) => fetch(`${srv.url}/api/v1${p}`, { method, headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) }).then(async r => ({ status: r.status, body: await r.json().catch(() => null) }));
const ui = (method, p, body) => fetch(`${srv.url}/api${p}`, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) }).then(async r => ({ status: r.status, body: await r.json().catch(() => null) }));
after(async () => { await stopServer(srv); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 }); assert.equal(missedGracefulShutdowns(), 0); });

test('scheduled proxy tests', { timeout: 120_000 }, async () => {
  srv = await spawnServer({ ...process.env, PM_DATA_DIR: dir, PM_API_TOKEN: TOKEN, PM_PROXY_HEALTH_TICK_MS: '300' });
  // The setting accepts only the offered intervals.
  assert.equal((await ui('PUT', '/settings', { proxyHealthIntervalMinutes: 7 })).status, 400);
  assert.equal((await ui('GET', '/settings')).body.proxyHealthIntervalMinutes, 0, 'off by default');

  const proxy = await v1('POST', '/proxies', { name: 'Dead', type: 'http', host: '127.0.0.1', port: 1 });
  assert.equal(proxy.status, 201, JSON.stringify(proxy.body));
  const unused = await v1('POST', '/proxies', { name: 'Unused', type: 'http', host: '127.0.0.1', port: 2 });
  const profile = await v1('POST', '/profiles', { name: 'Uses dead proxy', proxyId: proxy.body.id });
  assert.equal(profile.status, 201, JSON.stringify(profile.body));

  // Off: after a few ticks, still untested.
  await new Promise(r => setTimeout(r, 1500));
  assert.equal((await v1('GET', `/proxies/${proxy.body.id}`)).body.lastTest?.status ?? (await v1('GET', `/proxies/${proxy.body.id}`)).body.last_test_status ?? null, null, 'nothing tests while the schedule is off');

  // On: the used proxy is tested and marked failed; the unused one is left alone.
  assert.equal((await ui('PUT', '/settings', { proxyHealthIntervalMinutes: 15 })).body.proxyHealthIntervalMinutes, 15);
  let tested = null;
  for (let i = 0; i < 60 && !tested; i++) {
    await new Promise(r => setTimeout(r, 500));
    const checks = await v1('GET', `/proxies/${proxy.body.id}/checks`);
    if (checks.status === 200 && JSON.stringify(checks.body).includes('failed')) tested = checks.body;
  }
  assert.ok(tested, 'the dead proxy was tested by the schedule');
  const table = await v1('GET', '/profile-table?status=proxy_failed');
  assert.deepEqual(table.body.items.map(p => p.name), ['Uses dead proxy'], 'the profile table lists the profile as proxy failed');
  const unusedChecks = await v1('GET', `/proxies/${unused.body.id}/checks`);
  assert.ok(!JSON.stringify(unusedChecks.body).includes('failed'), 'a proxy no profile uses is not tested');
});
