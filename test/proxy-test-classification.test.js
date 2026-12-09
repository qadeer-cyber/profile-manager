// "Proxy connection failed (unknown)" came from real proxy behaviours that were not told apart: a refused tunnel (502/403/429),
// a dropped connection, a wrong-password message that never matched, and a single IP-echo service deciding the verdict.
import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.PM_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-proxy-class-'));
process.env.PM_PROXY_TEST_TIMEOUT_MS = '3000';
const { runProxyTest, classifyProxyError } = await import('../server/app.js');

function fixtureProxy(handler) {
  const server = net.createServer(handler);
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve({ port: server.address().port, close: () => server.close() })));
}
const answer = text => socket => { socket.once('data', () => socket.end(text)); socket.on('error', () => {}); };
// A proxy that really tunnels CONNECT to the requested host:port.
const tunnel = socket => {
  socket.on('error', () => {});
  socket.once('data', data => {
    const m = /^CONNECT ([^ :]+):(\d+)/.exec(String(data));
    const up = net.connect(Number(m[2]), m[1], () => { socket.write('HTTP/1.1 200 OK\r\n\r\n'); socket.pipe(up); up.pipe(socket); });
    up.on('error', () => socket.destroy());
  });
};
function echo(handler) {
  const server = http.createServer(handler);
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve({ url: `http://127.0.0.1:${server.address().port}/`, close: () => server.close() })));
}
const px = port => ({ type: 'http', host: '127.0.0.1', port, username: '', password: '' });

for (const [status, text] of [[502, 'Bad Gateway'], [503, 'Service Unavailable'], [403, 'Forbidden'], [429, 'Too Many Requests']]) {
  test(`a CONNECT answered with ${status} is a refused tunnel, not an IP-lookup problem`, async () => {
    const proxy = await fixtureProxy(answer(`HTTP/1.1 ${status} ${text}\r\n\r\n`));
    try {
      const r = await runProxyTest(px(proxy.port), { targets: ['http://127.0.0.1:9/'] });
      assert.equal(r.ok, false);
      assert.equal(r.error, 'proxy_refused');
      assert.equal(r.status, status);
      assert.match(r.message, new RegExp('HTTP ' + status));
      assert.notEqual(r.inconclusive, true);
    } finally { proxy.close(); }
  });
}

test('a wrong password says so (the message used to read "Proxy connection failed (auth_failed)")', async () => {
  const proxy = await fixtureProxy(answer('HTTP/1.1 407 Proxy Authentication Required\r\n\r\n'));
  try {
    const r = await runProxyTest(px(proxy.port), { targets: ['http://127.0.0.1:9/'] });
    assert.equal(r.error, 'auth_failed');
    assert.match(r.message, /authentication failed.*username and password/i);
  } finally { proxy.close(); }
});

test('a proxy that drops the connection is reported as dropped, not unknown', async () => {
  const proxy = await fixtureProxy(socket => { socket.on('error', () => {}); socket.destroy(); });
  try {
    const r = await runProxyTest(px(proxy.port), { targets: ['http://127.0.0.1:9/'] });
    assert.equal(r.error, 'connection_reset');
    assert.match(r.message, /dropped it/);
  } finally { proxy.close(); }
});

test('one failing IP-lookup service does not fail the proxy: the next service answers', async () => {
  const proxy = await fixtureProxy(tunnel);
  const bad = await echo((req, res) => { res.statusCode = 429; res.end('slow down'); });
  const good = await echo((req, res) => { res.setHeader('content-type', 'application/json'); res.end('{"ip":"8.8.8.8"}'); });
  try {
    const r = await runProxyTest(px(proxy.port), { targets: [bad.url, good.url] });
    assert.equal(r.ok, true);
    assert.equal(r.ip, '8.8.8.8');
  } finally { proxy.close(); bad.close(); good.close(); }
});

test('when no IP-lookup service answers, the result is inconclusive (the proxy is not marked failed)', async () => {
  const proxy = await fixtureProxy(tunnel);
  const bad = await echo((req, res) => { res.statusCode = 503; res.end('down'); });
  try {
    const r = await runProxyTest(px(proxy.port), { targets: [bad.url, bad.url] });
    assert.equal(r.ok, false);
    assert.equal(r.error, 'lookup_failed');
    assert.equal(r.inconclusive, true);
    assert.match(r.message, /proxy itself may be fine/);
  } finally { proxy.close(); bad.close(); }
});

test('a refused tunnel does not try the other services (the proxy is the problem)', async () => {
  let hits = 0;
  const proxy = await fixtureProxy(socket => { hits++; socket.once('data', () => socket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n')); socket.on('error', () => {}); });
  try {
    const r = await runProxyTest(px(proxy.port), { targets: ['http://a.invalid/', 'http://b.invalid/', 'http://c.invalid/'] });
    assert.equal(r.error, 'proxy_refused');
    assert.equal(hits, 1);
  } finally { proxy.close(); }
});

test('classifyProxyError: reset and hang-up codes', () => {
  for (const e of [{ code: 'ECONNRESET', message: 'read ECONNRESET' }, new Error('socket hang up'), new Error('Proxy connection ended before receiving CONNECT response')])
    assert.equal(classifyProxyError(e), 'connection_reset');
  assert.equal(classifyProxyError({ code: 'PROXY_REFUSED' }), 'proxy_refused');
});
