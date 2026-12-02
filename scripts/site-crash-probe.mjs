// Visits real websites with AZWAH Chromium and every protection switch a profile gets, and reports renderer crashes
// with the browser's own log (a CHECK failure prints "Check failed" with its source line). For each crashing site it
// then retries with one protection group removed at a time, to show which group causes the crash.
// Usage: node scripts/site-crash-probe.mjs <chrome.exe> <out-dir>
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { nativeIdentityFor, nativeIdentityArgs, noiseSeedsFor } from '../server/browser-runtime/native-identity.js';

const [exe, outDir] = process.argv.slice(2);
fs.mkdirSync(outDir, { recursive: true });
const SITES = (process.env.SITES || [
  'https://admin.shopify.com/store/style-satin?ui_locales=en', 'https://accounts.shopify.com/lookup', 'https://www.shopify.com/',
  'https://www.google.com/', 'https://www.youtube.com/', 'https://www.facebook.com/', 'https://www.amazon.com/',
  'https://github.com/', 'https://x.com/', 'https://www.instagram.com/', 'https://www.reddit.com/', 'https://www.tiktok.com/',
  'https://www.ebay.com/', 'https://www.etsy.com/', 'https://www.paypal.com/', 'https://www.cloudflare.com/',
  'https://browserleaks.com/canvas', 'https://browserleaks.com/webgl', 'https://abrahamjuliot.github.io/creepjs/',
  'https://pixelscan.net/', 'https://fingerprint.com/demo/', 'https://www.browserscan.net/',
].join(' ')).split(' ').filter(Boolean);

const id = nativeIdentityFor('crash-probe-profile', 1);
const seeds = noiseSeedsFor('crash-probe-profile', 1);
const GROUPS = {
  canvas: [`--azwah-canvas-seed=${seeds.canvas}`],
  rects: [`--azwah-rects-seed=${seeds.rects}`],
  audio: [`--azwah-audio-seed=${seeds.audio}`],
  identity: nativeIdentityArgs(id, { screen: true, gpuFonts: true, clientHints: true, media: true, mediaSeed: seeds.media, batterySpeech: true }),
};
// Splits identity into its own switches too, so a crash inside it is pinned to one switch.
const switchName = a => a.replace(/^--/, '').split('=')[0];

let n = 0;
async function visit(url, args, label) {
  n += 1;
  const userDir = path.join(outDir, `ud-${n}`);
  const logFile = path.join(outDir, `log-${n}.txt`);
  const port = 9300 + n;
  const child = spawn(exe, [`--user-data-dir=${userDir}`, '--no-first-run', '--no-default-browser-check', '--enable-logging=stderr', '--v=0',
    `--remote-debugging-port=${port}`, ...(process.env.EXTRA_ARGS || '').split(' ').filter(Boolean), ...args, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const log = fs.createWriteStream(logFile);
  child.stderr.pipe(log);
  let browser;
  let crashed = false;
  let error = '';
  try {
    for (let i = 0; i < 60 && !browser; i += 1) {
      try { browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`); } catch { await new Promise(r => setTimeout(r, 500)); }
    }
    if (!browser) throw new Error('no CDP connection');
    const page = browser.contexts()[0].pages()[0] || await browser.contexts()[0].newPage();
    page.on('crash', () => { crashed = true; });
    await page.goto(url, { waitUntil: 'load', timeout: 45000 }).catch(e => { error = String(e.message).split('\n')[0]; });
    // Let the page run its scripts (fingerprinting, workers, canvas) after load.
    for (let i = 0; i < 15 && !crashed; i += 1) await new Promise(r => setTimeout(r, 1000));
    if (!crashed) await page.evaluate(() => 1).catch(e => { if (/crash/i.test(e.message)) crashed = true; });
  } catch (e) { error = e.message; }
  await browser?.close().catch(() => {});
  child.kill();
  await new Promise(r => setTimeout(r, 1000));
  log.end();
  const text = fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8') : '';
  const checks = [...new Set(text.split('\n').filter(l => /Check failed|FATAL|NOTREACHED|STATUS_BREAKPOINT|renderer.*crash/i.test(l)).map(l => l.trim().slice(0, 400)))];
  const result = { n, label, url, crashed, error, checks };
  console.log(JSON.stringify(result));
  fs.rmSync(userDir, { recursive: true, force: true });
  return result;
}

const all = Object.values(GROUPS).flat();
const results = [];
for (const url of SITES) results.push(await visit(url, [], 'unprotected'));
const protectedResults = [];
for (const url of SITES) protectedResults.push(await visit(url, all, 'all-protections'));
results.push(...protectedResults);
for (const r of protectedResults.filter(x => x.crashed)) {
  for (const [group, list] of Object.entries(GROUPS)) results.push(await visit(r.url, all.filter(a => !list.includes(a)), `without-${group}`));
  for (const a of GROUPS.identity) results.push(await visit(r.url, all.filter(x => x !== a), `without-${switchName(a)}`));
}
fs.writeFileSync(path.join(outDir, 'results.json'), JSON.stringify(results, null, 2));
const crashes = results.filter(r => r.crashed);
console.log(`SUMMARY visits=${results.length} crashes=${crashes.length} unprotectedCrashes=${results.filter(r => r.crashed && r.label === 'unprotected').length}`);
for (const c of crashes) console.log(`CRASH ${c.label} ${c.url} ${c.checks.join(' | ')}`);
