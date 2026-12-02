// Frame coverage: the values a page measures inside same-origin, cross-origin, sandboxed (opaque origin) and freshly created
// about:blank iframes must equal what the top page measures. Detection scripts read navigator and canvas from child frames
// because a patch that only reaches the top document leaves them different. Windows CI, live workflow.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const AUDIO_SCREEN = process.env.AZWAH_NATIVE_CHROMIUM_AUDIO_SCREEN === '1';

// One probe, run on the main thread and inside each worker type.
const PROBE = `
async function azwahProbe() {
  const digest = async s => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, '0')).join('');
  const out = { cores: navigator.hardwareConcurrency, memory: navigator.deviceMemory ?? null, ua: navigator.userAgent,
    tz: Intl.DateTimeFormat().resolvedOptions().timeZone, languages: [...navigator.languages].join(',') };
  try { if (navigator.userAgentData) { const h = await navigator.userAgentData.getHighEntropyValues(['platformVersion']);
    out.uaPlatformVersion = h.platformVersion; out.brands = navigator.userAgentData.brands.map(b => b.brand).sort().join(','); } } catch {}
  try {
    const oc = new OffscreenCanvas(220, 60); const g = oc.getContext('2d');
    g.textBaseline = 'top'; g.font = '16px Arial'; g.fillStyle = '#f60'; g.fillRect(10, 5, 120, 30);
    g.fillStyle = '#069'; g.fillText('AZWAH worker probe', 4, 20); g.fillStyle = 'rgba(102,204,0,0.7)'; g.fillText('fingerprint', 30, 36);
    out.imageData = await digest(Array.from(g.getImageData(0, 0, 220, 60).data).join(','));
    out.blob = await digest(new Uint8Array(await (await oc.convertToBlob()).arrayBuffer()).join(','));
    const fonts = {}; for (const f of ['Arial', 'Segoe UI', 'Franklin Gothic Book', 'Arial Narrow', 'Sitka Text', 'Calibri Light']) {
      g.font = '40px monospace'; const a = g.measureText('mmmmmlli1W').width; g.font = '40px "' + f + '", monospace'; fonts[f] = g.measureText('mmmmmlli1W').width !== a; }
    out.fonts = JSON.stringify(fonts);
  } catch (e) { out.canvasError = String(e); }
  try {
    const gl = new OffscreenCanvas(32, 32).getContext('webgl', { preserveDrawingBuffer: true });
    if (gl) { const ext = gl.getExtension('WEBGL_debug_renderer_info');
      if (ext) { out.renderer = gl.getParameter(ext.UNMASKED_RENDERER_WEBGL); out.vendor = gl.getParameter(ext.UNMASKED_VENDOR_WEBGL); }
      gl.clearColor(0.2, 0.5, 0.7, 1); gl.clear(gl.COLOR_BUFFER_BIT); const px = new Uint8Array(32 * 32 * 4);
      gl.readPixels(0, 0, 32, 32, gl.RGBA, gl.UNSIGNED_BYTE, px); out.readback = await digest(Array.from(px).join(',')); }
  } catch {}
  try { if (navigator.gpu) { const ad = await Promise.race([navigator.gpu.requestAdapter(), new Promise(r => setTimeout(() => r(null), 5000))]); out.gpuVendor = ad ? (ad.info?.vendor ?? null) : null; } } catch {}
  return out;
}`;
const FRAME_PAGE = `<!doctype html><title>azwah frame</title><script>${PROBE}
azwahProbe().then(r => parent.postMessage({ azwahFrame: new URLSearchParams(location.search).get('name'), result: r }, '*'));
</script>`;
const PAGE = `<!doctype html><title>azwah frame probe</title><script>${PROBE}
(async () => {
  const q = new URLSearchParams(location.search);
  const report = body => fetch('http://127.0.0.1:' + q.get('report') + '/report', { method: 'POST', mode: 'no-cors', body: JSON.stringify(body) });
  const result = { site: location.hostname };
  const watchdog = setTimeout(() => { result.watchdog = true; report(result); }, 70000);
  const got = {};
  addEventListener('message', e => { if (e.data && e.data.azwahFrame) got[e.data.azwahFrame] = e.data.result; });
  const waitFor = (name, ms) => new Promise(res => { const t = Date.now(); const i = setInterval(() => { if (got[name] || Date.now() - t > ms) { clearInterval(i); res(got[name] || { error: 'timeout' }); } }, 100); });
  const add = (name, make) => { const f = document.createElement('iframe'); make(f); document.body.appendChild(f); return f; };
  result.main = await azwahProbe();
  add('same', f => { f.src = '/frame?name=same'; });
  add('cross', f => { f.src = 'http://localhost:' + location.port + '/frame?name=cross'; });
  add('sandboxed', f => { f.setAttribute('sandbox', 'allow-scripts'); f.srcdoc = '<!doctype html><script>' + ${JSON.stringify(PROBE)} + '\\nazwahProbe().then(r => parent.postMessage({ azwahFrame: "sandboxed", result: r }, "*"));<' + '/script>'; });
  result.same = await waitFor('same', 30000); result.cross = await waitFor('cross', 30000); result.sandboxed = await waitFor('sandboxed', 30000);
  // A frame created and probed in the same task, before it has loaded anything: the classic place a late patch is missed.
  try {
    const f = add('blank', () => {});
    result.blank = await f.contentWindow.eval(${JSON.stringify(PROBE)} + '\\nazwahProbe()');
  } catch (e) { result.blank = { error: String(e) }; }
  clearTimeout(watchdog);
  await report(result);
})();
</script>`;

const IDENTITY = ['cores', 'memory', 'ua', 'uaPlatformVersion', 'brands', 'tz', 'languages', 'renderer', 'vendor', 'gpuVendor'];

test('values in same-origin, cross-origin, sandboxed and about:blank frames match the page', { timeout: 600_000 }, async () => {
  assert.equal(process.platform, 'win32');
  assert.equal(process.env.AZWAH_NATIVE_CHROMIUM_CANVAS, '1');
  assert.equal(process.env.AZWAH_NATIVE_CHROMIUM_IDENTITY, '1');
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'azwah-frame-live-'));
  process.env.PM_DATA_DIR = directory;
  process.env.PM_API_TOKEN = randomUUID();
  let report = null;
  const server = http.createServer((req, res) => {
    if (req.method === 'POST' && req.url === '/report') { let b = ''; req.on('data', c => { b += c; }); req.on('end', () => { report = JSON.parse(b); res.end('ok'); }); return; }
    res.setHeader('Content-Type', 'text/html'); res.end(req.url.startsWith('/frame') ? FRAME_PAGE : PAGE);
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const { startServer } = await import('../server/app.js');
  const { db } = await import('../server/db.js');
  const engine = await import('../server/browsers.js');
  const app = await startServer({ port: 0, staticDir: null });
  const api = async (method, route, body, status) => {
    const r = await fetch(app.url + '/api/v1' + route, { method, body: body && JSON.stringify(body), signal: AbortSignal.timeout(90_000),
      headers: { Authorization: 'Bearer ' + process.env.PM_API_TOKEN, 'Content-Type': 'application/json' } });
    const d = await r.json().catch(() => null);
    assert.equal(r.status, status, `${method} ${route}: ${JSON.stringify(d)}`);
    return d;
  };
  const visit = async (profileId) => {
    report = null;
    await api('POST', `/profiles/${profileId}/launch`, { url: `http://127.0.0.1:${port}/p?report=${port}` }, 200);
    const deadline = Date.now() + 150_000;
    while (!report && Date.now() < deadline) await new Promise(r => setTimeout(r, 1000));
    await api('POST', `/profiles/${profileId}/stop`, null, 200);
    assert.ok(report, 'the probe page reported');
    assert.ok(!report.watchdog, 'the probe page hit its 70 s watchdog; partial result: ' + JSON.stringify(report));
    return report;
  };
  try {
    const off = (await api('POST', '/profiles', { name: 'frame off', advancedSettings: { runtime: 'azwah-native' } }, 201)).id;
    const on = (await api('POST', '/profiles', { name: 'frame on', advancedSettings: { runtime: 'azwah-native',
      experimental: { canvasReadback: 'prototype', hardwareIdentity: 'prototype', ...(AUDIO_SCREEN && { audioReadback: 'prototype' }) } } }, 201)).id;
    const control = await visit(off);
    console.log('# frames, protection off ' + JSON.stringify(control));
    const prot = await visit(on);
    console.log('# frames, protection on ' + JSON.stringify(prot));

    const frames = ['same', 'cross', 'sandboxed', 'blank'];
    for (const f of frames) assert.ok(prot[f] && !prot[f].error, `${f} frame answered: ${JSON.stringify(prot[f])}`);
    const leaks = [];
    for (const f of frames) for (const k of IDENTITY) {
      if (prot.main[k] === undefined || prot.main[k] === null) continue;
      if (JSON.stringify(prot[f][k]) !== JSON.stringify(prot.main[k])) leaks.push(`${f}.${k}: frame=${JSON.stringify(prot[f][k])} page=${JSON.stringify(prot.main[k])}`);
    }
    console.log('# frame leaks: ' + JSON.stringify(leaks));
    assert.deepEqual(leaks, [], 'a frame must report what the top page reports');
    // Canvas: protected in every frame (differs from the unprotected profile); the same site (same-origin frame and the
    // about:blank frame, which inherits the page's origin) sees the page's own canvas value.
    for (const f of frames) if (control[f] && !control[f].error) assert.notEqual(prot[f].imageData, control[f].imageData, `${f}: canvas readback is protected`);
    assert.equal(prot.same.imageData, prot.main.imageData, 'same-origin frame reads the same canvas value as the page');
    assert.equal(prot.blank.imageData, prot.main.imageData, 'about:blank frame reads the same canvas value as the page');
    console.log('# AZWAH_FRAME_LIVE pass');
  } finally {
    for (const id of engine.runningIds()) await engine.stop(id).catch(() => {});
    await app.close();
    server.close();
    db.close();
    fs.rmSync(directory, { force: true, recursive: true, maxRetries: 8, retryDelay: 500 });
  }
});
