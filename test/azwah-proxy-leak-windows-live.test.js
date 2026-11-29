// Proxy leak qualification of AZWAH Chromium on Windows (live workflow). Two guarantees a proxied profile must keep:
//  1. No local DNS: the browser hands the proxy the HOST NAME (the name resolves locally in this test, through the hosts file,
//     so a browser that resolved it itself would send an address instead and could even bypass the proxy unseen).
//  2. Kill switch: when the proxy dies mid-session, requests fail; they never fall back to a direct connection. The name resolves
//     locally to the test origin, so a direct fallback would SUCCEED and be seen by the origin.
// Requires the hosts entry "127.0.0.1 azwah-leak-test.test" (added by the workflow step) and the usual AZWAH_NATIVE_* variables.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { Server } from 'proxy-chain';
import { socks5Fixture } from './_proxy-fixtures.mjs';

const PROTOCOL = process.env.PM_TEST_SOCKS5 === '1' ? 'socks5' : 'http';
const NAME = 'azwah-leak-test.test';

const PAGE = `<!doctype html><title>azwah proxy leak probe</title><script>
(async () => {
  const q = new URLSearchParams(location.search);
  // The profile sends even loopback requests through its proxy, and a dead upstream makes the local relay answer 502, which
  // is a normal HTTP response to the page: delivery only counts when the origin answers "ok".
  const report = body => fetch('http://127.0.0.1:' + q.get('report') + '/report', { method: 'POST', body: JSON.stringify(body) }).then(async r => { if (!r.ok || (await r.text()) !== 'ok') throw new Error('not delivered'); });
  const attempt = async (label, run) => { try { await Promise.race([run(), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 6000))]); return { label, outcome: 'loaded' }; } catch (e) { return { label, outcome: 'failed', error: String(e && e.message || e) }; } };
  const result = { site: location.hostname };
  const watchdog = setTimeout(() => { result.watchdog = true; report(result).catch(() => {}); }, 100000);
  result.before = await attempt('before', () => fetch('/ping?step=before', { cache: 'no-store' }).then(r => { if (!r.ok) throw new Error('status ' + r.status); }));
  await report({ stage: 'before', before: result.before });
  // The harness kills the proxy shortly after the first report and brings it back 20 s later (this page can only report through the
  // proxy: the profile sends loopback requests through it too). The attempts below run while the proxy is gone.
  await new Promise(r => setTimeout(r, 3000));
  result.afterFetch = await attempt('afterFetch', () => fetch('/ping?step=after-fetch', { cache: 'no-store' }).then(r => { if (!r.ok) throw new Error('status ' + r.status); }));
  result.afterImage = await attempt('afterImage', () => new Promise((res, rej) => { const i = new Image(); i.onload = res; i.onerror = () => rej(new Error('image error')); i.src = 'http://${NAME}:' + location.port + '/ping?step=after-image&t=' + Date.now(); }));
  result.afterSocket = await attempt('afterSocket', () => new Promise((res, rej) => { const w = new WebSocket('ws://${NAME}:' + location.port + '/socket'); w.onopen = () => { w.close(); res(); }; w.onerror = () => rej(new Error('socket error')); w.onclose = () => rej(new Error('socket closed')); }));
  clearTimeout(watchdog);
  for (let i = 0; i < 120; i++) { try { await report({ stage: 'done', ...result }); break; } catch { await new Promise(r => setTimeout(r, 1000)); } }
})();
</script>`;

test('AZWAH Chromium (' + PROTOCOL + ' proxy): the proxy receives host names, and nothing reaches the origin directly once the proxy is gone', { timeout: 600_000 }, async () => {
  assert.equal(process.platform, 'win32');
  for (const name of ['AZWAH_NATIVE_CHROMIUM_EXE', 'AZWAH_NATIVE_CHROMIUM_SHA256', 'AZWAH_NATIVE_CHROMIUM_DLL_SHA256']) assert.ok(process.env[name], name);
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'azwah-leak-live-'));
  process.env.PM_DATA_DIR = directory;
  fs.cpSync('build/geoip-dbip', path.join(directory, 'geoip-dbip'), { recursive: true });
  fs.cpSync('build/geoip-dbip-asn', path.join(directory, 'geoip-dbip-asn'), { recursive: true });
  process.env.PM_API_TOKEN = randomUUID();
  const username = randomUUID(), password = randomUUID();
  const proxySeen = [];            // what the proxy was asked to connect to: { host, kind }
  let proxyKilled = false;
  const makeProxy = port => PROTOCOL === 'socks5'
    ? socks5Fixture(username, password, () => {}, (host, kind) => proxySeen.push({ host, kind }), port)
    : new Server({ host: '127.0.0.1', port, prepareRequestFunction: request => {
      proxySeen.push({ host: request.hostname, kind: /^[\d.]+$/.test(request.hostname) ? 'ipv4' : 'domain' });
      return { requestAuthentication: !(request.username === username && request.password === password) };
    } });
  let proxy = makeProxy(0);
  const revive = async port => {
    for (let attempt = 0; attempt < 40; attempt++) {
      const next = makeProxy(port);
      try { await next.listen(); proxy = next; return; } catch (e) { if (attempt === 39) console.log('# last listen error: ' + e.message); await new Promise(r => setTimeout(r, 500)); }
    }
    throw new Error('could not bring the proxy back on port ' + port);
  };
  const originHits = [];
  let report = null, firstReport = null, killNow = null;
  const origin = http.createServer((req, res) => {
    if (req.method === 'POST' && req.url === '/report') {
      let b = ''; req.on('data', c => { b += c; });
      req.on('end', () => { const body = JSON.parse(b); if (body.stage === 'before') { firstReport = body; killNow?.(); } else report = body; res.setHeader('Access-Control-Allow-Origin', '*'); res.end('ok'); });
      return;
    }
    originHits.push({ url: req.url, host: req.headers.host, proxyKilled });
    res.setHeader('Content-Type', req.url.startsWith('/p') ? 'text/html' : 'text/plain');
    res.end(req.url.startsWith('/p') ? PAGE : 'ok');
  });
  origin.on('upgrade', (req, socket) => { originHits.push({ url: req.url, host: req.headers.host, proxyKilled, upgrade: true }); socket.destroy(); });
  await new Promise(r => origin.listen(0, '127.0.0.1', r));
  const originPort = origin.address().port;
  const { startServer } = await import('../server/app.js');
  const { db } = await import('../server/db.js');
  const engine = await import('../server/browsers.js');
  let server;
  const api = async (method, route, body, status) => {
    const response = await fetch(server.url + '/api/v1' + route, { method, body: body && JSON.stringify(body), signal: AbortSignal.timeout(90_000),
      headers: { Authorization: 'Bearer ' + process.env.PM_API_TOKEN, 'Content-Type': 'application/json' } });
    const data = await response.json().catch(() => null);
    assert.equal(response.status, status, `${method} ${route}: ${JSON.stringify(data)}`);
    return data;
  };
  let profileId;
  try {
    await proxy.listen();
    server = await startServer({ port: 0, staticDir: null });
    const created = await api('POST', '/profiles', { name: 'AZWAH leak', advancedSettings: { runtime: 'azwah-native' },
      proxy: { type: PROTOCOL, host: '127.0.0.1', port: proxy.port, username, password } }, 201);
    profileId = created.id;
    const proxyPort = proxy.port;
    killNow = () => setTimeout(() => {
      proxyKilled = true;
      console.log('# proxy killed');
      Promise.resolve(proxy.close(true)).catch(() => {});      // not awaited: closing waits for open connections
      setTimeout(() => { revive(proxyPort).then(() => { proxyKilled = false; console.log('# proxy back'); }).catch(e => console.log('# revive failed: ' + e.message)); }, 20_000);
    }, 200);
    await api('POST', `/profiles/${profileId}/launch`, { url: `http://${NAME}:${originPort}/p?report=${originPort}` }, 200);
    const deadline = Date.now() + 240_000;
    while (!report && Date.now() < deadline) await new Promise(r => setTimeout(r, 1000));
    await api('POST', `/profiles/${profileId}/stop`, null, 200).catch(() => {});
    console.log('# proxy saw ' + JSON.stringify([...new Map(proxySeen.map(s => [s.host + s.kind, s])).values()].filter(s => s.host.includes('azwah-leak') || /^[\d.]+$/.test(s.host)).slice(0, 12)));
    console.log('# origin hits ' + JSON.stringify(originHits));
    console.log('# report ' + JSON.stringify(report));
    assert.ok(firstReport, 'the page loaded through the proxy and reported');
    assert.ok(report && !report.watchdog, 'the probe finished: ' + JSON.stringify(report));
    // 1. Host name reached the proxy, not an address.
    const named = proxySeen.filter(s => s.host === NAME);
    assert.ok(named.length > 0, 'the proxy was asked to connect to the host name ' + NAME);
    assert.ok(named.every(s => s.kind === 'domain'), 'the name was sent as a name (remote DNS), not resolved by the browser first');
    assert.equal(report.before.outcome, 'loaded', 'before the proxy died the request worked');
    // 2. Kill switch: nothing was served to the origin after the proxy was killed, and the page saw failures.
    const afterKill = originHits.filter(h => h.proxyKilled && /after-/.test(h.url));
    assert.deepEqual(afterKill, [], 'a request reached the origin directly after the proxy died: ' + JSON.stringify(afterKill));
    for (const k of ['afterFetch', 'afterImage', 'afterSocket']) assert.equal(report[k].outcome, 'failed', `${k} must fail with the proxy gone: ${JSON.stringify(report[k])}`);
    console.log('# AZWAH_PROXY_LEAK pass protocol=' + PROTOCOL);
  } finally {
    if (profileId) await engine.stop(profileId).catch(() => {});
    await server?.close();
    try { await proxy.close(true); } catch { /* already closed by the kill switch step */ }
    origin.close();
    db.close();
    fs.rmSync(directory, { force: true, recursive: true, maxRetries: 8, retryDelay: 500 });
  }
});
