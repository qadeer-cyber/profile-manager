// Electron main process: runs the backend in-process on a random loopback port (protected by a
// per-session UI token) and opens the window. Users never deal with localhost, ports or npm.
import { isOwnerEdition, isUltimateEdition, isProvisionedOffice, productName } from '../server/office/edition.js';
import { officeUserDataPath, adoptLegacyData } from './office-upgrade.js';
import { app, BrowserWindow, safeStorage, ipcMain, shell, session, Menu, dialog, clipboard } from 'electron';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { applyPackagedFlag } from '../server/testflags.js';
import { durableShutdown } from '../server/shutdown.js';
import { classifyLaunch, writeSmokeRejection } from './smoke-gate.js';

import { adoptInstaller, cachedInstaller, downloadUpdate } from './update-download.js';
import { markHealthy, noteStart, recordInstall, rollbackInfo, takeReport } from './update-journal.js';
import { launchUpdateHelper } from './update-install.js';
import { createUpdateChecker } from './release-updates.js';
import { loopbackUpdateTransport } from './update-test-transport.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const SMOKE = process.env.PM_SMOKE === '1';
let updateSmoke = null;
let updateStartup = async () => false;
let updateHealthy = () => {};
// Overwrite any inherited value before the backend is loaded (dynamic import in startBackend).
applyPackagedFlag(process.env, app.isPackaged);
const packageMetadata = JSON.parse(fs.readFileSync(path.join(app.getAppPath(), 'package.json'), 'utf8'));
if (app.isPackaged && packageMetadata.azwahChromiumRuntime === 'stable-chrome') process.env.AZWAH_STABLE_CHROME_EDITION = '1';

if (!SMOKE && !app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }

// User data follows the package name: %APPDATA%\profile-manager on Windows.
// Do not point this at "Profile Manager"; v0.4.0 already stores profiles under profile-manager.
app.setPath('userData', isUltimateEdition ? path.join(app.getPath('appData'),'azwah-multi-browser-ultimate') : isOwnerEdition ? path.join(app.getPath('appData'),'azwah-multi-browser-owner') : isProvisionedOffice ? path.join(app.getPath('appData'),'azwah-multi-browser-office') : officeUserDataPath(app.getPath('appData')));
if (process.env.PM_USER_DATA) app.setPath('userData', process.env.PM_USER_DATA);
if (!isOwnerEdition && !isUltimateEdition && !isProvisionedOffice) adoptLegacyData(app.getPath('userData'));
app.setName(productName);
if (isProvisionedOffice) process.env.AZWAH_OFFICE_ENFORCE = '1';
else delete process.env.AZWAH_OFFICE_ENFORCE;
process.env.AZWAH_OFFICE_PACKAGED = app.isPackaged ? '1' : '0';
let userData = app.getPath('userData');
process.env.PM_DATA_DIR = path.join(userData, 'data');
// Browser location, in priority order:
//  1. PM_BROWSERS_PATH (tests/overrides)
//  2. offline build: Chromium bundled in <resources>/browsers (dist:win:offline), used if it contains an install
//  3. packaged default: downloaded on first run into <userData>/browsers (see README)
//  4. dev: Playwright's default cache
const bundledBrowsers = app.isPackaged ? path.join(process.resourcesPath, 'browsers') : null;
const hasBundled = !!bundledBrowsers && fs.existsSync(bundledBrowsers) && fs.readdirSync(bundledBrowsers).some(d => /^chromium-\d+$/.test(d));
if (process.env.PM_BROWSERS_PATH) process.env.PLAYWRIGHT_BROWSERS_PATH = process.env.PM_BROWSERS_PATH;
else if (hasBundled) process.env.PLAYWRIGHT_BROWSERS_PATH = bundledBrowsers;
else if (app.isPackaged) process.env.PLAYWRIGHT_BROWSERS_PATH = path.join(userData, 'browsers');
process.env.PM_BROWSERS_BUNDLED = hasBundled ? '1' : '0';
process.env.PM_APP_VERSION = app.getVersion();

const uiToken = crypto.randomBytes(24).toString('hex');
let backend, win, quitStarted = false;
// Crash/diagnostic log: <userData>/logs/main.log (rotated at 1 MB).
const logDir = path.join(userData, 'logs'); fs.mkdirSync(logDir, { recursive: true });
const logFile = path.join(logDir, 'main.log');
try { if (fs.statSync(logFile).size > 1 << 20) fs.renameSync(logFile, logFile + '.1'); } catch {}
const fileLog = (lvl, a) => { try { fs.appendFileSync(logFile, `${new Date().toISOString()} ${lvl} ${a.map(x => x instanceof Error ? x.stack : typeof x === 'string' ? x : JSON.stringify(x)).join(' ')}\n`); } catch {} };
const log = (...a) => { console.log('[main]', ...a); fileLog('INFO', a); };
const logErr = (...a) => { console.error('[main]', ...a); fileLog('ERROR', a); };
process.on('uncaughtException', e => logErr('uncaughtException', e));
process.on('unhandledRejection', e => logErr('unhandledRejection', e));

function configureSecrets(secrets) {
  // safeStorage uses DPAPI on Windows, Keychain on macOS, libsecret/kwallet on Linux.
  let usable = safeStorage.isEncryptionAvailable(), reason = '';
  if (usable && process.platform === 'linux') {
    const backendName = safeStorage.getSelectedStorageBackend?.();
    if (!backendName || ['basic_text', 'unknown'].includes(backendName)) { usable = false; reason = `no OS keyring (backend: ${backendName})`; }
  }
  if (usable) {
    secrets.setExternalCipher({ name: 'electron-safeStorage', encrypt: s => safeStorage.encryptString(s), decrypt: b => safeStorage.decryptString(b) });
  } else {
    const w = `OS secure storage unavailable${reason ? ' (' + reason + ')' : ''}; using AES-256-GCM with a key file in the data folder.`;
    secrets.setEncryptionWarning(w); console.warn('[main] WARNING:', w);
  }
}

async function startBackend() {
  if (isUltimateEdition) {
    const { setDesktopBridge } = await import('../server/ultimate-admin.js');
    setDesktopBridge({
      resourcesPath: process.resourcesPath,
      chooseDirectory: async () => { const result = await dialog.showOpenDialog(win, {properties: ['openDirectory']}); return result.canceled ? null : result.filePaths[0]; },
      chooseSaveFile: async defaultPath => { const result = await dialog.showSaveDialog(win, {defaultPath}); return result.canceled ? null : result.filePath; },
      chooseRestoreFile: async () => { const result = await dialog.showOpenDialog(win, {properties: ['openFile'], filters: [{name: 'Encrypted vault', extensions: ['vault']}]}); return result.canceled ? null : result.filePaths[0]; },
    });
    process.env.AZWAH_ADMIN_VAULT = path.join(userData, 'organization.vault');
  }
  const secrets = await import('../server/secrets.js');
  configureSecrets(secrets);
  const { startServer } = await import('../server/app.js');
  backend = await startServer({ port: 0, host: '127.0.0.1', uiToken, staticDir: path.join(app.getAppPath(), 'web', 'dist') });
  log(`backend on ${backend.url}; data in ${process.env.PM_DATA_DIR}; re-encrypted ${backend.reencrypted} secret(s)`);
  backend.events.on('event', e => { if (win && !win.isDestroyed()) win.webContents.send('pm:event', e); });
  // If the in-process HTTP server dies unexpectedly, restart it and point the window at the new URL.
  const srv = backend.server, mine = () => !quitStarted && backend?.server === srv;
  srv.on('close', () => { if (mine()) restartBackend('server closed unexpectedly'); });
  srv.on('error', e => { logErr('backend server error', e); if (mine()) restartBackend(e.message); });
}
let restarts = 0;
async function restartBackend(reason) {
  if (quitStarted || ++restarts > 3) { logErr(`backend down (${reason}); not restarting (attempt ${restarts})`); return; }
  logErr(`backend down (${reason}); restarting (attempt ${restarts})`);
  const old = backend; backend = null;
  try { await old?.close(); } catch {}
  try { await startBackend(); if (win && !win.isDestroyed()) win.loadURL(backend.url); } catch (e) { logErr('backend restart failed', e); }
}

function createWindow() {
  win = new BrowserWindow({
    width: 1280, height: 800, minWidth: 960, minHeight: 600, show: !SMOKE || process.env.PM_SMOKE_SHOW === '1',
    title: productName, backgroundColor: '#f5f6f8',
    webPreferences: { preload: path.join(here, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true },
  });
  const origin = new URL(backend.url).origin;
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (new URL(url).origin !== origin) e.preventDefault(); });
  // Renderer crash: log and reload (max 3 times per minute, then show an error box).
  let crashes = [];
  win.webContents.on('render-process-gone', (e, d) => {
    logErr('render-process-gone', d);
    if (quitStarted || d.reason === 'clean-exit') return;
    crashes = crashes.filter(t => Date.now() - t < 60000).concat(Date.now());
    if (crashes.length <= 3 && backend) win.loadURL(backend.url);
    else dialog.showErrorBox('Azwah Multi Browser', `The window crashed repeatedly (${d.reason}). Details: ${logFile}`);
  });
  win.webContents.on('unresponsive', () => logErr('renderer unresponsive'));
  // UI zoom: the whole window renders at the saved factor (default 1.0). Re-applied on every load because a
  // reload resets the zoom. Ctrl/Cmd with +, - or 0 adjusts it, like a browser tab.
  win.webContents.on('did-finish-load', () => { try { win.webContents.setZoomFactor(readUiZoom()); } catch {} });
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || !(input.control || input.meta)) return;
    let next = null;
    if (input.key === '=' || input.key === '+') next = readUiZoom() + 0.1;
    else if (input.key === '-' || input.key === '_') next = readUiZoom() - 0.1;
    else if (input.key === '0') next = 1;
    if (next === null) return;
    event.preventDefault();
    const z = writeUiZoom(next);
    try { win.webContents.setZoomFactor(z); } catch {}
  });
  win.loadURL(backend.url);
  return win;
}

const UI_PREFS = () => path.join(userData, 'ui-prefs.json');
const clampZoom = z => Math.min(1.5, Math.max(0.5, Math.round(z * 20) / 20));
function readUiZoom() {
  try { const z = Number(JSON.parse(fs.readFileSync(UI_PREFS(), 'utf8')).zoom); return clampZoom(Number.isFinite(z) ? z : 1); } catch { return 1; }
}
function writeUiZoom(z) {
  const zoom = clampZoom(Number(z) || 1);
  try { const prev = (() => { try { return JSON.parse(fs.readFileSync(UI_PREFS(), 'utf8')); } catch { return {}; } })();
    fs.writeFileSync(UI_PREFS(), JSON.stringify({ ...prev, zoom })); } catch {}
  return zoom;
}

ipcMain.on('pm:get-ui-token', e => { e.returnValue = uiToken; });
ipcMain.handle('pm:ui-zoom-get', () => readUiZoom());
ipcMain.handle('pm:ui-zoom-set', (_e, value) => { const z = writeUiZoom(value); try { win?.webContents.setZoomFactor(z); } catch {} return z; });
ipcMain.handle('pm:open-data-dir', () => shell.openPath(process.env.PM_DATA_DIR));
// Copy only this device's identity. Renderer callers cannot supply clipboard contents.
ipcMain.handle('pm:copy-device-code', async event => {
  if (isOwnerEdition || !win || event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame || !backend || new URL(event.senderFrame.url).origin !== new URL(backend.url).origin) {
    throw Error('Device identity clipboard access denied');
  }
  const { deviceIdentity } = await import('../server/office/device.js');
  clipboard.writeText(deviceIdentity());
});
ipcMain.handle('pm:app-info', () => ({ product: productName, edition: isUltimateEdition ? 'Ultimate' : isOwnerEdition ? 'Owner / Personal' : 'Office', version: app.getVersion(), userData, packaged: app.isPackaged, bundledBrowsers: hasBundled, logFile }));

// Hands a verified installer to the detached helper (electron/update-install.js) and quits AZWAH; the helper installs it silently over
// this installation once this process has exited. Installer CI smoke passes relaunch:false so the updated app is not started twice.
function startUpdateInstall({ file, sha256, size, relaunch = true }) {
  const helperPid = launchUpdateHelper({ file, sha256, size, relaunch, installDir: path.dirname(process.execPath), log: path.join(userData, 'update-install.log') });
  app.quit();
  return { started: true, helperPid };
}
app.on('child-process-gone', (e, d) => logErr('child-process-gone', d)); // GPU/utility crashes (profile browsers are not Electron children)
if (app.isPackaged && process.platform === 'win32' && packageMetadata.azwahChromiumRuntime === 'stable-chrome') {
  const version = app.getVersion();
  // Milestone D CI only: both PM_SMOKE=1 and a loopback origin are required before the update
  // code talks to a local release fixture instead of GitHub. Validation is unchanged either way.
  const testTransport = SMOKE && process.env.PM_SMOKE_UPDATE_ORIGIN ? loopbackUpdateTransport(process.env.PM_SMOKE_UPDATE_ORIGIN) : null;
  const checker = createUpdateChecker({ version, channel: version.includes('-beta.') ? 'beta' : 'stable', ...(testTransport ? { fetchRelease: testTransport } : {}) });
  updateSmoke = { checker, transport: testTransport, version };
  function authorizeUpdateRequest(event) {
    if (!win || !backend || event.sender !== win.webContents ||
        event.senderFrame !== win.webContents.mainFrame ||
        new URL(event.senderFrame.url).origin !== new URL(backend.url).origin) {
      throw new Error('Unauthorized update request.');
    }
  }
  let transfer = null;
  let controller = null;
  let verifiedFile = null;
  const cacheDir = () => path.join(userData, 'update-cache');
  const prefsFile = () => path.join(userData, 'update-prefs.json');
  const readPrefs = () => { try { return { autoDownload: true, ...JSON.parse(fs.readFileSync(prefsFile(), 'utf8')) }; } catch { return { autoDownload: true }; } };
  // Speed over the last ~8 seconds of samples, and the time left at that speed.
  let samples = [];
  const noteProgress = received => {
    const now = Date.now();
    samples = samples.filter(([t]) => now - t < 8000).concat([[now, received]]);
    const [t0, r0] = samples[0];
    const speed = now - t0 >= 1000 ? Math.max(0, Math.round((received - r0) * 1000 / (now - t0))) : transfer.speed ?? null;
    transfer = { ...transfer, received, speed, retry: null, etaSeconds: speed ? Math.round((transfer.size - received) / speed) : null };
  };
  async function startDownload() {
    const { latest, status } = checker.status();
    if (quitStarted || controller || status !== 'available') return;
    if (transfer?.status === 'verified' && transfer.version === latest.version) return;
    controller = new AbortController();
    verifiedFile = null;
    samples = [];
    transfer = { status: 'downloading', version: latest.version, size: latest.size, received: 0, speed: null, etaSeconds: null, retry: null };
    try {
      verifiedFile = await downloadUpdate(latest, {
        cacheDir: cacheDir(), currentVersion: app.getVersion(), signal: controller.signal, progress: noteProgress,
        onRetry: ({ attempt, received }) => { transfer = { ...transfer, received, speed: null, etaSeconds: null, retry: attempt }; },
        ...(testTransport ? { fetchAsset: testTransport } : {}),
      });
      transfer = { ...transfer, status: 'verified', sha256: latest.sha256, received: latest.size, speed: null, etaSeconds: 0, retry: null };
    } catch {
      transfer = { ...transfer, status: controller.signal.aborted ? 'cancelled' : 'failed', speed: null, etaSeconds: null };
    } finally {
      controller = null;
    }
  }
  // Background download after a check finds a newer version (unless turned off in Settings). Install still needs one click.
  async function checkAndMaybeDownload() {
    const state = await checker.check();
    if (state.status === 'available' && readPrefs().autoDownload && transfer?.status !== 'cancelled') void startDownload();
    if (state.installed && !SMOKE) void adoptOwnInstaller(state.installed);
    return state;
  }
  // Keeps a verified copy of the installer that installed this version, so the first update can already be a delta.
  let adopting = false;
  async function adoptOwnInstaller(release) {
    if (adopting) return;
    adopting = true;
    try {
      const candidates = [];
      try { candidates.push(fs.readFileSync(path.join(path.dirname(process.execPath), 'installer-source.txt'), 'utf16le').replace(/^﻿/, '').trim()); } catch {}
      try {
        for (const name of fs.readdirSync(os.tmpdir())) if (name.startsWith('azwah-update-')) candidates.push(path.join(os.tmpdir(), name, 'Azwah-Setup-x64.exe'));
      } catch {}
      const result = await adoptInstaller({ cacheDir: cacheDir(), version: app.getVersion(), release, candidates: candidates.filter(Boolean) });
      if (result === 'adopted') log('update cache: kept a verified copy of this version\'s installer for delta updates');
    } catch (error) { logErr('update cache', error); }
  }
  async function schemaNow() {
    try { const { db } = await import('../server/db.js'); const { currentVersion } = await import('../server/migrations.js'); return currentVersion(db); } catch { return null; }
  }
  ipcMain.handle('pm:update-status', event => {
    authorizeUpdateRequest(event);
    return { ...checker.status(), transfer, autoDownload: readPrefs().autoDownload };
  });
  ipcMain.handle('pm:update-download', event => { authorizeUpdateRequest(event); return startDownload(); });
  ipcMain.handle('pm:update-auto', (event, value) => {
    authorizeUpdateRequest(event);
    fs.writeFileSync(prefsFile(), JSON.stringify({ ...readPrefs(), autoDownload: value === true }));
    return readPrefs().autoDownload;
  });
  // One click: asks once in a native dialog (naming how many profiles are running), records which profiles were running so
  // the new version can offer to start them again, then quits AZWAH and installs the verified installer silently.
  ipcMain.handle('pm:update-install', async event => {
    authorizeUpdateRequest(event);
    if (!verifiedFile || transfer?.status !== 'verified' || quitStarted) return { started: false, reason: 'not-ready' };
    let runningIds = [];
    try { runningIds = (await import('../server/browsers.js')).runningIds(); } catch {}
    const running = runningIds.length;
    const { response } = await dialog.showMessageBox(win, {
      type: 'question', title: 'Install AZWAH update', message: `Install version ${transfer.version} and restart AZWAH?`,
      detail: (running ? `${running} profile${running === 1 ? ' is' : 's are'} running. ${running === 1 ? 'It' : 'They'} will be closed normally (logins and tabs are saved), and after the update AZWAH offers to start ${running === 1 ? 'it' : 'them'} again.\n\n` : '')
        + 'The update installs without further prompts and AZWAH starts again. Your profiles and data are kept; a copy of the database is saved before it is upgraded. The installer is unsigned, so Windows may show a trust prompt.',
      buttons: ['Cancel', 'Install and restart'], defaultId: 0, cancelId: 0,
    });
    if (response !== 1 || !verifiedFile || transfer?.status !== 'verified') return { started: false, reason: 'cancelled' };
    try {
      recordInstall(userData, { from: app.getVersion(), to: transfer.version, runningIds, schema: await schemaNow(),
        previous: await cachedInstaller(cacheDir(), app.getVersion()) });
    } catch (error) { logErr('update journal', error); }
    return startUpdateInstall({ file: verifiedFile, sha256: transfer.sha256, size: transfer.size });
  });
  ipcMain.handle('pm:update-cancel', event => { authorizeUpdateRequest(event); controller?.abort(); });
  ipcMain.handle('pm:update-reveal', async event => {
    authorizeUpdateRequest(event);
    if (!verifiedFile || transfer?.status !== 'verified') return;
    const file = verifiedFile;
    const { response } = await dialog.showMessageBox(win, {
      type: 'warning', title: 'AZWAH update', message: 'Show the downloaded installer?',
      detail: 'The file matched the official release checksum. Publisher signature has not been verified. Stop your profiles and quit AZWAH normally before running it. Windows installation prompts still apply.',
      buttons: ['Cancel', 'Show in folder'], defaultId: 0, cancelId: 0,
    });
    if (response === 1 && file === verifiedFile) shell.showItemInFolder(file);
  });
  // "Updated from X to Y" once after an update, with the profiles that were running then.
  ipcMain.handle('pm:update-report', event => { authorizeUpdateRequest(event); return takeReport(userData, app.getVersion()); });
  ipcMain.handle('pm:update-rollback-info', async event => { authorizeUpdateRequest(event); return rollbackInfo(userData, app.getVersion(), await schemaNow()); });
  ipcMain.handle('pm:update-rollback', async event => {
    authorizeUpdateRequest(event);
    const info = rollbackInfo(userData, app.getVersion(), await schemaNow());
    if (!info.available || quitStarted) return { started: false, reason: info.reason || 'not-available' };
    const { response } = await dialog.showMessageBox(win, {
      type: 'warning', title: 'Go back to the previous version', message: `Go back to AZWAH ${info.version}?`,
      detail: 'AZWAH closes (running profiles are closed normally), installs the previous version over this one and starts again. Profiles and data are kept: this version did not change the database.',
      buttons: ['Cancel', `Go back to ${info.version}`], defaultId: 0, cancelId: 0,
    });
    if (response !== 1) return { started: false, reason: 'cancelled' };
    return startRollback(info.version);
  });
  async function startRollback(version) {
    const previous = await cachedInstaller(cacheDir(), version);
    if (!previous) return { started: false, reason: 'installer-missing' };
    log(`going back to ${version}`);
    return startUpdateInstall({ file: previous.file, sha256: previous.sha256, size: previous.size });
  }
  // Before the backend starts: a version that keeps failing to start offers going back (only when the database is unchanged).
  updateStartup = async () => {
    let schema = null;
    try {
      const file = path.join(process.env.PM_DATA_DIR || path.join(userData, 'data'), 'profiles.db');
      if (fs.existsSync(file)) {
        const Database = (await import('better-sqlite3')).default;
        const probe = new Database(file, { readonly: true, fileMustExist: true });
        try { schema = probe.prepare('SELECT COALESCE(MAX(version), 0) v FROM schema_version').get().v; } finally { probe.close(); }
      }
    } catch {}
    const start = noteStart(userData, { version: app.getVersion(), schema });
    if (start.kind !== 'failing' || SMOKE) return false;
    const { response } = await dialog.showMessageBox({
      type: 'warning', title: 'AZWAH', message: `AZWAH ${app.getVersion()} did not start properly after the update.`,
      detail: `Go back to ${start.state.previous.version}? Profiles and data are kept: this version did not change the database.`,
      buttons: ['Try again', `Go back to ${start.state.previous.version}`], defaultId: 1, cancelId: 0, noLink: true,
    });
    if (response !== 1) return false;
    const result = await startRollback(start.state.previous.version);
    return !!result.started;
  };
  // Installer CI only (PM_SMOKE=1): puts a given previous-version installer in the update cache as the real install path does,
  // records the update journal, then runs the real "Go back" path without the dialog (relaunch off).
  updateSmoke.rollback = async (from, previousVersion) => {
    const { createHash } = await import('node:crypto');
    const bytes = fs.readFileSync(from);
    fs.mkdirSync(cacheDir(), { recursive: true });
    const file = path.join(cacheDir(), `Azwah-Setup-x64-${previousVersion}.exe`);
    fs.writeFileSync(file, bytes);
    const note = { version: previousVersion, sha256: createHash('sha256').update(bytes).digest('hex'), size: bytes.length };
    fs.writeFileSync(file + '.json', JSON.stringify(note));
    recordInstall(userData, { from: previousVersion, to: app.getVersion(), runningIds: [], schema: await schemaNow(), previous: { ...note, file } });
    const info = rollbackInfo(userData, app.getVersion(), await schemaNow());
    if (!info.available) return { info, started: false };
    const previous = await cachedInstaller(cacheDir(), info.version);
    return { info, ...startUpdateInstall({ file: previous.file, sha256: previous.sha256, size: previous.size, relaunch: false }) };
  };
  // Healthy: the window loaded and stayed up for a minute. Clears the failed-start count for this version.
  updateHealthy = () => setTimeout(() => { try { markHealthy(userData, app.getVersion()); } catch {} }, 60_000).unref?.();
  app.once('before-quit', () => controller?.abort());
  ipcMain.handle('pm:update-check', event => { authorizeUpdateRequest(event); return checkAndMaybeDownload(); });
  ipcMain.handle('pm:update-open', event => {
    authorizeUpdateRequest(event);
    const state = checker.status();
    if (state.status === 'available') return shell.openExternal(state.latest.url);
  });
  if (!SMOKE) {
    const startupCheck = setTimeout(() => void checkAndMaybeDownload(), 15000);
    const periodicCheck = setInterval(() => void checkAndMaybeDownload(), 6 * 60 * 60 * 1000);
    app.once('before-quit', () => { clearTimeout(startupCheck); clearInterval(periodicCheck); });
  }
}

app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
// First before-quit is one-shot: guard, cancel the default quit, then browser close,
// WAL checkpoint, and db.close. app.exit(0) only if every step succeeds.
app.on('before-quit', e => {
  if (quitStarted) return;
  quitStarted = true;
  e.preventDefault();
  (async () => {
    try {
      const { db } = await import('../server/db.js');
      await durableShutdown({
        closeBrowsers: async () => { if (backend) await backend.close(); },
        db,
        timeoutMs: 10000,
        log: logErr,
      });
      app.exit(0);
    } catch (err) {
      logErr(err);
      app.exit(1);
    }
  })();
});
app.on('window-all-closed', () => app.quit());

app.whenReady().then(async () => {
  // Phase is validated only inside offline smoke, and before the backend starts,
  // so a bad phase writes its result and exits before the harness can time out.
  // A normal launch leaves both gates unset and never enters this branch.
  if (process.env.PM_SMOKE === '1' && process.env.PM_SMOKE_OFFLINE === '1') {
    const decision = classifyLaunch(process.env);
    if (decision.mode === 'rejected') {
      log(decision.error);
      try { writeSmokeRejection(process.env, decision.body, fs.writeFileSync); }
      catch (err) { logErr('could not write smoke result', err); }
      app.exit(1);
      return;
    }
  }
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb) => cb(false));
  if (!SMOKE) Menu.setApplicationMenu(null);
  try {
    if (isUltimateEdition && !process.env.PM_USER_DATA) {
      const {prepareUltimateStartup} = await import('./ultimate-migration-startup.js');
      const selected = await prepareUltimateStartup({
        appData: app.getPath('appData'), ultimateDir:userData, platform:process.platform,
        encrypt:value=>safeStorage.encryptString(value),
        log:error=>logErr('legacy migration paused',error),
        showLogs:()=>shell.openPath(logDir),
        prompt:async detail=>{
          const {response}=await dialog.showMessageBox({
            type:'warning', title:'Legacy Owner migration paused',
            message:'Azwah Ultimate could not safely import legacy data.',
            detail:detail + '\\n\\nRetry after closing legacy Owner and its browsers, or start with a separate empty store. Legacy data, vaults, and any existing Ultimate store will be preserved.',
            buttons:['Retry migration','Start Fresh','Open diagnostics','Exit'],defaultId:0,cancelId:3,noLink:true,
          });
          return ['retry','fresh','logs','exit'][response];
        },
      });
      if (!selected) { app.quit(); return; }
      userData=selected;
      process.env.PM_DATA_DIR=path.join(userData,'data');
    }
    if (await updateStartup()) return;
    await startBackend();
  }
  catch (e) { logErr('backend failed to start', e); dialog.showErrorBox('Azwah Multi Browser could not start', `${e.message}\n\nLog: ${logFile}`); app.exit(1); return; }
  createWindow();
  win.webContents.once('did-finish-load', () => updateHealthy());
  if (SMOKE) runSmoke().catch(err => { console.error(err); fs.writeFileSync(process.env.PM_SMOKE_RESULT, JSON.stringify({ error: String(err.stack || err) })); app.quit(); });
});

// ---- smoke-test mode (used by test/electron-smoke.js under xvfb) ----
async function captureInstalledVisuals() {
  const directory = process.env.PM_SMOKE_VISUAL_DIR;
  fs.mkdirSync(directory, { recursive: true });
  const results = [];
  for (const [width, height] of [[1366, 768], [1600, 900], [1920, 1080]]) {
    win.setContentSize(width, height);
    for (const theme of ['light', 'dark']) {
      for (const destination of ['profiles', 'proxies', 'extensions', 'workspaces', 'cookie-robot',
        'license-admin', 'settings', 'diagnostics', 'dashboard', 'monitoring', 'templates', 'trash', 'backup']) {
        const result = await win.webContents.executeJavaScript(`(async () => {
          const theme = ${JSON.stringify(theme)};
          const button = document.querySelector('[aria-label="' + theme[0].toUpperCase() + theme.slice(1) + ' theme"]');
          if (!button) throw new Error('Theme controls unavailable');
          if (document.documentElement.dataset.theme !== theme) button.click();
          const destination = ${JSON.stringify(destination)};
          const nav = document.querySelector('[data-nav="' + destination + '"]');
          if (!nav) throw new Error('Missing navigation item: ' + destination);
          nav.click();
          const expectedPage = destination === 'backup' ? 'settings' : destination;
          for (let attempt = 0; attempt < 50; attempt++) {
            const page = document.querySelector('main[data-shot="' + expectedPage + '"]');
            const ready = destination === 'profiles' ? page?.querySelector('.profiles .col-run .run-btn') :
              destination === 'backup' ? page?.querySelector('#backup') : page?.querySelector('h1');
            if (ready && document.documentElement.dataset.theme === theme) break;
            await new Promise(resolve => setTimeout(resolve, 100));
          }
          const content = document.querySelector('.content');
          const sidebar = document.querySelector('.side');
          // The compact table puts Launch/Stop at the start of each row and the remaining row actions
          // behind the trailing menu button; both must sit fully inside the visible table.
          const launch = document.querySelector('.profiles .col-run .run-btn');
          const actions = document.querySelector('.profiles .col-actions [aria-haspopup="menu"]');
          const table = document.querySelector('.profiles')?.closest('.table-wrap');
          const inside = el => { const r = el?.getBoundingClientRect(), t = table?.getBoundingClientRect();
            return !!r && !!t && r.width > 0 && r.left >= t.left && r.right <= t.right; };
          return {
            destination, width: innerWidth, height: innerHeight, theme: document.documentElement.dataset.theme,
            ready: content?.dataset.shot === expectedPage && !!content?.querySelector(destination === 'backup' ? '#backup' : 'h1'),
            sidebar: !!sidebar?.querySelector('[data-nav=profiles]'),
            sidebarOverflow: sidebar ? sidebar.scrollWidth - sidebar.clientWidth : null,
            overflow: content ? content.scrollWidth - content.clientWidth : null,
            tableOverflow: table ? table.scrollWidth - table.clientWidth : null,
            launchVisible: inside(launch) && inside(actions),
          };
        })()`);
        results.push(result);
        const image = await win.webContents.capturePage();
        fs.writeFileSync(path.join(directory, `${destination}-${width}x${height}-${theme}.png`), image.toPNG());
        if (result.width !== width || result.height !== height || result.theme !== theme ||
            !result.ready || !result.sidebar || result.sidebarOverflow > 1 || result.overflow > 1 ||
            (destination === 'profiles' && (!result.launchVisible || result.tableOverflow > 1))) {
          fs.writeFileSync(path.join(directory, 'layout.json'), JSON.stringify(results, null, 2));
          throw new Error('Installed layout acceptance failed: ' + JSON.stringify(result));
        }
      }
    }
  }
  fs.writeFileSync(path.join(directory, 'layout.json'), JSON.stringify(results, null, 2));
}

// Installed update test: run the real checker and downloader once and record the outcome.
async function runUpdateSmoke() {
  const result = { installedVersion: app.getVersion(), updaterEnabled: !!updateSmoke, transport: !!updateSmoke?.transport };
  try {
    if (!updateSmoke?.transport) throw new Error('Update smoke needs the packaged stable-chrome build and PM_SMOKE_UPDATE_ORIGIN.');
    const state = await updateSmoke.checker.check();
    result.status = state.status;
    result.latest = state.latest && { version: state.latest.version, size: state.latest.size, sha256: state.latest.sha256 };
    if (state.status === 'available') {
      try {
        const file = await downloadUpdate(state.latest, { fetchAsset: updateSmoke.transport });
        result.download = { status: 'verified', file, sha256: state.latest.sha256 };
        // Installer CI: exercise the real one-click path (no dialog) after the result file is written below.
        if (process.env.PM_SMOKE_UPDATE_INSTALL === '1') result.installRequest = { file, sha256: state.latest.sha256, size: state.latest.size };
      } catch (error) {
        result.download = { status: 'failed', error: error.message };
      }
    }
  } catch (error) {
    result.error = error.message;
  }
  const installRequest = result.installRequest;
  delete result.installRequest;
  if (installRequest) {
    try { result.install = startUpdateInstall({ ...installRequest, relaunch: false }); }
    catch (error) { result.install = { started: false, error: error.message }; }
  }
  fs.writeFileSync(process.env.PM_SMOKE_RESULT, JSON.stringify(result, null, 2));
  if (!installRequest) app.quit();
}

async function runSmoke() {
  if (process.env.PM_SMOKE_UPDATE === '1') { await runUpdateSmoke(); return; }
  if (process.env.PM_SMOKE_ROLLBACK_FROM && process.env.PM_SMOKE_ROLLBACK_VERSION) {
    let result;
    try { result = updateSmoke?.rollback ? await updateSmoke.rollback(process.env.PM_SMOKE_ROLLBACK_FROM, process.env.PM_SMOKE_ROLLBACK_VERSION) : { error: 'no updater' }; }
    catch (error) { result = { error: error.message }; }
    fs.writeFileSync(process.env.PM_SMOKE_RESULT, JSON.stringify({ installedVersion: app.getVersion(), ...result }, null, 2));
    if (!result.started) app.quit();
    return;
  }
  // Literal in-app import. Both flags are required; a path is never taken from the environment.
  if (process.env.PM_SMOKE === '1' && process.env.PM_SMOKE_OFFLINE === '1') {
    const { runOfflineSmoke } = await import('./offline-smoke.js');
    await runOfflineSmoke({ backend, win, uiToken, userData, log });
    return;
  }
  const H = { 'Content-Type': 'application/json', 'X-UI-Token': uiToken };
  const call = (m, u, b) => fetch(backend.url + u, { method: m, headers: H, body: b && JSON.stringify(b) }).then(r => r.json().catch(() => null).then(d => ({ s: r.status, d })));
  const r = {};
  r.unauthorized = (await fetch(backend.url + '/api/profiles')).status;
  if (process.env.AZWAH_STABLE_CHROME_EDITION === '1') {
    const profile = await call('POST', '/api/profiles', { name: 'Stable installer smoke', advancedSettings: { runtime: 'stable-chrome' } });
    if (profile.s !== 201) throw new Error('Installed smoke profile creation failed: ' + JSON.stringify(profile));
    const endpoint = '/api/profiles/' + profile.d.id;
    const launch = await call('POST', endpoint + '/launch', { headless: false, url: 'about:blank' });
    if (launch.s !== 200 || !launch.d?.pid || launch.d?.cdp) throw new Error('Installed Chrome launch failed: ' + JSON.stringify(launch));
    const stopped = await call('POST', endpoint + '/stop');
    if (stopped.s !== 200) throw new Error('Installed Chrome stop failed: ' + JSON.stringify(stopped));
    // AZWAH Chromium (when this installation carries it): a plain new profile must default to it, start with the
    // sandbox on, verify startup through the patched browser's ready receipt, and stop.
    let azwahNative = null;
    const identity = (await call('GET', '/api/chromium-identity')).d;
    if (identity?.azwahNative) {
      const created = await call('POST', '/api/profiles', { name: 'AZWAH Chromium installer smoke' });
      if (created.s !== 201 || created.d?.advancedSettings?.runtime !== 'azwah-native') throw new Error('New profile did not default to AZWAH Chromium: ' + JSON.stringify(created));
      const nativeEndpoint = '/api/profiles/' + created.d.id;
      const started = await call('POST', nativeEndpoint + '/launch', { headless: false });
      if (started.s !== 200 || !started.d?.pid) throw new Error('AZWAH Chromium launch failed: ' + JSON.stringify(started));
      await new Promise(resolve => setTimeout(resolve, 3000));
      const running = (await call('GET', nativeEndpoint)).d?.running === true;
      const nativeStop = await call('POST', nativeEndpoint + '/stop');
      if (!running || nativeStop.s !== 200) throw new Error('AZWAH Chromium did not stay running or stop: ' + JSON.stringify({ running, nativeStop }));
      // A profile with the Standard protections (what the new-profile form applies by default) must launch on the installed
      // build, with the protections this build carries, and stop.
      const features = (await call('GET', '/api/protection-features')).d?.features || {};
      const standard = await call('POST', '/api/profiles', { name: 'AZWAH Chromium Standard smoke', advancedSettings: { runtime: 'azwah-native',
        experimental: { canvasReadback: 'prototype', hardwareIdentity: 'prototype', audioReadback: 'prototype' } } });
      if (standard.s !== 201 || standard.d?.advancedSettings?.experimental?.hardwareIdentity !== 'prototype') throw new Error('Standard protection profile was not created: ' + JSON.stringify(standard));
      const standardEndpoint = '/api/profiles/' + standard.d.id;
      const standardStarted = await call('POST', standardEndpoint + '/launch', { headless: false });
      if (standardStarted.s !== 200 || !standardStarted.d?.pid) throw new Error('Standard protection launch failed: ' + JSON.stringify(standardStarted));
      await new Promise(resolve => setTimeout(resolve, 3000));
      const standardRunning = (await call('GET', standardEndpoint)).d?.running === true;
      const standardStop = await call('POST', standardEndpoint + '/stop');
      if (!standardRunning || standardStop.s !== 200) throw new Error('Standard protection profile did not stay running or stop: ' + JSON.stringify({ standardRunning, standardStop }));
      azwahNative = { defaulted: true, pid: started.d.pid, running, stopped: true, standard: { running: standardRunning, stopped: true, features } };
    }
    if (process.env.PM_SMOKE_VISUAL_DIR) await captureInstalledVisuals();
    fs.writeFileSync(process.env.PM_SMOKE_RESULT, JSON.stringify({ chromeStable: true, pid: launch.d.pid, stopped: true, azwahNative, userData, version: app.getVersion() }));
    app.quit();
    return;
  }
  // First-run browser download (packaged builds start without Chromium)
  r.browserBefore = (await call('GET', '/api/browser')).d;
  if (!r.browserBefore.installed) {
    await call('POST', '/api/browser/install');
    for (let i = 0; i < 600; i++) { const b = (await call('GET', '/api/browser')).d; if (b.install.state !== 'running') { r.browserAfter = b; break; } await new Promise(res => setTimeout(res, 1000)); }
  }
  const p1 = await call('POST', '/api/profiles', { name: 'Shopping', tags: ['personal'], folder: 'Home', notes: 'Everyday browsing' });
  await call('POST', '/api/profiles', { name: 'Client — Acme', tags: ['work', 'client'], folder: 'Work', proxy: { type: 'socks5', host: '127.0.0.1', port: 1080, username: 'user', password: 'secret' } });
  await call('POST', '/api/profiles', { name: 'Research', tags: ['work'], folder: 'Work' });
  const launched = await call('POST', `/api/profiles/${p1.d.id}/launch`, { headless: true });
  r.launch = { status: launched.s, running: launched.d?.running, pid: launched.d?.pid ?? launched.d?.cdp?.pid, cdpExposed: !!launched.d?.cdp };
  r.diagnostics = (await call('GET', '/api/diagnostics')).d;
  const { default: Database } = await import('better-sqlite3');
  const db = new Database(path.join(process.env.PM_DATA_DIR, 'profiles.db'), { readonly: true });
  r.storedSecretPrefix = db.prepare("SELECT x.password FROM proxies x JOIN profiles p ON p.proxy_id = x.id WHERE p.name LIKE 'Client%'").get().password.match(/^(ss:v1:|enc:v1:)/)?.[0]; db.close();
  r.secretErrors = (await call('GET', '/api/profiles')).d.filter(p => p.secretError).length;
  if (win.webContents.isLoading()) await new Promise(res => win.webContents.once('did-finish-load', res));
  await new Promise(res => setTimeout(res, 2500));
  r.renderer = await win.webContents.executeJavaScript(`({ require: typeof require, process: typeof process, pmBridge: typeof window.pm, rows: document.querySelectorAll('tbody tr').length, title: document.title })`);
  r.webPreferences = { contextIsolation: win.webContents.getLastWebPreferences().contextIsolation, nodeIntegration: win.webContents.getLastWebPreferences().nodeIntegration, sandbox: win.webContents.getLastWebPreferences().sandbox };
  const shots = [['profiles', process.env.PM_SMOKE_SCREENSHOT]];
  for (const [page, file] of shots) { if (file) fs.writeFileSync(file, (await win.webContents.capturePage()).toPNG()); }
  for (const page of ['settings', 'diagnostics']) {
    await win.webContents.executeJavaScript(`document.querySelector('[data-nav="${page}"]').click()`);
    await new Promise(res => setTimeout(res, 800));
    if (process.env.PM_SMOKE_SCREENSHOT) fs.writeFileSync(process.env.PM_SMOKE_SCREENSHOT.replace(/\.png$/, `-${page}.png`), (await win.webContents.capturePage()).toPNG());
  }
  r.userData = userData; r.reencrypted = backend.reencrypted;
  fs.writeFileSync(process.env.PM_SMOKE_RESULT, JSON.stringify(r, null, 2));
  app.quit(); // exercises the safe-shutdown path
}
