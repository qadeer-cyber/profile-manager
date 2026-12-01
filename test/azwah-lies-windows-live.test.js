// "Lies" and coherence qualification: the checks a fingerprint detector runs on a protected profile, as one probe page.
// 1. Native-ness: patched APIs must look like untouched browser functions (toString, property descriptors, own properties);
//    the patches live inside Blink, so there is no JavaScript wrapper to find.
// 2. Self-consistency within one page: repeated reads agree, toDataURL agrees with getImageData, WebGL and audio are stable.
// 3. HTTP versus JavaScript: the User-Agent, Accept-Language and client-hint brands the server received equal what scripts read.
// 4. Cross-property sense: platform, UA, client hints, GPU string, screen, timezone, language agree with each other.
// Windows CI, live workflow; the control (unprotected) profile is probed too, so a failure can be told apart from stock behaviour.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const AUDIO_SCREEN = process.env.AZWAH_NATIVE_CHROMIUM_AUDIO_SCREEN === '1';

const PAGE = `<!doctype html><title>azwah lies probe</title><script>
(async () => {
  const q = new URLSearchParams(location.search);
  const report = body => fetch('http://127.0.0.1:' + q.get('report') + '/report', { method: 'POST', body: JSON.stringify(body) });
  const result = { site: location.hostname };
  const watchdog = setTimeout(() => { result.watchdog = true; report(result).catch(() => {}); }, 80000);
  const digest = async s => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, '0')).join('');
  const nativeText = f => { try { return Function.prototype.toString.call(f); } catch (e) { return 'ERR ' + e.message; } };
  const isNative = f => typeof f === 'function' && /\\{\\s*\\[native code\\]\\s*\\}\\s*$/.test(nativeText(f));
  // 1. Native-ness
  const targets = [
    ['Navigator.hardwareConcurrency', () => Object.getOwnPropertyDescriptor(Navigator.prototype, 'hardwareConcurrency')?.get],
    ['Navigator.deviceMemory', () => Object.getOwnPropertyDescriptor(Navigator.prototype, 'deviceMemory')?.get],
    ['Navigator.userAgent', () => Object.getOwnPropertyDescriptor(Navigator.prototype, 'userAgent')?.get],
    ['Navigator.platform', () => Object.getOwnPropertyDescriptor(Navigator.prototype, 'platform')?.get],
    ['Navigator.languages', () => Object.getOwnPropertyDescriptor(Navigator.prototype, 'languages')?.get],
    ['Screen.width', () => Object.getOwnPropertyDescriptor(Screen.prototype, 'width')?.get],
    ['HTMLCanvasElement.toDataURL', () => HTMLCanvasElement.prototype.toDataURL],
    ['HTMLCanvasElement.toBlob', () => HTMLCanvasElement.prototype.toBlob],
    ['HTMLCanvasElement.getContext', () => HTMLCanvasElement.prototype.getContext],
    ['CanvasRenderingContext2D.getImageData', () => CanvasRenderingContext2D.prototype.getImageData],
    ['CanvasRenderingContext2D.measureText', () => CanvasRenderingContext2D.prototype.measureText],
    ['OffscreenCanvas.convertToBlob', () => typeof OffscreenCanvas !== 'undefined' ? OffscreenCanvas.prototype.convertToBlob : undefined],
    ['WebGLRenderingContext.getParameter', () => WebGLRenderingContext.prototype.getParameter],
    ['WebGLRenderingContext.readPixels', () => WebGLRenderingContext.prototype.readPixels],
    ['AudioBuffer.getChannelData', () => AudioBuffer.prototype.getChannelData],
    ['Element.getBoundingClientRect', () => Element.prototype.getBoundingClientRect],
    ['Element.getClientRects', () => Element.prototype.getClientRects],
    ['MediaDevices.enumerateDevices', () => MediaDevices.prototype.enumerateDevices],
    ['SpeechSynthesis.getVoices', () => SpeechSynthesis.prototype.getVoices],
    ['Function.prototype.toString', () => Function.prototype.toString],
  ];
  result.native = {};
  for (const [name, get] of targets) { let f; try { f = get(); } catch {} result.native[name] = f === undefined ? 'missing' : isNative(f) ? 'native' : 'NOT NATIVE: ' + nativeText(f).slice(0, 120); }
  result.ownNavigatorProps = Object.getOwnPropertyNames(navigator);
  result.ownScreenProps = Object.getOwnPropertyNames(screen);
  // 2. Self-consistency
  const drawCanvas = () => { const c = document.createElement('canvas'); c.width = 220; c.height = 60; const g = c.getContext('2d'); g.textBaseline = 'top'; g.font = '16px Arial'; g.fillStyle = '#f60'; g.fillRect(10, 5, 120, 30); g.fillStyle = '#069'; g.fillText('AZWAH lies probe', 4, 20); g.fillStyle = 'rgba(102,204,0,0.7)'; g.fillText('coherence', 30, 36); return { c, g }; };
  const a = drawCanvas();
  const px1 = await digest(Array.from(a.g.getImageData(0, 0, 220, 60).data).join(','));
  const px2 = await digest(Array.from(a.g.getImageData(0, 0, 220, 60).data).join(','));
  const url1 = a.c.toDataURL(), url2 = a.c.toDataURL();
  const b = drawCanvas();
  const urlFresh = b.c.toDataURL();
  // toDataURL decoded back into pixels must equal what getImageData reads from the same canvas (a detector compares the two paths).
  const img = new Image(); await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url1; });
  const back = document.createElement('canvas'); back.width = 220; back.height = 60; const bg = back.getContext('2d'); bg.drawImage(img, 0, 0);
  const pxFromUrl = await digest(Array.from(bg.getImageData(0, 0, 220, 60).data).join(','));
  { const d1 = a.g.getImageData(0, 0, 220, 60).data, d2 = bg.getImageData(0, 0, 220, 60).data; const diffs = []; let count = 0;
    for (let i = 0; i < d1.length; i += 4) { if (d1[i] !== d2[i] || d1[i + 1] !== d2[i + 1] || d1[i + 2] !== d2[i + 2] || d1[i + 3] !== d2[i + 3]) { count++; if (diffs.length < 6) diffs.push({ x: (i / 4) % 220, y: Math.floor(i / 4 / 220), a: [d1[i], d1[i + 1], d1[i + 2], d1[i + 3]], b: [d2[i], d2[i + 1], d2[i + 2], d2[i + 3]] }); } }
    result.canvasDiff = { count, diffs }; }
  result.canvas = { sameImageDataTwice: px1 === px2, sameDataUrlTwice: url1 === url2, freshCanvasSameDataUrl: url1 === urlFresh, imageDataEqualsDecodedDataUrl: px1 === pxFromUrl };
  try {
    const gl = document.createElement('canvas').getContext('webgl', { preserveDrawingBuffer: true });
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    gl.clearColor(0.2, 0.5, 0.7, 1); gl.clear(gl.COLOR_BUFFER_BIT);
    const read = () => { const p = new Uint8Array(16 * 16 * 4); gl.readPixels(0, 0, 16, 16, gl.RGBA, gl.UNSIGNED_BYTE, p); return digest(Array.from(p).join(',')); };
    result.webgl = { renderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : null, vendor: ext ? gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) : null, stableReadback: (await read()) === (await read()), maskedEqualsPlain: ext ? gl.getParameter(gl.RENDERER) === 'WebKit WebGL' : null };
  } catch (e) { result.webgl = { error: String(e) }; }
  try {
    const run = async () => { const ctx = new OfflineAudioContext(1, 44100, 44100); const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = 10000; const comp = ctx.createDynamicsCompressor(); o.connect(comp); comp.connect(ctx.destination); o.start(0); const buf = await ctx.startRendering(); return digest(Array.from(buf.getChannelData(0).slice(4500, 5000)).join(',')); };
    result.audio = { stable: (await run()) === (await run()) };
  } catch (e) { result.audio = { error: String(e) }; }
  // 3. HTTP versus JavaScript
  const seen = await fetch('/headers', { cache: 'no-store' }).then(r => r.json());
  const uad = navigator.userAgentData;
  result.http = { headerUserAgent: seen['user-agent'], jsUserAgent: navigator.userAgent, headerLanguage: seen['accept-language'], jsLanguages: [...navigator.languages], headerSecChUa: seen['sec-ch-ua'] || null, headerSecChUaPlatform: seen['sec-ch-ua-platform'] || null,
    jsBrands: uad ? uad.brands.map(x => x.brand + ';v=' + x.version) : null, jsPlatform: uad ? uad.platform : null };
  // 4. Cross-property
  const high = uad ? await uad.getHighEntropyValues(['platformVersion', 'architecture', 'bitness', 'fullVersionList']).catch(() => null) : null;
  result.cross = { platform: navigator.platform, ua: navigator.userAgent, uaDataPlatform: uad ? uad.platform : null, uaDataMobile: uad ? uad.mobile : null, platformVersion: high ? high.platformVersion : null, architecture: high ? high.architecture : null, bitness: high ? high.bitness : null,
    screen: { width: screen.width, height: screen.height, availWidth: screen.availWidth, availHeight: screen.availHeight, innerWidth: innerWidth, innerHeight: innerHeight, outerWidth: outerWidth, outerHeight: outerHeight, dpr: devicePixelRatio, colorDepth: screen.colorDepth },
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, offsetMinutes: new Date().getTimezoneOffset(), language: navigator.language, cores: navigator.hardwareConcurrency, memory: navigator.deviceMemory ?? null, touch: navigator.maxTouchPoints, webdriver: navigator.webdriver, plugins: navigator.plugins.length, pdfViewer: navigator.pdfViewerEnabled };
  clearTimeout(watchdog);
  for (let i = 0; i < 5; i++) { try { await report({ stage: 'done', ...result }); break; } catch { await new Promise(r => setTimeout(r, 500)); } }
})();
</script>`;

const offsetFor = (timeZone, at = new Date()) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(at).map(x => [x.type, x.value]));
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return Math.round((asUtc - Math.floor(at.getTime() / 1000) * 1000) / 60000);
};

test('a protected profile passes the checks a fingerprint detector runs (native-ness, self-consistency, HTTP vs JS, cross-property)', { timeout: 600_000 }, async () => {
  assert.equal(process.platform, 'win32');
  assert.equal(process.env.AZWAH_NATIVE_CHROMIUM_CANVAS, '1');
  assert.equal(process.env.AZWAH_NATIVE_CHROMIUM_IDENTITY, '1');
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'azwah-lies-live-'));
  process.env.PM_DATA_DIR = directory;
  process.env.PM_API_TOKEN = randomUUID();
  let report = null;
  const origin = http.createServer((req, res) => {
    if (req.method === 'POST' && req.url === '/report') { let b = ''; req.on('data', c => { b += c; }); req.on('end', () => { report = JSON.parse(b); res.setHeader('Access-Control-Allow-Origin', '*'); res.end('ok'); }); return; }
    if (req.url.startsWith('/headers')) { res.setHeader('Content-Type', 'application/json'); return res.end(JSON.stringify(req.headers)); }
    res.setHeader('Content-Type', 'text/html'); res.setHeader('Accept-CH', 'Sec-CH-UA-Platform-Version, Sec-CH-UA-Arch'); res.end(PAGE);
  });
  await new Promise(r => origin.listen(0, '127.0.0.1', r));
  const port = origin.address().port;
  const { startServer } = await import('../server/app.js');
  const { db } = await import('../server/db.js');
  const engine = await import('../server/browsers.js');
  const app = await startServer({ port: 0, staticDir: null });
  const api = async (method, route, body, status) => {
    const r = await fetch(app.url + '/api/v1' + route, { method, body: body && JSON.stringify(body), signal: AbortSignal.timeout(90_000), headers: { Authorization: 'Bearer ' + process.env.PM_API_TOKEN, 'Content-Type': 'application/json' } });
    const d = await r.json().catch(() => null);
    assert.equal(r.status, status, `${method} ${route}: ${JSON.stringify(d)}`);
    return d;
  };
  const visit = async profileId => {
    report = null;
    await api('POST', `/profiles/${profileId}/launch`, { url: `http://127.0.0.1:${port}/p?report=${port}` }, 200);
    const deadline = Date.now() + 120_000;
    while (!report && Date.now() < deadline) await new Promise(r => setTimeout(r, 1000));
    await api('POST', `/profiles/${profileId}/stop`, null, 200);
    assert.ok(report, 'the probe page reported');
    assert.ok(!report.watchdog, 'the probe hit its watchdog: ' + JSON.stringify(report));
    return report;
  };
  try {
    const off = (await api('POST', '/profiles', { name: 'lies off', advancedSettings: { runtime: 'azwah-native' } }, 201)).id;
    const on = (await api('POST', '/profiles', { name: 'lies on', advancedSettings: { runtime: 'azwah-native',
      experimental: { canvasReadback: 'prototype', hardwareIdentity: 'prototype', ...(AUDIO_SCREEN && { audioReadback: 'prototype' }) } } }, 201)).id;
    const ctl = await visit(off);
    console.log('# lies, protection off ' + JSON.stringify(ctl));
    const prot = await visit(on);
    console.log('# lies, protection on ' + JSON.stringify(prot));
    const problems = [];
    const check = (ok, message) => { if (!ok) problems.push(message); };

    // 1. Native-ness (judged against the control: anything the stock browser already shows is not blamed on protection).
    for (const [name, state] of Object.entries(prot.native)) check(state === 'native' || state === 'missing' || ctl.native[name] === state, `${name} does not look native: ${state}`);
    check(JSON.stringify(prot.ownNavigatorProps) === JSON.stringify(ctl.ownNavigatorProps), `navigator own properties differ from stock: ${JSON.stringify(prot.ownNavigatorProps)}`);
    check(JSON.stringify(prot.ownScreenProps) === JSON.stringify(ctl.ownScreenProps), `screen own properties differ from stock: ${JSON.stringify(prot.ownScreenProps)}`);
    // 2. Self-consistency: the protected profile behaves like the control on every consistency question.
    check(prot.canvas.sameImageDataTwice && prot.canvas.sameDataUrlTwice && prot.canvas.freshCanvasSameDataUrl, `canvas readbacks are not repeatable: ${JSON.stringify(prot.canvas)}`);
    check(prot.canvas.imageDataEqualsDecodedDataUrl === ctl.canvas.imageDataEqualsDecodedDataUrl, `toDataURL and getImageData disagree differently from stock: ${JSON.stringify(prot.canvas)} vs ${JSON.stringify(ctl.canvas)}`);
    check(prot.webgl && !prot.webgl.error && prot.webgl.stableReadback === true, `WebGL readback is not stable: ${JSON.stringify(prot.webgl)}`);
    check(prot.audio && prot.audio.stable === true, `audio is not stable: ${JSON.stringify(prot.audio)}`);
    // 3. HTTP versus JavaScript.
    const h = prot.http;
    check(h.headerUserAgent === h.jsUserAgent, `User-Agent header differs from navigator.userAgent: ${h.headerUserAgent} / ${h.jsUserAgent}`);
    check(String(h.headerLanguage || '').split(',')[0].trim().split(';')[0] === h.jsLanguages[0], `Accept-Language ${h.headerLanguage} vs navigator.languages ${h.jsLanguages}`);
    const headerBrands = Object.fromEntries([...String(h.headerSecChUa || '').matchAll(/"([^"]+)";v="(\d+)"/g)].map(m => [m[1], m[2]]));
    const jsBrands = Object.fromEntries((h.jsBrands || []).map(x => x.split(';v=')).map(([b, v]) => [b, v]));
    check(JSON.stringify(headerBrands) === JSON.stringify(jsBrands), `sec-ch-ua brands ${JSON.stringify(headerBrands)} vs userAgentData.brands ${JSON.stringify(jsBrands)}`);
    check(h.headerSecChUaPlatform === `"${h.jsPlatform}"`, `sec-ch-ua-platform ${h.headerSecChUaPlatform} vs ${h.jsPlatform}`);
    // 4. Cross-property sense.
    const c = prot.cross;
    check(/Windows NT 10\.0; Win64; x64/.test(c.ua) && c.platform === 'Win32' && c.uaDataPlatform === 'Windows', `platform story: ${c.ua} / ${c.platform} / ${c.uaDataPlatform}`);
    check(c.uaDataMobile === false && c.touch === ctl.cross.touch, `mobile/touch: ${c.uaDataMobile}/${c.touch} (control ${ctl.cross.touch})`);
    check(c.architecture === 'x86' && c.bitness === '64', `architecture ${c.architecture}/${c.bitness}`);
    check(c.webdriver === false, `navigator.webdriver is ${c.webdriver}`);
    const uaMajor = /Chrome\/(\d+)/.exec(c.ua)?.[1];
    check(!uaMajor || jsBrands['Chromium'] === uaMajor || jsBrands['Google Chrome'] === uaMajor, `UA major ${uaMajor} vs brands ${JSON.stringify(jsBrands)}`);
    check(c.platformVersion && Number(String(c.platformVersion).split('.')[0]) >= 10, `platformVersion ${c.platformVersion}`);
    const s = c.screen;
    check(s.availWidth <= s.width && s.availHeight <= s.height && s.innerWidth <= s.width && s.innerHeight <= s.height && s.outerWidth <= s.width && s.outerHeight <= s.height, `window larger than the screen: ${JSON.stringify(s)}`);
    check(s.dpr >= 1 && s.dpr <= 3 && s.colorDepth === 24, `dpr/colorDepth: ${s.dpr}/${s.colorDepth}`);
    check(-offsetFor(c.timezone) === c.offsetMinutes, `timezone ${c.timezone} implies offset ${-offsetFor(c.timezone)} but Date reports ${c.offsetMinutes}`);
    check(c.language === prot.http.jsLanguages[0], `navigator.language ${c.language} vs languages ${prot.http.jsLanguages}`);
    check(c.plugins === ctl.cross.plugins && c.pdfViewer === ctl.cross.pdfViewer, `plugins/pdfViewer differ from stock: ${c.plugins}/${c.pdfViewer} vs ${ctl.cross.plugins}/${ctl.cross.pdfViewer}`);
    check(c.cores >= 2 && c.cores <= 32 && [2, 4, 6, 8, 12, 16, 20, 24, 32].includes(c.cores) && (c.memory === null || [4, 8].includes(c.memory)), `cores/memory not a plausible desktop: ${c.cores}/${c.memory}`);
    check(prot.webgl.renderer && /ANGLE \((NVIDIA|Intel|AMD)/.test(prot.webgl.renderer) && /Direct3D11/.test(prot.webgl.renderer), `WebGL renderer is not a Windows ANGLE string: ${prot.webgl.renderer}`);
    console.log('# lies problems: ' + JSON.stringify(problems));
    assert.deepEqual(problems, [], 'a detector would flag: ' + problems.join(' | '));
    console.log('# AZWAH_LIES_LIVE pass');
  } finally {
    for (const id of engine.runningIds()) await engine.stop(id).catch(() => {});
    await app.close();
    origin.close();
    db.close();
    fs.rmSync(directory, { force: true, recursive: true, maxRetries: 8, retryDelay: 500 });
  }
});
