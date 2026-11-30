// UI end-to-end: every page x viewport x theme must have no text leaving its box,
// no text-on-text overlap, no sideways scroll, readable hero text, and no console errors.
// Needs web/dist (npm run build) and Playwright Chromium; skips when either is missing.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { layoutProbe, heroTextContrast } from './_ui-layout-probe.mjs';

const require = createRequire(import.meta.url);
let chromium = null;
for (const m of ['playwright', 'playwright-core']) { try { chromium = require(m).chromium; break; } catch {} }
const built = fs.existsSync(path.resolve('web/dist/index.html'));
const skip = !chromium ? 'playwright not installed' : !built ? 'web/dist not built' : false;

const PAGES = ['profiles', 'proxies', 'extensions', 'workspaces', 'cookie-robot', 'diagnostics', 'settings', 'trash', 'dashboard', 'templates', 'monitoring', 'activation', 'license-admin'];
const SIZES = [[1266, 730], [1672, 941], [1024, 700]];
const TOKEN = 't';

test('UI layout e2e', { skip, timeout: 600000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-ui-e2e-'));
  const srv = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, PM_DATA_DIR: dir, PM_API_TOKEN: TOKEN, PORT: '0' } });
  let out = '';
  const url = await new Promise((res, rej) => { const t = setTimeout(() => rej(new Error('server did not start: ' + out)), 30000); srv.stdout.on('data', d => { out += d; const m = out.match(/on (http:\/\/[^\s]+)/); if (m) { clearTimeout(t); res(m[1]); } }); });
  const H = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + TOKEN };
  for (const [name, proxy] of [['Alpha', 0], ['Beta with a rather long profile name to test truncation', 1], ['Gamma', 1]])
    await fetch(url + '/api/v1/profiles', { method: 'POST', headers: H, body: JSON.stringify({ name, ...(proxy ? { proxy: { type: 'socks5', host: '200.203.12.9', port: 1080, username: 'u', password: 'p' } } : {}) }) });
  await fetch(url + '/api/v1/proxies', { method: 'POST', headers: H, body: JSON.stringify({ name: 'Proxy A', type: 'http', host: '10.0.0.1', port: 8080 }) });
  const failures = [];
  let browser = null;
  try {
    const exe = process.env.PM_CHROMIUM || ['/opt/pw-browsers/chromium'].find(f => fs.existsSync(f));
    browser = await chromium.launch(exe ? { executablePath: exe } : {});
    for (const theme of ['dark', 'light']) for (const [w, h] of SIZES) {
      const ctx = await browser.newContext({ viewport: { width: w, height: h }, colorScheme: theme });
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', e => errors.push('pageerror: ' + e.message));
      page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push('console: ' + m.text()); });
      await page.addInitScript(() => { window.pm = { desktop: true, appInfo: () => Promise.resolve({ edition: 'Ultimate' }) }; });
      await page.route('**/api/admin/status', r => r.fulfill({ json: { exists: true, unlocked: true } }));
      await page.route('**/api/admin/list', r => r.fulfill({ json: { organization: 'Azwah', publicKey: 'x', employees: [{ reference: 'Asif01', name: 'Asif', device: 'AZD1-' + 'a'.repeat(64) }], records: [], audit: [] } }));
      await page.goto(url + '/');
      await page.waitForSelector('[data-nav]', { timeout: 15000 });
      await page.evaluate(t => document.documentElement.setAttribute('data-theme', t), theme);
      for (const p of PAGES) {
        const nav = page.locator(`[data-nav=${p}]`).first();
        if (!(await nav.count())) continue;
        await nav.click();
        await page.waitForTimeout(400);
        const problems = await page.evaluate(layoutProbe);
        for (const pr of problems) failures.push(`${theme} ${w}x${h} ${p}: ${pr}`);
        if (p === 'profiles') for (const c of await heroTextContrast(page)) if (c.ratio < 4.5) failures.push(`${theme} ${w}x${h} hero ${c.selector} contrast ${c.ratio}`);
      }
      for (const e of errors) failures.push(`${theme} ${w}x${h} ${e}`);
      await ctx.close();
    }
  } finally { if (browser) await browser.close(); srv.kill(); }
  assert.deepEqual(failures, []);
});

test('Settings: update panel offers one-click install once the installer is verified', { skip, timeout: 120000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-ui-upd-'));
  const srv = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, PM_DATA_DIR: dir, PM_API_TOKEN: TOKEN, PORT: '0' } });
  let out = '';
  const url = await new Promise((res, rej) => { const t = setTimeout(() => rej(new Error('server did not start')), 30000); srv.stdout.on('data', d => { out += d; const m = out.match(/on (http:\/\/[^\s]+)/); if (m) { clearTimeout(t); res(m[1]); } }); });
  let browser = null;
  try {
    const exe = process.env.PM_CHROMIUM || ['/opt/pw-browsers/chromium'].find(f => fs.existsSync(f));
    browser = await chromium.launch(exe ? { executablePath: exe } : {});
    const page = await browser.newPage({ viewport: { width: 1266, height: 730 } });
    await page.addInitScript(() => {
      window.__installs = 0;
      const base = { status: 'available', version: '2.0.0-beta.2', channel: 'beta', checkedAt: Date.now(), latest: { version: '2.0.0-beta.3', publishedAt: new Date().toISOString(), size: 90 * 1048576, notes: 'Fixes' } };
      window.pm = { desktop: true, appInfo: () => Promise.resolve({ edition: 'Ultimate' }),
        updateStatus: () => Promise.resolve({ ...base, transfer: { status: 'verified', version: '2.0.0-beta.3', size: base.latest.size, received: base.latest.size, sha256: 'a'.repeat(64) } }),
        installUpdate: () => { window.__installs++; return Promise.resolve({ started: true }); } };
    });
    await page.goto(url + '/');
    await page.waitForSelector('[data-nav=settings]');
    await page.locator('[data-nav=settings]').first().click();
    const button = page.getByRole('button', { name: 'Install and restart' });
    await button.waitFor({ timeout: 10000 });
    assert.equal(await page.getByRole('button', { name: 'Download update' }).count(), 0);
    const problems = await page.evaluate(layoutProbe);
    assert.deepEqual(problems, []);
    await button.click();
    assert.equal(await page.evaluate(() => window.__installs), 1);
  } finally { if (browser) await browser.close(); srv.kill(); }
});
