import { lookupDbipNetwork } from './dbip-location.js';
import { deriveMacLabel, randomMacLabel } from './mac-label.js';
import { publicIp, resolveProxyLocation, EXIT_ENDPOINTS } from './proxy-location.js';
import { resolveWindowsChromeStable } from './browser-runtime/chrome-stable.js';
import { predictStableLaunchMode } from './browser-runtime/stable-launch-mode.js';
import { parseProxyLine } from './proxy-line.js';
import { pushWorkspaceSnapshot, pullWorkspaceSnapshot } from './workspace-sync-client.js';
import { installGeckoExtension, removeGeckoExtension } from './gecko-install.js';
import { createStreamedPortableBackup, createStreamedWorkspaceBackup, spoolBackupUpload, processStreamedBackup, interruptedBackupTransfers, cleanupInterruptedBackupTransfer } from './backup-stream.js';
import { pipeline as streamPipeline } from 'node:stream/promises';
import { COOKIE_EDITOR, cookieEditorStatus } from './office/cookie-editor.js';
import { encryptCookies, decryptCookies } from './office/cookie-transfer.js';
import { activationStatus, activateOffice, officeGate } from './office/activation.js';
import { isUltimateEdition } from './office/edition.js';
import { recoverDataOperationsAtStartup, recoveryDiagnostics, recoverOperation, assertProfileOperationAvailable } from './recovery-journal.js';
// Express app factory. Used by the CLI (server/index.js) and in-process by Electron (electron/main.js).
import express from 'express';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import http from 'http';
import https from 'https';
import dns from 'dns/promises';
import { SocksProxyAgent } from 'socks-proxy-agent';
import { HttpsProxyAgent } from 'https-proxy-agent';
import { chromium } from 'playwright';
import { db, userDataDir, DATA_DIR, migration, getSetting, setSetting, scrubDatabaseFile } from './db.js';
import { encrypt, decrypt, needsReencrypt, loadApiToken, encryptionStatus, setStrictPrefixes } from './secrets.js';
import * as engine from './browsers.js';
import { mountProfileDiagnostics, isProfileDiagnosticsRequest, diagnosticsHttpError, diagnosticsAuthorized } from './diagnostics.js';
import { currentVersion } from './migrations.js';
import { chromiumStatus, browsersRoot, isResourcesBrowsers } from './chromium.js';
import { executableCompatibility, installVerifiedChromiumWithBackup, interruptedInstallState, listInstallBackups } from './chromium-lifecycle.js';
import { fingerprintCapabilityReport } from './fingerprint-capabilities.js';
import { launchLimits, resourceLimitsSummary } from './launch-limits.js';
import { summarizeConsistency } from './fingerprint-summary.js';
import { buildMonitoringReport } from './monitoring-report.js';
import { computeParityCoverage } from './parity-scorecard.js';
import { geoIpCredentials, clearGeoIpCredentials, geoIpStatus, saveGeoIpCredentials } from './geoip-settings.js';
import { privacyEngineReport } from './privacy-engine-report.js';
import { advancedPrivacyScorecards } from './privacy-acceptance.js';
import { buildGoogleCompatReport } from './google-compat-report.js';
import { azwahNativeAvailable, azwahNativeFeatures } from './browser-runtime/azwah-native.js';
import { presetSettings, strictAvailability } from './protection-presets.js';
import { deviceSummaryFor } from './device-summary.js';
import { normalizeMacQuery } from './mac-label.js';
import { browserEngineArchitectureReport, browserUpdateManagerReport, browserEngineCapabilityMatrix, buildProfileConfigModel } from './browser-runtime/index.js';
import { buildEngineStockReport } from './engine-stock-report.js';
import { readWindowState } from './window-state.js';
import { rollbackBrowserSlot } from './browser-runtime/update-manager.js';
import { startWebDriverBridge, stopWebDriverBridge, webDriverBridgeReport } from './webdriver-bridge.js';
import { buildAttachDescriptor } from './automation-attach.js';
import { automationBrowserEnded, automationSessions, cancelAutomationSession, recoverAutomationSessions, startAutomationSession } from './automation-sessions.js';
import { firefoxSessionStatus, firefoxAutomationCommand } from './firefox-session-manager.js';
import { startGeckodriverBridge, stopGeckodriverBridge, geckodriverBridgeReport } from './geckodriver-bridge.js';
import {
  listWorkspaces, createWorkspace, updateWorkspace, deleteWorkspace, getWorkspace, assignProfileWorkspace,
  assertWorkspaceAccess, vaultStorageAvailable, exportWorkspaceBundle, bulkAssignProfilesToWorkspace, importWorkspaceBundle,
} from './workspaces.js';
import {
  listMembers, getMember, createMember, updateMember, deleteMember,
  rotateToken, revokeToken, setWorkspaceRole, syncPrincipals,
} from './team.js';
import {
  configureCookieRobot, createCookieRobotJob, getCookieRobotJob, listCookieRobotJobs, cancelCookieRobotJob, retryCookieRobotJob, cookieRobotReport,
} from './cookie-robot-jobs.js';
import { buildProfileConfigDocument, profileConfigJsonSchema, normalizeProfileConfigInput, profileConfigWarnings } from './profile-config-engine.js';
import {
  createQuickProfile, softDeleteProfile, listTrash, restoreFromTrash, purgeFromTrash, convertQuickToRegular,
  createTemplateFromProfile, listTemplates, applyTemplate, deleteTemplate, resumeIncompletePurges,
} from './profile-lifecycle.js';
import { startProcessSnapshotSampler } from './process-snapshot.js';
import { startProxyHealthSampler, HEALTH_INTERVALS } from './proxy-health.js';
import { DEFAULT_BROWSER_SETTINGS, validateBrowserSettings } from './browser-settings.js';
import { normalizeAdvancedSettings, validateAdvancedSettings } from './advanced-settings.js';
import { buildUserAgent } from './advanced-launch.js';
import { chromiumIdentity } from './chromium-identity.js';
import { DEFAULT_WEBRTC_SETTINGS, validateWebRtcSettings } from './webrtc-policy.js';
import { clearProfileCookies, cookiesFromContext, importProfileCookies, readProfileCookies, validateClearSelection, validateCookies } from './cookies.js';
import { usesChromeStableCookieStore, writeCookiesWithChromeStable } from './browser-runtime/stable-cookies.js';
import { readGeckoProfileCookies, exportGeckoCookiesPayload } from './gecko-cookies.js';
import { geckoUserDataDir } from './browser-runtime/firefox-launch.js';
import {
  assertProfileStoppedForDiskExport, exportStoppedProfileBookmarks, exportStoppedProfileHistory,
} from './profile-browser-export.js';
import { importBookmarksIntoProfile, bookmarksToNetscapeHtml, LIMITS as BOOKMARK_LIMITS } from './bookmark-import.js';
import { focusRunningBrowserSession, locateRunningBrowserSession } from './browser-window-actions.js';
import {
  adbAdapterReport, adbDiagnostics, connectAdbTarget, disconnectAdbTarget, getAdbDeviceInfo,
  getSelectedAdbSerial, listAdbDevices, setSelectedAdbSerial,
} from './adb-adapter.js';
import {
  cancelHumanInput, getHumanInputStatus, humanInputReport, typeHumanTextForProfile,
} from './human-input.js';
import {
  geckoExtensionReport, importUnpackedGeckoExtension, importXpiGeckoExtension, listGeckoExtensions,
  readGeckoProfileExtensions, setGeckoProfileExtensionEnabled,
} from './gecko-extensions.js';
import { automationDriversReport, installAutomationDrivers } from './automation-drivers.js';
import { readSavedTabs } from './tab-restore.js';
import { createBackup, createEncryptedBackup, createProfileBackup, inspectBackup, restoreBackup } from './backup.js';
import { boundedConcurrency, mapPool, profilesFromCsv, cleanProxyLines, formatBulkName, proxyDuplicateKey } from './bulk.js';
import { dashboardStats } from './dashboard.js';
import { createView, deleteView, listViews, queryProfiles, updateView } from './profile-table.js';
import { reapProfileProcesses } from './profile-reaper.js';
import { SAVED_MAC_LABEL_SQL } from './migrations.js';
import { createProfileFolder, deleteProfileFolder, listProfileFolders, moveProfileFolder } from './profile-folders.js';
import { cleanupStorage, inspectStorage } from './storage.js';
import { appendJobItem, createJob, finishJob, getJob, listJobs } from './jobs.js';
import { runBatch } from './batch.js';
import { buildEndpoint, createAccount, deleteAccount, listAccounts, listWebshareProxies, providerCatalog, providerUsage } from './proxy-providers.js';
import { hostHardware, observeBrowser, UNSUPPORTED_OVERRIDES } from './hardware.js';
import { advancedLaunchPlan } from './advanced-launch.js';
import { fingerprintFindings, readPreviousObservation } from './fingerprint-consistency.js';
import { assessProfileConsistency } from './consistency-engine.js';
import { FINGERPRINT_CATEGORIES, verificationByCategory } from './fingerprint-catalog.js';
import { assertDevicePresetSupported, describeHost, hostLabel, presetMatrix } from './device-identity.js';
const HOST_DEVICE = describeHost(process.platform, os.release(), typeof os.version === 'function' ? os.version() : '');
import { createActionSync } from './action-sync.js';
const actionSync = createActionSync({
  liveContext: id => engine.liveContext?.(id) || null,
  isRunning: id => engine.isRunning(id),
  profileName: id => db.prepare('SELECT name FROM profiles WHERE id=?').get(id)?.name || 'Profile',
  emit: (type, id, extra) => engine.events.emit('event', { type, id, at: new Date().toISOString(), ...extra }),
});
import { FINGERPRINT_CONTROLS, FINGERPRINT_FIXED, FINGERPRINT_REJECTED } from './fingerprint-settings.js';
import { processCommandLine } from './proc.js';
import { copyProfileTree } from './profile-copy.js';
import {
  assertKnownAssignments, assignExtension, copyExtensionAssignments, deleteExtension, importUnpackedExtension,
  listExtensions, mustExtension, profileExtensions, extensionsByProfile, publicExtension, replaceProfileExtensions,
  setExtensionEnabled, unassignExtension,
} from './extensions.js';
import { proxyTestInsecureTls } from './testflags.js';
import { bundledFirefoxExecutable, resolveFirefoxExecutable } from './browser-runtime/firefox-launch.js';
import { assertNotPausedTemplate, proxyHealthAnalytics, proxyTagGroups } from './proxy-library.js';
import { compareTrafficSavings, copyTrafficPolicy, getTrafficPolicy, getTrafficSession, measureTrafficScript, saveTrafficPolicy } from './proxy-traffic.js';

// ---- Browser (Chromium) install: pinned, SHA-256-verified download from the official CDN (server/chromium.js) ----
const browserInstall = { state: 'idle', log: '', error: null, code: null };
export function browserStatus() {
  let p = null; try { p = getSetting('executablePath', '') || chromium.executablePath(); } catch {}
  let verified = null; try { verified = chromiumStatus(); } catch (e) { verified = { error: e.message }; }
  const firefoxPath = resolveFirefoxExecutable();
  return { path: p, installed: !!p && fs.existsSync(p), custom: !!getSetting('executablePath', ''), browsersPath: process.env.PLAYWRIGHT_BROWSERS_PATH || 'default', install: browserInstall, chromium: verified,
    firefox: { path: firefoxPath, bundled: !!firefoxPath && firefoxPath === bundledFirefoxExecutable(), systemSearch: process.env.PM_PACKAGED !== '1' && process.env.PM_FIREFOX_NO_SYSTEM !== '1' } };
}
export function installBrowser({ install } = {}) {
  if (process.env.AZWAH_STABLE_CHROME_EDITION === '1') {
    Object.assign(browserInstall, { state: 'failed', log: '', code: 'CHROME_STABLE_EXTERNAL',
      error: 'Install Google Chrome Stable from https://www.google.com/chrome/ and retry.' });
    return Promise.resolve();
  }
  if (browserInstall.state === 'running') return null;
  // Already-present Chromium (bundled offline build or a previous download) is not fetched again.
  if (install == null && browserStatus().installed) {
    Object.assign(browserInstall, { state: 'done', log: '', error: null, code: 'ALREADY_INSTALLED' });
    return Promise.resolve();
  }
  if (install == null && isResourcesBrowsers(browsersRoot())) {
    const error = 'Refusing to install Chromium into resources/browsers';
    Object.assign(browserInstall, { state: 'failed', log: '', error, code: 'BAD_INSTALL_ROOT' });
    engine.events.emit('event', { type: 'browser:install', state: 'failed', error, code: 'BAD_INSTALL_ROOT' });
    return Promise.resolve();
  }
  install = install || installVerifiedChromiumWithBackup;
  Object.assign(browserInstall, { state: 'running', log: '', error: null, code: null });
  engine.events.emit('event', { type: 'browser:install', state: 'running' });
  const log = line => { browserInstall.log = (browserInstall.log + line + '\n').slice(-4000); };
  let lastPct = -1;
  const onProgress = (name, done, total) => { const pct = total ? Math.floor(done * 100 / total) : -1; if (pct !== lastPct && pct % 10 === 0) { lastPct = pct; log(`${name}: ${pct}%`); } };
  return Promise.resolve().then(() => install({ log, onProgress })).then(res => {
    for (const r of res || []) log(`Installed ${r.name} (sha256 ${r.sha256})`);
    Object.assign(browserInstall, { state: 'done' });
    engine.events.emit('event', { type: 'browser:install', state: 'done' });
  }, e => {
    Object.assign(browserInstall, { state: 'failed', error: e.message, code: e.code || null });
    engine.events.emit('event', { type: 'browser:install', state: 'failed', error: e.message, code: e.code || null });
  });
}

const err = (status, msg) => Object.assign(new Error(msg), { status });
// CHROMIUM_MISSING -> 503 {error:'CHROMIUM_MISSING', message} (same shape in /api and /api/v1)
const errorBody = e => e.code === 'CHROMIUM_MISSING' ? { error: 'CHROMIUM_MISSING', message: e.message } : { error: e.message, code: e.code, ...(e.extra || {}) };
const wrap = fn => (req, res) => Promise.resolve().then(() => fn(req, res)).catch(e => res.status(e.code === 'CHROMIUM_MISSING' ? 503 : e.status || 500).json(errorBody(e)));
const SETTINGS_DEFAULTS = {
  defaultHeadless: false,
  executablePath: '',
  firefoxExecutablePath: '',
  startUrl: '',
  maxRunningProfiles: 4,
  minFreeMemoryGiB: 1,
  maxConcurrentLaunches: 2,
  launchReservationSeconds: 120,
  automationDriversOptIn: false,
  strictProxyExitPinning: false,
  autoRestartOnCrash: false,
  proxyHealthIntervalMinutes: 0,
};

// Re-encrypt stored proxy secrets with the preferred backend (plaintext/AES -> safeStorage, etc.)
export function reencryptSecrets() {
  let n = 0;
  for (const r of db.prepare("SELECT id, password FROM proxies WHERE password <> ''").all()) {
    if (!needsReencrypt(r.password)) continue;
    try { db.prepare('UPDATE proxies SET password=? WHERE id=?').run(encrypt(decrypt(r.password)), r.id); n++; } catch {}
  }
  for (const r of db.prepare('SELECT id, proxy FROM profiles WHERE proxy IS NOT NULL').all()) {
    const px = JSON.parse(r.proxy);
    if (!needsReencrypt(px.password)) continue;
    try { px.password = encrypt(decrypt(px.password)); } catch { continue; }
    db.prepare('UPDATE profiles SET proxy=? WHERE id=?').run(JSON.stringify(px), r.id); n++;
  }
  return n;
}

let proxyByIdStatement = null;
const row2p = (r, batch) => {
  if (!r) return r;
  proxyByIdStatement ||= db.prepare('SELECT * FROM proxies WHERE id=?');
  const lib = r.proxy_id ? proxyByIdStatement.get(r.proxy_id) : null;
  let proxy = null, secretError = null;
  if (lib) {
    proxy = { id: lib.id, revision: lib.updated_at, name: lib.name, type: lib.type, host: lib.host, port: lib.port, username: lib.username, password: '',
      // A user-pinned exit location (optional); when present it wins over GeoIP lookups at launch.
      locationOverride: safeLocationOverride(lib.location_override),
      // Result of the last proxy test (cleared whenever the proxy endpoint is edited); the fleet view shows a failed one.
      lastTest: { status: lib.last_test_status ?? null, error: lib.last_test_error ?? null, latencyMs: lib.last_test_latency_ms ?? null, testedAt: lib.last_tested_at ?? null } };
    try { proxy.password = decrypt(lib.password); } catch (e) { secretError = e.message; }
  }
  delete r.proxy; // legacy inline column (cleared by migration v6)
  const browserSettings = r.browser_settings ? JSON.parse(r.browser_settings) : { ...DEFAULT_BROWSER_SETTINGS, languages: [] };
  delete r.browser_settings;
  const webrtcSettings = r.webrtc_settings ? JSON.parse(r.webrtc_settings) : { ...DEFAULT_WEBRTC_SETTINGS };
  delete r.webrtc_settings;
  const extensions = batch ? (batch.extensions.get(r.id) || []) : profileExtensions(r.id);
  let advancedSettings = normalizeAdvancedSettings({});
  if (r.advanced_settings) { try { advancedSettings = normalizeAdvancedSettings(JSON.parse(r.advanced_settings)); } catch { /* keep defaults when the stored JSON is unreadable */ } }
  delete r.advanced_settings;
  const browserEngine = r.browser_engine === 'firefox' ? 'firefox' : 'chromium';
  delete r.browser_engine;
  const isQuick = !!r.is_quick;
  delete r.is_quick;
  const deletedAt = r.deleted_at || null;
  delete r.deleted_at;
  const workspaceId = r.workspace_id || null;
  delete r.workspace_id;
  const purgeError = r.purge_error || null;
  delete r.purge_error;
  // AZWAH Chromium, custom native and Privacy Engine profiles do not run Chrome Stable even in the Chrome Stable edition.
  const chromeLaunchMode = (process.env.AZWAH_STABLE_CHROME_EDITION === '1' && !['azwah-native', 'custom-native-chromium', 'privacy'].includes(advancedSettings.runtime)) || advancedSettings.runtime === 'stable-chrome'
    ? predictStableLaunchMode({ browserEngine, advancedSettings, browserSettings, proxy, automationEnabled: !!r.automation_enabled }) : null;
  return { ...r, favorite: !!r.favorite, browserEngine, isQuick, deletedAt, workspaceId, purgeError, browserSettings, webrtcSettings, advancedSettings,
    macLabel: advancedSettings.macLabel || deriveMacLabel(r.id), macLabelMode: advancedSettings.macLabel ? advancedSettings.macLabelMode || 'manual' : 'derived', extensions, tags: JSON.parse(r.tags), proxy, automationEnabled: !!r.automation_enabled, running: engine.isRunning(r.id), ...(secretError && { secretError }), ...(chromeLaunchMode && { chromeLaunchMode }) };
};
// Each profile's MAC label must be its own: refuse one that another profile already shows.
// A profile with no saved label shows one derived from its id, so both kinds are checked. Saved labels are found through the
// index on the saved label (migration 22), so creating a profile does not read every profile's settings.
let savedLabelHitsStatement = null, unsavedLabelRowsStatement = null;
function macLabelTaken(label, selfId) {
  // Both queries use the index on the saved label (migration 22).
  savedLabelHitsStatement ||= db.prepare(`SELECT id, advanced_settings FROM profiles WHERE (${SAVED_MAC_LABEL_SQL}) = ?`);
  unsavedLabelRowsStatement ||= db.prepare(`SELECT id FROM profiles WHERE (${SAVED_MAC_LABEL_SQL}) IS NULL UNION ALL SELECT id FROM profiles WHERE (${SAVED_MAC_LABEL_SQL}) = ''`);
  for (const row of savedLabelHitsStatement.all(String(label))) {
    if (row.id === selfId) continue;
    try { if (JSON.parse(row.advanced_settings || '{}').macLabel === label) return true; } catch {}
  }
  for (const row of unsavedLabelRowsStatement.all()) {
    if (row.id !== selfId && deriveMacLabel(row.id) === label) return true;
  }
  return false;
}
function assertMacLabelFree(label, selfId) {
  if (macLabelTaken(label, selfId)) throw Object.assign(err(409, 'Another profile already uses this MAC label.'), { code: 'MAC_LABEL_IN_USE' });
}
// A profile made from a template gets its own MAC, never the template's.
function withoutMacLabel(v) {
  if (!v?.advancedSettings) return v;
  const { macLabel: _mac, macLabelMode: _mode, ...advancedSettings } = v.advancedSettings;
  return { ...v, advancedSettings };
}
function freeRandomMacLabel() {
  for (;;) { const label = randomMacLabel(); if (!macLabelTaken(label, null)) return label; }
}
const publicP = p => {
  if (!p) return p;
  const { automation_enabled, proxy_id, ...rest } = p;
  // `password` here is only a fixed mask for the legacy editor; the real value is never returned.
  const out = { ...rest, proxyId: proxy_id || null, proxy: p.proxy ? { ...p.proxy, hasPassword: !!p.proxy.password, password: p.proxy.password ? '••••' : '' } : null };
  const ri = p.running && engine.runInfo(p.id);
  if (ri) {
    out.pid = ri.pid ?? null;
    const firefoxRemote = p.browserEngine === 'firefox' && firefoxSessionStatus(p.id);
    if (firefoxRemote) out.firefoxSession = firefoxRemote;
    if (ri.cdp_port && p.browserEngine === 'firefox') {
      out.cdp = { marionettePort: ri.cdp_port, debuggerAddress: `127.0.0.1:${ri.cdp_port}`, automation: true, pid: ri.pid ?? null };
    } else if (ri.cdp_port) {
      out.cdp = { wsEndpoint: ri.ws_endpoint, httpEndpoint: `http://127.0.0.1:${ri.cdp_port}`, debuggerAddress: `127.0.0.1:${ri.cdp_port}`, pid: ri.pid ?? null };
    }
  }
  const restoreEnabled = p.advancedSettings?.preferences?.restoreTabs === true;
  const tabRestore = { enabled: restoreEnabled, savedCount: 0, corrupt: false };
  if (restoreEnabled) {
    try {
      const saved = readSavedTabs(userDataDir(p.id));
      tabRestore.savedCount = saved.urls.length;
      tabRestore.corrupt = !!saved.corrupt;
    } catch { /* profile dir not created yet */ }
  }
  out.tabRestore = tabRestore;
  // Which device this profile stands for (own name, what it reports as, MAC label, short code).
  out.device = deviceSummaryFor(p);
  const mode = proxy_id && p.browserEngine !== 'firefox' && (['azwah-native', 'custom-native-chromium', 'stable-chrome'].includes(p.advancedSettings?.runtime) ||
    (process.env.AZWAH_STABLE_CHROME_EDITION === '1' && p.advancedSettings?.runtime !== 'privacy')) &&
    p.advancedSettings?.proxyLaunch !== 'manual'
    ? 'auto' : p.advancedSettings?.geolocation?.mode ?? (p.proxyId || proxy_id ? 'auto' : 'manual');
  if (mode === 'auto' && proxy_id) {
    const location = getSetting('proxy-location:' + p.id, null);
    if (location?.proxyId === proxy_id && location.proxyRevision === p.proxy?.revision && location.expiresAt > Date.now()) out.lastProxyLocation = location;
  }
  return out;
};
function canAccessFolderProfile(profile) {
  try { assertWorkspaceAccess(profile.workspace_id); return true; } catch { return false; }
}
const get = id => {
  const p = row2p(db.prepare('SELECT * FROM profiles WHERE id=? AND deleted_at IS NULL').get(id));
  if (p) assertWorkspaceAccess(p.workspaceId);
  return p;
};
const getAny = id => row2p(db.prepare('SELECT * FROM profiles WHERE id=?').get(id));
const must = id => { const p = get(id); if (!p) throw err(404, 'not found'); return p; };

// Proxy credentials: control characters cannot be part of working credentials and would corrupt logs or protocol
// framing; SOCKS5 username/password authentication carries each value in at most 255 bytes (RFC 1929).
// password === null means "unchanged" (library edits that do not send a password).
function assertProxyCredentials(type, username, password) {
  if (/[\u0000-\u001f\u007f]/.test(username) || (password != null && /[\u0000-\u001f\u007f]/.test(password))) {
    throw err(400, 'Proxy username and password cannot contain control characters (line breaks, tabs or NUL).');
  }
  if (type === 'socks5' && (Buffer.byteLength(username) > 255 || (password != null && Buffer.byteLength(password) > 255))) {
    throw err(400, 'SOCKS5 proxy username and password are limited to 255 bytes each.');
  }
}
function cleanProxy(px, prev) {
  if (!px || !px.host) return null;
  if (!['http', 'https', 'socks5'].includes(px.type)) throw err(400, 'proxy.type must be http, https or socks5');
  const port = Number(px.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw err(400, 'invalid proxy.port');
  const host = String(px.host).trim();
  if (!/^[A-Za-z0-9.\-:\[\]]+$/.test(host)) throw err(400, 'invalid proxy.host');
  let password = px.password || '';
  if (password === '••••' && prev) password = prev.password || '';
  const username = String(px.username || '');
  password = String(password);
  assertProxyCredentials(px.type, username, password);
  return { type: px.type, host, port, username, password };
}
function strictBool(v, name) { if (typeof v !== 'boolean') throw err(400, `${name} must be a boolean`); return v; }
function validate(b, prev) {
  const name = String(b.name ?? prev?.name ?? '').trim();
  if (!name) throw err(400, 'name is required');
  if (name.length > 200) throw err(400, 'name too long');
  const browserSettings = validateBrowserSettings('browserSettings' in b ? b.browserSettings : {}, prev?.browserSettings);
  const webrtcSettings = validateWebRtcSettings('webrtcSettings' in b ? b.webrtcSettings : {}, prev?.webrtcSettings);
  const advancedSettings = validateAdvancedSettings('advancedSettings' in b ? b.advancedSettings : {}, prev?.advancedSettings);
  // Only a request that sets a device preset is checked against this host, so a profile restored
  // from another computer stays editable and shows the mismatch in verification instead.
  if (b.advancedSettings && typeof b.advancedSettings === 'object' && 'deviceIdentity' in b.advancedSettings) assertDevicePresetSupported(advancedSettings.deviceIdentity, HOST_DEVICE);
  // Owner decision 2026-11-20: new profiles launch proxies Manual (no automation connection) unless the
  // request chose Controlled. Existing profiles keep what they have (see the one-time offer below).
  if (!prev && !advancedSettings.proxyLaunch) advancedSettings.proxyLaunch = 'manual';
  // Every profile has its own MAC label, saved with it: a new profile without one gets a random one.
  if (!prev && !advancedSettings.macLabel) { advancedSettings.macLabel = freeRandomMacLabel(); advancedSettings.macLabelMode = 'random'; }
  else if (advancedSettings.macLabel && (!prev || (b.advancedSettings && typeof b.advancedSettings === 'object' && 'macLabel' in b.advancedSettings))) assertMacLabelFree(advancedSettings.macLabel, prev?.id);
  const extensionAssignments = 'extensionAssignments' in b ? assertKnownAssignments(b.extensionAssignments) : null;
  const tags = Array.isArray(b.tags) ? b.tags : typeof b.tags === 'string' ? b.tags.split(',') : prev?.tags || [];
  let browserEngine = prev?.browserEngine ?? 'chromium';
  if ('browserEngine' in b) {
    if (b.browserEngine !== 'chromium' && b.browserEngine !== 'firefox') throw err(400, 'browserEngine must be chromium or firefox');
    browserEngine = b.browserEngine;
  }
  const automationEnabled = 'automationEnabled' in b ? strictBool(b.automationEnabled, 'automationEnabled') : prev?.automationEnabled ?? false;
  // Owner decision 2026-11-24: AZWAH's own Chromium is the default browser for NEW profiles when this installation
  // carries it. Only "Default" is replaced; an explicit choice is kept. Existing profiles are never changed here.
  // Automation profiles stay on the previous default: AZWAH Chromium launches are manual-only.
  if (!prev && browserEngine === 'chromium' && !automationEnabled && advancedSettings.runtime === 'compatibility' && azwahNativeAvailable()) {
    advancedSettings.runtime = 'azwah-native';
    // New AZWAH Chromium profiles start with the Standard protection preset (the protections this build contains),
    // unless the request chose its own. The profile editor and API can turn it off.
    if (!(b.advancedSettings && typeof b.advancedSettings === 'object' && 'experimental' in b.advancedSettings)) {
      const { strict: _off, ...standard } = presetSettings('standard', azwahNativeFeatures());
      advancedSettings.experimental = { ...advancedSettings.experimental, ...standard };
    }
  }
  let workspaceId = prev?.workspaceId ?? null;
  if ('workspaceId' in b) workspaceId = b.workspaceId == null || b.workspaceId === '' ? null : String(b.workspaceId);
  if (workspaceId) assertWorkspaceAccess(workspaceId);
  return { name, browserEngine, browserSettings, webrtcSettings, advancedSettings, extensionAssignments, tags: [...new Set(tags.map(t => String(t).trim()).filter(Boolean))],
    folder: String(b.folder ?? prev?.folder ?? '').trim(), notes: String(b.notes ?? prev?.notes ?? ''),
    workspaceId,
    proxyId: 'proxy' in b ? resolveInlineProxy(b.proxy, prev) : 'proxyId' in b ? (b.proxyId == null || b.proxyId === '' ? null : mustProxy(b.proxyId).id) : prev?.proxy_id ?? null,
    automationEnabled };
}
// Back-compat: inline `proxy` on profile create/update -> find-or-create a library entry.
function resolveInlineProxy(inline, prev) {
  if (!inline || !inline.host) return null;
  const px = cleanProxy(inline, prev?.proxy);
  if (prev?.proxy && prev.proxy_id && ['type', 'host', 'port', 'username', 'password'].every(k => px[k] === prev.proxy[k])) return prev.proxy_id;
  for (const r of db.prepare('SELECT id, password FROM proxies WHERE type=? AND host=? AND port=? AND username=?').all(px.type, px.host, px.port, px.username)) {
    try { if (decrypt(r.password) === px.password) return r.id; } catch {}
  }
  return createProxyRow({ ...px, name: '', tags: [] });
}
function insert(v) {
  const id = crypto.randomUUID(), now = new Date().toISOString();
  const dir = userDataDir(id);
  if (fs.existsSync(dir)) throw err(500, 'data directory collision'); // never share a data dir
  db.prepare('INSERT INTO profiles (id,name,tags,folder,notes,proxy_id,automation_enabled,browser_engine,browser_settings,webrtc_settings,advanced_settings,is_quick,workspace_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .run(id, v.name, JSON.stringify(v.tags), v.folder, v.notes, v.proxyId, v.automationEnabled ? 1 : 0, v.browserEngine || 'chromium', JSON.stringify(v.browserSettings), JSON.stringify(v.webrtcSettings), JSON.stringify(v.advancedSettings), v.isQuick ? 1 : 0, v.workspaceId || null, now, now);
  if (v.extensionAssignments) replaceProfileExtensions(id, v.extensionAssignments);
  fs.mkdirSync(dir, { recursive: true });
  return id;
}
function list({ q = '', tag = '', folder, workspaceId } = {}) {
  // PM_PROFILE_LIST_PER_ROW=1 keeps the original per-profile extension query; used to prove both give the same list.
  const batch = process.env.PM_PROFILE_LIST_PER_ROW === '1' ? null : { extensions: extensionsByProfile() };
  let l = db.prepare('SELECT * FROM profiles WHERE deleted_at IS NULL ORDER BY created_at DESC').all().map(row => row2p(row, batch))
    .filter(p => { try { assertWorkspaceAccess(p.workspaceId); return true; } catch { return false; } });
  if (q) { const s = String(q).toLowerCase(); l = l.filter(p => (p.name + ' ' + p.notes + ' ' + p.tags.join(' ') + ' ' + p.folder).toLowerCase().includes(s)); }
  if (tag) l = l.filter(p => p.tags.includes(tag));
  if (folder !== undefined && folder !== '__all') l = l.filter(p => p.folder === folder);
  if (workspaceId) l = l.filter(p => p.workspaceId === workspaceId);
  return l;
}
// Filter, sort and page on light rows (only the columns the table query reads), then build the full profile object for
// the one page that is returned. The query code is queryProfiles(), the same as before, so the result is identical; what
// changes is that 10,000 profiles are no longer each fully built (settings validated, extensions looked up) per request.
// The label derived from an id never changes, and hashing it for every profile on every search dominated the request.
const deviceFieldsCache = new Map();
const derivedLabels = new Map();
const derivedLabelOf = id => { let label = derivedLabels.get(id); if (!label) { label = deriveMacLabel(id); derivedLabels.set(id, label); } return label; };
let lightRowsStatement = null;
function lightProfiles({ folder, workspaceId }, needDeviceFields) {
  lightRowsStatement ||= db.prepare(`SELECT p.id, p.name, p.notes, p.tags, p.folder, p.favorite, p.browser_engine, p.workspace_id, p.last_error,
      p.last_launched_at, p.updated_at, p.created_at, p.proxy_id, p.advanced_settings, x.host AS proxy_host, x.last_test_status AS proxy_last_test
    FROM profiles p LEFT JOIN proxies x ON x.id = p.proxy_id WHERE p.deleted_at IS NULL ORDER BY p.created_at DESC`);
  const rows = [];
  for (const r of lightRowsStatement.all()) {
    const wid = r.workspace_id || null;
    try { assertWorkspaceAccess(wid); } catch { continue; }
    const light = {
      id: r.id, name: r.name, notes: r.notes, tags: JSON.parse(r.tags), folder: r.folder, favorite: !!r.favorite,
      browserEngine: r.browser_engine === 'firefox' ? 'firefox' : 'chromium', workspaceId: wid, last_error: r.last_error,
      last_launched_at: r.last_launched_at, updated_at: r.updated_at, created_at: r.created_at, proxy_id: r.proxy_id, proxyId: r.proxy_id || null,
      running: engine.isRunning(r.id),
      proxy: r.proxy_id && r.proxy_host != null ? { host: r.proxy_host, lastTest: { status: r.proxy_last_test ?? null } } : null,
    };
    if (needDeviceFields) {
      // Settings that mention neither key cannot produce a device name or a saved label (invalid settings fall back to defaults,
      // which have neither). Rows that do mention them are validated in full once and remembered by their exact settings text.
      let advanced = {};
      const text = r.advanced_settings;
      if (text && (text.includes('"deviceName"') || text.includes('"macLabel"'))) {
        advanced = deviceFieldsCache.get(text);
        if (!advanced) {
          let normalized = normalizeAdvancedSettings({});
          try { normalized = normalizeAdvancedSettings(JSON.parse(text)); } catch { /* defaults, as in row2p */ }
          advanced = { deviceName: normalized.deviceName, macLabel: normalized.macLabel };
          if (deviceFieldsCache.size >= 50000) deviceFieldsCache.clear();
          deviceFieldsCache.set(text, advanced);
        }
      }
      light.advancedSettings = { deviceName: advanced.deviceName };
      light.macLabel = advanced.macLabel || derivedLabelOf(r.id);
    }
    if (folder !== undefined && folder !== '__all' && light.folder !== folder) continue;
    if (workspaceId && light.workspaceId !== workspaceId) continue;
    rows.push(light);
  }
  return rows;
}
function profileTablePage(query) {
  const needDeviceFields = String(query.q || '').trim() !== '';
  const result = queryProfiles(lightProfiles({ folder: query.folder, workspaceId: query.workspaceId }, needDeviceFields), query);
  const ids = result.items.map(item => item.id);
  const full = new Map();
  if (ids.length) for (const row of db.prepare(`SELECT * FROM profiles WHERE id IN (${ids.map(() => '?').join(',')})`).all(...ids)) full.set(row.id, row2p(row));
  return { ...result, items: ids.map(id => publicP(full.get(id))).filter(Boolean) };
}
function cloneMode(body) {
  if (body.mode !== undefined && body.mode !== 'settings' && body.mode !== 'data') throw err(400, 'mode must be "settings" or "data"');
  if ('copyData' in body && typeof body.copyData !== 'boolean') throw err(400, 'copyData must be a boolean');
  const copyData = body.mode ? body.mode === 'data' : body.copyData !== false;
  if (body.mode && 'copyData' in body && copyData !== body.copyData) throw err(400, 'mode and copyData disagree');
  return copyData;
}
function clone(id, body = {}) {
  const p = must(id);
  const copyData = cloneMode(body);
  if (copyData && engine.isRunning(id)) throw err(409, `Profile "${p.name}" is running. Stop it before cloning (browser data can't be copied consistently while in use), or pass {"copyData": false} to clone settings only.`);
  // A clone gets its own MAC label (derived from its new id), never a copy of the source's.
  const { macLabel: _sourceMac, macLabelMode: _sourceMode, ...cloneAdvanced } = p.advancedSettings || {};
  Object.assign(cloneAdvanced, { macLabel: freeRandomMacLabel(), macLabelMode: 'random' });
  const nid = insert({ ...p, advancedSettings: cloneAdvanced, proxyId: p.proxy_id || null, name: body.name || p.name + ' (copy)' });
  copyExtensionAssignments(id, nid);
  if (copyData) {
    const src = userDataDir(id);
    try { if (fs.existsSync(src)) copyProfileTree(src, userDataDir(nid)); }
    catch (e) {
      db.prepare('DELETE FROM profiles WHERE id=?').run(nid);
      fs.rmSync(userDataDir(nid), { recursive: true, force: true });
      if (e.status) throw e;
      throw err(500, 'Clone failed while copying data: ' + e.message);
    }
  }
  return get(nid);
}
async function remove(id) {
  must(id);
  await softDeleteProfile(id, {
    stopFn: async i => engine.stop(i),
    isRunningFn: i => engine.isRunning(i),
  });
}
async function purgeProfile(id, confirmName) {
  return purgeFromTrash(id, {
    confirmName,
    stopFn: async i => engine.stop(i),
    isRunningFn: i => engine.isRunning(i),
    reapFn: i => reapProfileProcesses(userDataDir(i)),
  });
}
const headlessDefault = () => process.env.HEADLESS === '1' || getSetting('defaultHeadless', false);
const updateHandler = (req, res) => { res.json(applyUpdate(req.params.id, req.body)); };
// allowOverride: only the automation API (/api/v1) may override the profile's automation flag per launch.
const doLaunch = async (id, b = {}, { allowOverride = false } = {}) => {
  const p = must(id);
  if (p.secretError) throw err(500, 'Cannot decrypt this profile\'s proxy password: ' + p.secretError + '. Re-enter it in the profile settings.');
  let automation = p.automationEnabled;
  if (allowOverride && b.automation !== undefined) automation = strictBool(b.automation, 'automation');
  await engine.launch(p, { headless: b.headless ?? headlessDefault(), url: b.url || getSetting('startUrl', '') || undefined, automation });
  // Manual proxy launches: the proxy check outcome (verified / inconclusive), so the UI never implies more.
  const proxyPreflight = engine.launchEvidence?.(id)?.proxyPreflight;
  return { ...publicP(get(id)), ...(proxyPreflight && { proxyPreflight }) };
};
const doStop = async id => { must(id); await engine.stop(id); return publicP(get(id)); };
configureCookieRobot({ launchProfile: id => doLaunch(id, { automation: true }, { allowOverride: true }) });

function chromiumFacts() {
  let executable = '';
  try { executable = getSetting('executablePath', '') || chromium.executablePath(); } catch { executable = getSetting('executablePath', ''); }
  const identity = chromiumIdentity(executable && fs.existsSync(executable) ? executable : '');
  const presets = {};
  if (identity.version) {
    for (const mode of ['reduced', 'full']) {
      try { presets[mode] = buildUserAgent({ version: identity.version, platform: process.platform, headless: false, mode }).userAgent; }
      catch { /* this platform has no coherent preset */ }
    }
  }
  return {
    ...identity,
    presets,
    headlessNote: 'Headless launches use HeadlessChrome with the same Chromium version. Client hints keep that full version.',
  };
}
async function hardwareReport(id, { previous = null } = {}) {
  const profile = id ? must(id) : null;
  const ctx = id && typeof engine.liveContext === 'function' ? engine.liveContext(id) : null;
  const chromium = chromiumFacts();
  let permissions = null;
  if (profile) {
    try { permissions = advancedLaunchPlan(profile.advancedSettings, { headless: false, version: chromium.version, platform: process.platform }).permissions; }
    catch { permissions = null; }
  }
  const browser = id
    ? (!engine.isRunning(id) ? { availability: 'unavailable', reason: 'not_running' }
      // A manual Chrome Stable session has no control connection, so nothing is read from its pages.
      : !ctx && engine.launchEvidence?.(id)?.launchMode?.mode === 'manual' ? { availability: 'unavailable', reason: 'manual_browser' }
      : await observeBrowser(ctx, { permissions }))
    : { availability: 'unavailable', reason: 'no_profile' };
  const evidence = id && typeof engine.launchEvidence === 'function' ? engine.launchEvidence(id) : null;
  const commandLine = evidence?.browserPid ? await processCommandLine(evidence.browserPid) : null;
  const host = hostHardware();
  const consistency = fingerprintFindings({
    advanced: profile?.advancedSettings || {},
    browserSettings: profile?.browserSettings || {},
    webrtc: profile?.webrtcSettings || { mode: 'browser_default' },
    observation: browser.availability === 'observed' ? browser : null,
    commandLine,
    chromiumVersion: evidence?.engineVersion || chromium.version,
    hostPlatform: process.platform,
    deviceHost: HOST_DEVICE,
    hostTimezone: host.timezone?.value || null,
    proxyTimezone: evidence?.proxyTimezone || null,
    previous,
  });
  return {
    chromium,
    engine: evidence?.engineVersion ? { version: evidence.engineVersion, source: evidence.engineSource || 'chrome-stable' } : { version: chromium.version || null, source: 'bundled-chromium' },
    launchMode: evidence?.launchMode || null,
    host,
    configured: profile ? { userAgent: profile.advancedSettings.userAgent, geolocation: profile.advancedSettings.geolocation, screen: profile.advancedSettings.screen, permissions: profile.advancedSettings.preferences.permissions, fingerprint: profile.advancedSettings.fingerprint } : null,
    browser,
    unsupported: UNSUPPORTED_OVERRIDES,
    consistency: { ...consistency, interpretation: summarizeConsistency(consistency), byCategory: verificationByCategory(consistency.findings) },
  };
}
function assertGeckoCookieWrite(profile) {
  if (profile.browserEngine === 'firefox') {
    throw Object.assign(err(501, 'Gecko cookie import and clear are not implemented. Stop the profile and use GET cookies or cookies/export for read-only export.'), { code: 'FIREFOX_COOKIES_READ_ONLY' });
  }
}
async function cookieList(id) {
  const profile = must(id);
  if (engine.isRunning(id)) {
    const ctx = typeof engine.liveContext === 'function' ? engine.liveContext(id) : null;
    if (!ctx) throw err(409, 'This profile is running without a local browser context, so its cookies cannot be listed safely');
    return { engine: profile.browserEngine || 'chromium', readOnly: false, cookies: cookiesFromContext(await ctx.cookies()) };
  }
  if (profile.browserEngine === 'firefox') {
    const geckoDir = geckoUserDataDir(profile.id, userDataDir);
    return { engine: 'firefox', readOnly: true, cookies: readGeckoProfileCookies(geckoDir) };
  }
  return { engine: 'chromium', readOnly: false, cookies: readProfileCookies(userDataDir(profile.id), { basicKey: !usesChromeStableCookieStore(profile) }) };
}
// Chrome Stable on Windows cannot read values encrypted with the basic key and drops them, so its
// profiles are written by Chrome itself (see browser-runtime/stable-cookies.js).
function importCookiesInto(profile, cookies) {
  const dir = userDataDir(profile.id);
  if (!usesChromeStableCookieStore(profile)) return importProfileCookies(dir, cookies);
  return writeCookiesWithChromeStable(dir, validateCookies(cookies));
}
function bookmarkDiskProfile(id) {
  const profile = must(id);
  if (profile.browserEngine === 'firefox') throw Object.assign(err(400, 'Bookmarks import and HTML export support Chromium-based profiles only.'), { code: 'BOOKMARKS_ENGINE_UNSUPPORTED' });
  if (engine.isRunning(profile.id)) throw Object.assign(err(409, 'Stop the profile before importing or exporting its bookmarks. Chrome rewrites the Bookmarks file while it runs.'), { code: 'PROFILE_RUNNING' });
  return profile;
}
function cookieMutation(id) {
  const profile = must(id);
  if (engine.isRunning(id)) throw Object.assign(err(409, 'Stop the profile before changing its cookies. A live cookie database cannot be edited safely.'), { code: 'PROFILE_RUNNING' });
  assertGeckoCookieWrite(profile);
  return profile;
}
function bulkLaunch(body, allowOverride, onItem) {
  const ids = body.ids;
  if (!Array.isArray(ids) || !ids.length || ids.length > 50) throw err(400, 'ids must be an array of 1-50 ids');
  const concurrency = boundedConcurrency(body.concurrency, 2);
  return mapPool(ids, concurrency, async id => {
    try { return { id, ok: true, profile: await doLaunch(id, body, { allowOverride }) }; }
    catch (error) { return { id, ok: false, ...errorBody(error) }; }
  }, onItem);
}
function bulkStop(body, onItem) {
  const ids = Array.isArray(body.ids) ? body.ids : engine.runningIds();
  if (ids.length > 50) throw err(400, 'ids must contain at most 50 ids');
  const concurrency = boundedConcurrency(body.concurrency, 4);
  return mapPool(ids, concurrency, async id => {
    try { await engine.stop(id); return { id, ok: true }; }
    catch (error) { return { id, ok: false, ...errorBody(error) }; }
  }, onItem).then(results => ({ stopped: ids, results }));
}
function bulkDelete(body, onItem) {
  const ids = body.ids;
  if (!Array.isArray(ids) || !ids.length || ids.length > 50) throw err(400, 'ids must be an array of 1-50 ids');
  const concurrency = boundedConcurrency(body.concurrency, 2);
  return mapPool(ids, concurrency, async id => {
    try { await remove(id); return { id, ok: true }; }
    catch (error) { return { id, ok: false, ...errorBody(error) }; }
  }, onItem);
}
function bulkCloneSettings(body, onItem) {
  return mapPool(body.ids, 1, async id => {
    try { assertProfileOperationAvailable(id); return { id, ok: true, profile: publicP(clone(id, { mode: 'settings' })) }; }
    catch (error) { return { id, ok: false, ...errorBody(error) }; }
  }, onItem);
}
function bulkAssign(body, onItem) {
  const ids = body.ids;
  if (!Array.isArray(ids) || !ids.length || ids.length > 100) throw err(400, 'ids must be an array of 1-100 ids');
  const hasFolder = 'folder' in body;
  const hasTags = 'addTags' in body || 'removeTags' in body;
  const hasProxy = 'proxyId' in body;
  if (!hasFolder && !hasTags && !hasProxy) throw err(400, 'assign a folder, tags, or proxy');
  if (hasFolder && body.folder != null && typeof body.folder !== 'string') throw err(400, 'folder must be a string');
  if (hasProxy && body.proxyId != null && body.proxyId !== '') mustProxy(body.proxyId);
  const add = cleanTags(body.addTags || []);
  const remove = new Set(cleanTags(body.removeTags || []));
  return ids.map(id => {
    try {
      const profile = must(id);
      if (hasFolder) db.prepare('UPDATE profiles SET folder=?, updated_at=? WHERE id=?').run(String(body.folder || '').trim(), new Date().toISOString(), id);
      if (hasTags) {
        const tags = [...new Set([...profile.tags.filter(tag => !remove.has(tag)), ...add])];
        db.prepare('UPDATE profiles SET tags=?, updated_at=? WHERE id=?').run(JSON.stringify(tags), new Date().toISOString(), id);
      }
      const assigned = hasProxy ? assignProxy(id, body.proxyId || null) : null;
      const item = { id, ok: true, profile: assigned || publicP(get(id)) };
      if (onItem) onItem(item);
      return item;
    } catch (error) {
      const item = { id, ok: false, ...errorBody(error) };
      if (onItem) onItem(item);
      return item;
    }
  });
}
function bulkFromTemplate(body, onItem) {
  const templateId = body.templateId;
  const count = Number(body.count);
  const prefix = String(body.namePrefix || 'From template').slice(0, 80);
  const folderOverride = 'folder' in body ? String(body.folder || '').trim() : null;
  const getSnap = row => JSON.parse(row.snapshot_json);
  return Array.from({ length: count }, (_, index) => {
    try {
      const id = applyTemplate(templateId, {
        name: `${prefix} ${index + 1}`.slice(0, 200),
        insertFn: v => insert(validate(withoutMacLabel(folderOverride != null ? { ...v, folder: folderOverride } : v))),
        getTemplateSnapshot: getSnap,
      });
      const item = { index, ok: true, profile: publicP(get(id)) };
      if (onItem) onItem(item);
      return item;
    } catch (error) {
      const item = { index, ok: false, ...errorBody(error) };
      if (onItem) onItem(item);
      return item;
    }
  });
}
// One new profile per proxy line, each with its own proxy (found or created in the proxy library). Lines that do not
// parse, repeat an earlier proxy, or fail validation are reported by line number and create nothing; the rest are created.
// Errors never echo the line, because it can contain a password.
function bulkCreateWithProxies(body, onItem) {
  const lines = cleanProxyLines(body.proxyLines);
  const defaultType = ['http', 'https', 'socks5'].includes(body.defaultType) ? body.defaultType : 'http';
  const startAt = body.startAt == null ? 1 : Number(body.startAt);
  if (!Number.isInteger(startAt) || startAt < 1 || startAt > 99999) throw err(400, 'startAt must be an integer from 1 to 99999');
  const tags = Array.isArray(body.tags) ? body.tags : typeof body.tags === 'string' ? body.tags.split(',') : [];
  const folder = String(body.folder ?? '').trim();
  const seen = new Set();
  return lines.map((line, index) => {
    const report = result => { if (onItem) onItem(result); return result; };
    try {
      let parsed;
      try { parsed = parseProxyLine(line, defaultType); }
      catch (error) { throw Object.assign(err(400, `Line ${index + 1}: ${error.message}`), { code: 'INVALID_PROXY_LINE' }); }
      const key = proxyDuplicateKey(parsed);
      if (seen.has(key)) throw Object.assign(err(409, `Line ${index + 1}: same proxy as an earlier line`), { code: 'DUPLICATE_PROXY_LINE' });
      seen.add(key);
      const name = formatBulkName(body.namePattern, startAt + index);
      const proxy = { type: parsed.type, host: parsed.host, port: Number(parsed.port), username: parsed.username, password: parsed.password };
      let id;
      if (body.templateId) {
        id = applyTemplate(body.templateId, {
          name,
          insertFn: v => insert(validate(withoutMacLabel({ ...v, tags: [...new Set([...(v.tags || []), ...tags])], ...(folder ? { folder } : {}), proxyId: resolveInlineProxy(proxy) }))),
          getTemplateSnapshot: row => JSON.parse(row.snapshot_json),
        });
      } else {
        const request = { name, tags, folder, proxy };
        if (body.protection === 'off') request.advancedSettings = { experimental: presetSettings('off') };
        if (body.protection === 'strict') request.advancedSettings = { runtime: 'azwah-native', experimental: presetSettings('strict', azwahNativeFeatures()) };
        id = insert(validate(request));
      }
      return report({ index, ok: true, profile: publicP(get(id)) });
    } catch (error) {
      return report({ index, ok: false, ...errorBody(error) });
    }
  });
}
function bulkImport(body, onItem) {
  const items = body.format === 'csv' ? profilesFromCsv(body.csv) : body.format === 'json' || Array.isArray(body.profiles) ? body.profiles : null;
  if (!Array.isArray(items)) throw err(400, 'format must be csv or json');
  if (!items.length || items.length > 100) throw err(400, 'profiles must contain 1 to 100 items');
  return items.map((item, index) => {
    try {
      const id = insert(validate(item || {}));
      const result = { index, ok: true, profile: publicP(get(id)) };
      if (onItem) onItem(result);
      return result;
    } catch (error) {
      const result = { index, ok: false, error: error.message, code: error.code || null };
      if (onItem) onItem(result);
      return result;
    }
  });
}
function bulkPlan(body) {
  const action = body.action;
  if (action === 'launch' || action === 'delete') {
    if (!Array.isArray(body.ids) || !body.ids.length || body.ids.length > 50) throw err(400, 'ids must be an array of 1-50 ids');
    boundedConcurrency(body.concurrency, 2);
    return { action, total: body.ids.length };
  }
  if (action === 'stop') {
    const ids = Array.isArray(body.ids) ? body.ids : engine.runningIds();
    if (ids.length > 50) throw err(400, 'ids must contain at most 50 ids');
    boundedConcurrency(body.concurrency, 4);
    return { action, total: ids.length };
  }
  if (action === 'clone') {
    if (!Array.isArray(body.ids) || !body.ids.length || body.ids.length > 100 ||
        body.ids.some(id => typeof id !== 'string') || new Set(body.ids).size !== body.ids.length) {
      throw err(400, 'ids must be an array of 1-100 distinct profile IDs');
    }
    return { action, total: body.ids.length };
  }
  if (action === 'assign') {
    if (!Array.isArray(body.ids) || !body.ids.length || body.ids.length > 100) throw err(400, 'ids must be an array of 1-100 ids');
    return { action, total: body.ids.length };
  }
  if (action === 'import') {
    const items = body.format === 'csv' ? profilesFromCsv(body.csv) : body.format === 'json' || Array.isArray(body.profiles) ? body.profiles : null;
    if (!Array.isArray(items) || !items.length || items.length > 100) throw err(400, 'profiles must contain 1 to 100 items');
    return { action, total: items.length };
  }
  if (action === 'createWithProxies') {
    if (body.protection === 'strict') {
      const build = strictAvailability(azwahNativeFeatures());
      if (!build.available) throw Object.assign(err(400, `Strict protection is not available: this browser build lacks ${build.missing.join(', ')}.`), { code: 'STRICT_BUILD_INCOMPLETE' });
    }
    return { action, total: cleanProxyLines(body.proxyLines).length };
  }
  if (action === 'fromTemplate') {
    const count = Number(body.count);
    if (!body.templateId || typeof body.templateId !== 'string') throw err(400, 'templateId is required');
    if (!Number.isInteger(count) || count < 1 || count > 50) throw err(400, 'count must be an integer from 1 to 50');
    return { action, total: count };
  }
  throw err(400, 'action must be launch, stop, assign, import, delete, clone, fromTemplate, or createWithProxies');
}
function startBulkJob(body, allowOverride) {
  const plan = bulkPlan(body);
  const jobId = createJob(plan.action, plan.total);
  const onItem = item => appendJobItem(jobId, item);
  let run;
  try {
    run = plan.action === 'launch' ? bulkLaunch(body, allowOverride, onItem)
      : plan.action === 'stop' ? bulkStop(body, onItem)
      : plan.action === 'assign' ? bulkAssign(body, onItem)
      : plan.action === 'clone' ? bulkCloneSettings(body, onItem)
      : plan.action === 'import' ? bulkImport(body, onItem)
      : plan.action === 'fromTemplate' ? bulkFromTemplate(body, onItem)
      : plan.action === 'createWithProxies' ? bulkCreateWithProxies(body, onItem)
      : bulkDelete(body, onItem);
  } catch (error) {
    finishJob(jobId, error.message || 'failed');
    return getJob(jobId);
  }
  Promise.resolve(run).then(() => finishJob(jobId), error => finishJob(jobId, error.message || 'failed'));
  return getJob(jobId);
}
function rejectPassphraseQuery(req) {
  if (req.query && (Object.hasOwn(req.query, 'passphrase') || Object.hasOwn(req.query, 'password'))) throw err(400, 'Do not send a passphrase in the query string');
}
function applyUpdate(id, body) {
  assertProfileOperationAvailable(id);
  const v = validate(body, must(id));
  db.prepare('UPDATE profiles SET name=?,tags=?,folder=?,notes=?,proxy_id=?,automation_enabled=?,browser_engine=?,browser_settings=?,webrtc_settings=?,advanced_settings=?,workspace_id=?,updated_at=? WHERE id=?')
    .run(v.name, JSON.stringify(v.tags), v.folder, v.notes, v.proxyId, v.automationEnabled ? 1 : 0, v.browserEngine || 'chromium', JSON.stringify(v.browserSettings), JSON.stringify(v.webrtcSettings), JSON.stringify(v.advancedSettings), v.workspaceId || null, new Date().toISOString(), id);
  if (v.extensionAssignments) replaceProfileExtensions(id, v.extensionAssignments);
  const result = publicP(get(id));
  if (result.running && ('browserSettings' in body || 'webrtcSettings' in body || 'advancedSettings' in body || 'extensionAssignments' in body)) result.appliesOnNextLaunch = true;
  return result;
}
function batchHandlers(allowOverride) {
  return {
    createProfile: op => { const id = insert(validate(op.body || {})); return { profile: publicP(get(id)) }; },
    updateProfile: op => ({ profile: applyUpdate(op.id, op.body || {}) }),
    deleteProfile: async op => { await remove(op.id); return { id: op.id, deleted: true }; },
    launch: async op => ({ profile: await doLaunch(op.id, op.body || {}, { allowOverride }) }),
    stop: async op => ({ profile: await doStop(op.id) }),
    assignProxy: op => ({ profile: assignProxy(op.id, 'proxyId' in op ? op.proxyId : null) }),
    clone: op => ({ profile: publicP(clone(op.id, op.body || {})) }),
  };
}
const startingWebDriver = new Set();
function mountProfileOps(router, { allowOverride = false, managedSessions = allowOverride } = {}) {
  // Which protections the installed AZWAH Chromium contains, for the editor's presets.
  router.get('/protection-features', wrap((req, res) => res.json({ available: azwahNativeAvailable(), features: azwahNativeFeatures() })));
  // "Whose MAC is this?": find profiles by a full MAC or a fragment of one (4 to 12 hex digits, any separators).
  router.get('/mac-lookup', wrap((req, res) => {
    const query = normalizeMacQuery(req.query.mac);
    const matches = list({ folder: '__all' }).map(p => ({ p, hex: String(p.macLabel || '').replace(/:/g, '').toLowerCase() }))
      .filter(({ hex }) => (query.full ? hex === query.hex : hex.includes(query.hex)))
      .slice(0, 20)
      .map(({ p }) => ({ id: p.id, name: p.name, folder: p.folder, running: engine.isRunning(p.id), mac: p.macLabel, exact: String(p.macLabel).replace(/:/g, '').toLowerCase() === query.hex, device: deviceSummaryFor(p) }));
    res.json({ query: query.hex, full: query.full, matches, note: 'The MAC is a label saved with each profile. It identifies the profile here, not a network adapter.' });
  }));
  router.get('/chromium-identity', wrap(async (req, res) => {
    // The Chrome Stable edition runs the Chrome installed on this computer, not a bundled Chromium.
    if (process.env.AZWAH_STABLE_CHROME_EDITION === '1') {
      try {
        const stable = await resolveWindowsChromeStable();
        return res.json({ edition: 'chrome-stable', source: 'chrome-stable', version: stable.version, executable: stable.path, azwahNative: azwahNativeAvailable() });
      } catch (error) {
        return res.json({ edition: 'chrome-stable', source: 'chrome-stable', version: null, error: error.message, code: error.code || null, azwahNative: azwahNativeAvailable() });
      }
    }
    res.json(chromiumFacts());
  }));
  router.get('/fingerprint-catalog', wrap((req, res) => res.json({ controls: FINGERPRINT_CONTROLS, fixed: FINGERPRINT_FIXED, rejected: FINGERPRINT_REJECTED.map(([surface, mode, reason]) => ({ surface, mode, reason })), categories: FINGERPRINT_CATEGORIES })));
  router.get('/sync', wrap((req, res) => res.json({ sessions: actionSync.list() })));
  router.post('/sync/start', wrap(async (req, res) => res.status(201).json(await actionSync.start({ leaderId: req.body?.leaderId, followerIds: req.body?.followerIds }))));
  router.post('/sync/:id/stop', wrap((req, res) => {
    const result = actionSync.stop(req.params.id, 'stopped by user');
    if (!result) throw err(404, 'Synchronization session not found');
    res.json(result);
  }));
  router.get('/device-identity', wrap((req, res) => res.json({ host: { ...HOST_DEVICE, label: hostLabel(HOST_DEVICE) }, presets: presetMatrix(HOST_DEVICE) })));
  router.get('/fingerprint-capabilities', wrap((req, res) => res.json(fingerprintCapabilityReport({ platform: process.platform }))));
  router.get('/privacy-engine', wrap((req, res) => res.json(privacyEngineReport({ platform: process.platform }))));
  router.get('/privacy-acceptance', wrap((req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(advancedPrivacyScorecards());
  }));
  router.get('/google-compat/report', wrap(async (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(await buildGoogleCompatReport({ profileId: req.query.profileId || null, probe: req.query.probe === '1' }));
  }));
  router.post('/google-compat/report', express.json(), wrap(async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    res.json(await buildGoogleCompatReport({ profileId: body.profileId || null, probe: !!body.probe }));
  }));
  router.get('/browser-engine/architecture', wrap((req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(browserEngineArchitectureReport());
  }));
  router.get('/browser-engine/capability-matrix', wrap((req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(browserEngineCapabilityMatrix());
  }));
  router.get('/browser-engine/stock-report', wrap((req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(buildEngineStockReport());
  }));
  router.get('/profiles/:id/window-state', wrap((req, res) => {
    const p = must(req.params.id);
    const remember = p.advancedSettings?.preferences?.rememberLastWindow === true;
    const saved = readWindowState(p.id);
    res.json({
      rememberLastWindow: remember,
      saved: saved ? { width: saved.width, height: saved.height, left: saved.left, top: saved.top, maximized: !!saved.maximized, savedAt: saved.savedAt || null } : null,
      note: 'Local .pm-window.json only; no multi-monitor identity or antidetect screen spoofing.',
    });
  }));
  router.get('/browser-engine/update-manager', wrap((req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(browserUpdateManagerReport());
  }));
  router.get('/webdriver', wrap((req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(webDriverBridgeReport());
  }));
  router.post('/profiles/:id/webdriver/start', wrap(async (req, res) => {
    const p = must(req.params.id);
    if (p.browserEngine === 'firefox') throw err(409, 'ChromeDriver bridge is Chromium-only. Use POST /profiles/:id/geckodriver/start for Firefox marionette sessions.');
    const row = engine.runInfo(req.params.id);
    if (!row?.cdp_port) throw err(409, 'WebDriver bridge requires a running automation session (CDP port). Manual native launches cannot attach.');
    const launch = engine.automationLaunch?.(p.id);
    if (startingWebDriver.has(p.id) || automationSessions(p.id, launch).sessions.some(session => ['ready', 'stopping'].includes(session.status))) {
      throw err(409, 'This profile already has an automation session or a bridge starting.');
    }
    startingWebDriver.add(p.id);
    try { res.json(await startWebDriverBridge(p.id, `127.0.0.1:${row.cdp_port}`)); }
    finally { startingWebDriver.delete(p.id); }
  }));
  router.post('/profiles/:id/firefox/command', wrap(async (req, res) => {
    const profile = must(req.params.id);
    if (profile.browserEngine !== 'firefox') throw err(400, 'Choose a Firefox profile');
    assertProfileOperationAvailable(profile.id);
    assertWorkspaceAccess(profile.workspaceId);
    res.json(await firefoxAutomationCommand(profile.id, req.body?.method, req.body?.params || {}));
  }));
  router.get('/office/cookie-editor', (req,res) => res.json(COOKIE_EDITOR));
  router.get('/profiles/:id/cookie-editor', wrap((req,res) => {
    const profile=must(req.params.id);
    if(engine.isRunning(profile.id)) throw err(409,'Stop this profile before inspecting persisted extension state');
    res.json(cookieEditorStatus(userDataDir(profile.id),profile.browserEngine));
  }));
  router.post('/profiles/:id/cookie-editor/setup', wrap(async (req,res) => {
    const profile=must(req.params.id);
    if(req.body?.confirm!==true) throw err(400,'Confirm opening the official extension store in this profile');
    if(engine.isRunning(profile.id)) throw err(409,'Stop this profile first so the official store opens in the correct isolated profile');
    const store=COOKIE_EDITOR[profile.browserEngine||'chromium'];
    await doLaunch(profile.id,{headless:false,url:store.url},{allowOverride:false});
    res.json({opened:true,installed:false,manualActionRequired:true,url:store.url,message:'Complete installation in the browser. Stop it and inspect persisted state afterward.'});
  }));
  router.post('/profiles/:id/cookies/export-encrypted', wrap(async(req,res)=>{
    must(req.params.id);rejectPassphraseQuery(req);
    const data=await cookieList(req.params.id);
    const body=encryptCookies({profileId:req.params.id,engine:data.engine,cookies:data.cookies,passphrase:req.body.passphrase,confirmSensitive:req.body.confirmSensitive});
    res.set({'Content-Type':'application/octet-stream','Cache-Control':'no-store','Content-Disposition':'attachment; filename="cookies.azwc"'});res.send(body);
  }));
  router.post('/profiles/:id/cookies/import-encrypted',wrap(async(req,res)=>{
    const profile=cookieMutation(req.params.id);rejectPassphraseQuery(req);
    if(typeof req.body.archive!=='string'||req.body.archive.length>410000||!/^[A-Za-z0-9+/]*={0,2}$/.test(req.body.archive))throw err(400,'Invalid bounded cookie archive');
    const cookies=decryptCookies({bytes:Buffer.from(req.body.archive,'base64'),passphrase:req.body.passphrase,profileId:profile.id,engine:profile.browserEngine||'chromium',confirm:req.body.confirm,confirmTransfer:req.body.confirmTransfer});
    res.json(await importCookiesInto(profile,cookies));
  }));
  router.get('/geckodriver', wrap((req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(geckodriverBridgeReport());
  }));
  router.post('/profiles/:id/geckodriver/start', wrap(async (req, res) => {
    const p = must(req.params.id);
    if (p.browserEngine !== 'firefox') throw err(409, 'Geckodriver bridge is Firefox-only.');
    const row = engine.runInfo(req.params.id);
    if (!row?.cdp_port) throw err(409, 'Geckodriver requires Firefox running with automation (-marionette).');
    res.json(await startGeckodriverBridge(req.params.id, row.cdp_port));
  }));
  router.post('/profiles/:id/geckodriver/stop', wrap((req, res) => {
    must(req.params.id);
    res.json(stopGeckodriverBridge(req.params.id));
  }));
  router.post('/profiles/:id/webdriver/stop', wrap((req, res) => {
    must(req.params.id);
    res.json(stopWebDriverBridge(req.params.id));
  }));
  const sessionLaunch = id => engine.automationLaunch?.(id);
  router.use('/profiles/:id/automation-sessions', (req, res, next) => {
    if (!managedSessions) return res.status(403).json({ error: 'Managed sessions require the desktop UI or the authenticated automation API.' });
    next();
  });
  router.get('/profiles/:id/automation-sessions', wrap((req, res) => {
    const profile = must(req.params.id);
    res.set('Cache-Control', 'no-store');
    res.json(automationSessions(profile.id, sessionLaunch(profile.id)));
  }));
  router.post('/profiles/:id/automation-sessions', wrap((req, res) => {
    const profile = must(req.params.id);
    if (profile.browserEngine !== 'chromium') throw err(409, 'Managed sessions currently support Chromium only.');
    if (!profile.automationEnabled) throw err(409, 'Enable automation in the profile settings first.');
    if (startingWebDriver.has(profile.id) || webDriverBridgeReport().activeSessions.includes(profile.id)) {
      throw err(409, 'Stop the ChromeDriver bridge before starting a managed Playwright session.');
    }
    res.set('Cache-Control', 'no-store');
    res.status(201).json(startAutomationSession(profile.id, sessionLaunch(profile.id)));
  }));
  router.post('/profiles/:id/automation-sessions/:sessionId/cancel', wrap(async (req, res) => {
    const { id } = must(req.params.id);
    res.set('Cache-Control', 'no-store');
    res.json(await cancelAutomationSession(id, req.params.sessionId, () => sessionLaunch(id), () => engine.stop(id)));
  }));
  router.get('/profiles/:id/automation-attach', wrap((req, res) => {
    const p = must(req.params.id);
    const row = engine.runInfo(p.id);
    const desc = buildAttachDescriptor({
      profileId: p.id,
      engine: p.browserEngine,
      cdpPort: row?.cdp_port,
      wsEndpoint: row?.ws_endpoint,
      running: !!row,
    });
    if (!desc.attachable) {
      const code = p.browserEngine === 'firefox' ? 'FIREFOX_NO_CDP' : (!row ? 'NOT_RUNNING' : 'NO_CDP');
      const error = code === 'FIREFOX_NO_CDP'
        ? 'Firefox has no Playwright/Puppeteer CDP attach endpoint'
        : 'Profile is not running with a CDP port';
      return res.status(409).json({ ...desc, code, error });
    }
    res.json(desc);
  }));
  router.get('/profiles/:id/browser-config', wrap((req, res) => {
    res.set('Cache-Control', 'no-store');
    const profile = get(req.params.id);
    if (!profile) throw err(404, 'Profile not found');
    res.json(buildProfileConfigDocument(profile));
  }));
  router.get('/profile-config/schema', wrap((req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(profileConfigJsonSchema());
  }));
  router.post('/profile-config/validate', express.json(), wrap((req, res) => {
    res.set('Cache-Control', 'no-store');
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const config = normalizeProfileConfigInput(body, body);
    res.json({ valid: true, config, warnings: profileConfigWarnings(config) });
  }));
  router.get('/parity-scorecard', wrap((req, res) => res.json(computeParityCoverage())));
  router.get('/hardware', wrap(async (req, res) => res.json(await hardwareReport(null))));
  router.get('/profiles/:id/hardware', wrap(async (req, res) => res.json(await hardwareReport(req.params.id))));
  router.get('/profiles/:id/fingerprint-consistency', wrap(async (req, res) => res.json((await hardwareReport(req.params.id)).consistency)));
  router.post('/profiles/:id/fingerprint-consistency', wrap(async (req, res) => res.json((await hardwareReport(req.params.id, { previous: readPreviousObservation(req.body) })).consistency)));
  router.get('/profiles/:id/cookies', wrap(async (req, res) => res.json(await cookieList(req.params.id))));
  router.get('/profiles/:id/cookies/export', wrap(async (req, res) => {
    const payload = await cookieList(req.params.id);
    res.set('Cache-Control', 'no-store');
    if (payload.engine === 'firefox') res.json(exportGeckoCookiesPayload(payload.cookies));
    else res.json({ version: 1, engine: 'chromium', readOnly: false, cookies: payload.cookies });
  }));
  router.get('/profiles/:id/bookmarks/export', wrap((req, res) => {
    const profile = must(req.params.id);
    assertProfileStoppedForDiskExport(engine.isRunning, profile.id);
    res.set('Cache-Control', 'no-store');
    res.json(exportStoppedProfileBookmarks(userDataDir(profile.id)));
  }));
  router.get('/profiles/:id/bookmarks/export.html', wrap((req, res) => {
    const profile = bookmarkDiskProfile(req.params.id);
    res.set('Cache-Control', 'no-store');
    res.type('text/html').send(bookmarksToNetscapeHtml(userDataDir(profile.id)));
  }));
  // Body: { content: "<file text>" } — Chromium Bookmarks JSON, an AZWAH export or browser-export HTML.
  router.post('/profiles/:id/bookmarks/import', wrap((req, res) => {
    const profile = bookmarkDiskProfile(req.params.id);
    if (typeof req.body?.content !== 'string') throw Object.assign(err(400, 'content must be the bookmarks file text'), { code: 'INVALID_BOOKMARKS' });
    res.json(importBookmarksIntoProfile(userDataDir(profile.id), req.body.content));
  }));
  router.get('/profiles/:id/history/export', wrap((req, res) => {
    const profile = must(req.params.id);
    assertProfileStoppedForDiskExport(engine.isRunning, profile.id);
    const limit = req.query.limit != null ? Number(req.query.limit) : 500;
    res.set('Cache-Control', 'no-store');
    res.json(exportStoppedProfileHistory(userDataDir(profile.id), { limit }));
  }));
  router.post('/profiles/:id/browser/focus', wrap(async (req, res) => {
    must(req.params.id);
    if (!engine.isRunning(req.params.id)) throw err(409, 'Profile is not running.', 'NOT_RUNNING');
    const row = engine.runInfo(req.params.id);
    res.json(await focusRunningBrowserSession({ pid: row?.pid ?? null, cdpPort: row?.cdp_port ?? null }));
  }));
  router.get('/profiles/:id/browser/locate', wrap(async (req, res) => {
    must(req.params.id);
    if (!engine.isRunning(req.params.id)) throw err(409, 'Profile is not running.', 'NOT_RUNNING');
    const row = engine.runInfo(req.params.id);
    res.json(await locateRunningBrowserSession({ pid: row?.pid ?? null, cdpPort: row?.cdp_port ?? null }));
  }));
  router.get('/adb', wrap((req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(adbAdapterReport());
  }));
  router.get('/adb/devices', wrap((req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(listAdbDevices());
  }));
  router.get('/adb/diagnostics', wrap((req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(adbDiagnostics());
  }));
  router.get('/adb/selection', wrap((req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({ selectedSerial: getSelectedAdbSerial() });
  }));
  router.put('/adb/selection', wrap((req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(setSelectedAdbSerial(req.body?.serial ?? null));
  }));
  router.get('/adb/devices/:serial/info', wrap((req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(getAdbDeviceInfo(req.params.serial));
  }));
  router.post('/adb/connect', wrap((req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(connectAdbTarget(req.body?.serial || req.body?.target));
  }));
  router.post('/adb/disconnect', wrap((req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(disconnectAdbTarget(req.body?.serial || req.body?.target || ''));
  }));
  router.get('/automation-drivers', wrap((req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(automationDriversReport());
  }));
  router.post('/automation-drivers/install', wrap(async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const which = req.body?.driver === 'chromedriver' || req.body?.driver === 'geckodriver' ? req.body.driver : 'both';
    res.json(await installAutomationDrivers(which, { confirm: !!req.body?.confirm }));
  }));
  router.post('/profiles/:id/cookies/import', wrap(async (req, res) => {
    const profile = cookieMutation(req.params.id);
    const cookies = Array.isArray(req.body) ? req.body : req.body.cookies;
    res.json(await importCookiesInto(profile, cookies));
  }));
  router.post('/profiles/:id/cookies/clear', wrap((req, res) => {
    const profile = cookieMutation(req.params.id);
    if (req.body.confirm === 'clear-all') return res.json(clearProfileCookies(userDataDir(profile.id), { all: true }));
    if (req.body.confirm === 'clear-selected') return res.json(clearProfileCookies(userDataDir(profile.id), { selected: validateClearSelection(req.body.cookies) }));
    throw err(400, 'confirm must be clear-all or clear-selected');
  }));
  router.post('/backup', wrap((req, res) => {
    rejectPassphraseQuery(req);
    const encrypting = req.body?.encrypt === true;
    if (!encrypting && req.body?.passphrase) throw err(400, 'Passphrase was set without encrypt:true');
    const body = encrypting ? createEncryptedBackup(req.body.passphrase) : createBackup();
    const filename = encrypting ? 'profile-manager-backup.pmbe' : 'profile-manager-backup.pmb';
    res.set({ 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename="${filename}"`, 'Cache-Control': 'no-store', 'X-Backup-Contains': 'proxy-secrets', 'X-Backup-Encrypted': encrypting ? 'aes-256-gcm' : 'none' });
    res.send(body);
  }));
  router.post('/backup/inspect', express.raw({ limit: '64mb', type: () => true }), wrap((req, res) => {
    rejectPassphraseQuery(req);
    if (!Buffer.isBuffer(req.body) || !req.body.length) throw err(400, 'backup body is required');
    res.json(inspectBackup(req.body, { passphrase: req.get('x-backup-passphrase') || undefined }));
  }));
  router.post('/backup/restore', express.raw({ limit: '64mb', type: () => true }), wrap((req, res) => {
    rejectPassphraseQuery(req);
    if (!Buffer.isBuffer(req.body) || !req.body.length) throw err(400, 'backup body is required');
    const profileIds = req.query.profileIds || req.get('x-backup-profile-ids') || undefined;
    res.json(restoreBackup(req.body, {
      collision: String(req.query.collision || 'abort'),
      passphrase: req.get('x-backup-passphrase') || undefined,
      profileIds,
    }));
  }));
  router.post('/workspaces/:id/backup/export-stream', wrap(async (req, res) => {
    rejectPassphraseQuery(req);
    const transfer = await createStreamedWorkspaceBackup(req.params.id, { passphrase: req.body?.passphrase, confirmSensitive: req.body?.confirmSensitive === true, ids: engine.runningIds() });
    try {
      res.set({ 'Content-Type': 'application/octet-stream', 'Content-Length': String(transfer.size), 'Content-Disposition': 'attachment; filename="workspace.pmp"', 'Cache-Control': 'no-store', 'X-Backup-Encrypted': 'aes-256-gcm' });
      await streamPipeline(fs.createReadStream(transfer.file), res);
    } finally { transfer.cleanup(); }
  }));
  router.post('/profiles/:id/backup/export-stream', wrap(async (req, res) => {
    must(req.params.id); rejectPassphraseQuery(req);
    const transfer = await createStreamedPortableBackup(req.params.id, { passphrase: req.body?.passphrase, confirmSensitive: req.body?.confirmSensitive === true, ids: engine.runningIds() });
    try {
      res.set({ 'Content-Type': 'application/octet-stream', 'Content-Length': String(transfer.size), 'Content-Disposition': `attachment; filename="profile-${req.params.id.slice(0, 8)}.pmp"`, 'Cache-Control': 'no-store', 'X-Backup-Encrypted': 'aes-256-gcm', 'X-Backup-Format': 'portable-v2-streamed' });
      await streamPipeline(fs.createReadStream(transfer.file), res);
    } finally { transfer.cleanup(); }
  }));
  for (const action of ['inspect', 'restore']) router.post(`/backup/${action}-stream`, wrap(async (req, res) => {
    rejectPassphraseQuery(req);
    const transfer = await spoolBackupUpload(req);
    try {
      res.json(await processStreamedBackup(transfer, { passphrase: req.get('x-backup-passphrase') || undefined, collision: String(req.query.collision || 'abort'), profileIds: req.query.profileIds || undefined, running: engine.runningIds(), inspect: action === 'inspect', workspaceId: req.query.workspaceId || undefined }));
    } finally { transfer.cleanup(); }
  }));
  router.post('/profiles/:id/backup/export', wrap((req, res) => {
    must(req.params.id);
    rejectPassphraseQuery(req);
    const body = createProfileBackup(req.params.id, { passphrase: req.body?.passphrase, confirmSensitive: req.body?.confirmSensitive === true });
    res.set({
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': `attachment; filename="profile-${req.params.id.slice(0, 8)}.pmp"`,
      'Cache-Control': 'no-store',
      'X-Backup-Contains': 'profile-user-data',
      'X-Backup-Encrypted': 'aes-256-gcm',
      'X-Backup-Format': 'portable-v2',
    });
    res.send(body);
  }));
  router.post('/bulk/jobs', wrap((req, res) => res.status(202).json(startBulkJob(req.body, allowOverride))));
  router.get('/bulk/jobs', wrap((req, res) => res.json(listJobs(req.query.limit))));
  router.get('/bulk/jobs/:id', wrap((req, res) => res.json(getJob(req.params.id))));
  router.post('/batch', wrap(async (req, res) => {
    const outcome = await runBatch(req.body?.operations, batchHandlers(allowOverride));
    if (req.body?.track === true) {
      const jobId = createJob('batch', outcome.results.length);
      for (const item of outcome.results) appendJobItem(jobId, item);
      finishJob(jobId, outcome.ok ? null : 'one or more operations failed');
      outcome.jobId = jobId;
    }
    res.status(outcome.ok ? 200 : 207).json(outcome);
  }));
  router.post('/bulk/import', wrap((req, res) => res.json(bulkImport(req.body))));
  router.post('/bulk/launch', wrap(async (req, res) => res.json(await bulkLaunch(req.body, allowOverride))));
  router.post('/bulk/stop', wrap(async (req, res) => res.json(await bulkStop(req.body))));
  router.post('/bulk/assign', wrap((req, res) => res.json(bulkAssign(req.body))));
}

// ---------------- Proxy library ----------------
const PROXY_TYPES = ['http', 'https', 'socks5'];
function cleanTags(t) { const a = Array.isArray(t) ? t : typeof t === 'string' ? t.split(',') : []; return [...new Set(a.map(x => String(x).trim()).filter(Boolean))].slice(0, 50); }
function validHost(h) {
  h = String(h ?? '').trim();
  if (/^\[[0-9a-fA-F:.]+\]$/.test(h)) return h;                                  // bracketed IPv6
  if (/^(?=.{1,253}$)[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*$/.test(h)) return h;
  throw err(400, 'invalid proxy host');
}
function validPort(p) { const n = Number(p); if (!Number.isInteger(n) || n < 1 || n > 65535) throw err(400, 'invalid proxy port (1-65535)'); return n; }
function validType(t) { if (!PROXY_TYPES.includes(t)) throw err(400, 'proxy type must be http, https or socks5'); return t; }
function createProxyRow({ name, type, host, port, username = '', password = '', tags = [], provider = null, providerRef = null, providerMeta = {} }) {
  const id = crypto.randomUUID(), now = new Date().toISOString();
  type = validType(type); host = validHost(host); port = validPort(port);
  assertProxyCredentials(type, String(username || ''), String(password || ''));
  name = String(name || '').trim() || `${type}://${host}:${port}`;
  if (name.length > 200) throw err(400, 'name too long');
  db.prepare('INSERT INTO proxies (id,name,type,host,port,username,password,tags,provider,provider_ref,provider_meta,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .run(id, name, type, host, port, String(username || ''), encrypt(String(password || '')), JSON.stringify(cleanTags(tags)), provider, providerRef, JSON.stringify(providerMeta || {}), now, now);
  return id;
}
const proxyRow = id => db.prepare('SELECT * FROM proxies WHERE id=?').get(id);
const mustProxy = id => { const r = proxyRow(id); if (!r) throw err(404, 'proxy not found'); return r; };
function safeProviderMeta(raw) {
  let parsed = {};
  try { parsed = JSON.parse(raw || '{}'); } catch { parsed = {}; }
  const out = {};
  for (const [key, value] of Object.entries(parsed || {})) {
    if (/password|passphrase|secret|token|authorization|api[-_]?key/i.test(key)) continue;
    if (value == null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') out[key] = value;
  }
  return out;
}
// A stored manual geo pin for a proxy. Returns a clean {latitude, longitude, accuracy, timezone} or null.
function safeLocationOverride(raw) {
  if (raw == null || raw === '') return null;
  let p; try { p = JSON.parse(raw); } catch { return null; }
  if (!p || typeof p !== 'object') return null;
  const { latitude, longitude } = p;
  if (!Number.isFinite(latitude) || Math.abs(latitude) > 90 || !Number.isFinite(longitude) || Math.abs(longitude) > 180) return null;
  const out = { latitude, longitude };
  // Accuracy radius in metres; default to a city-scale 5 km when unset so the blue dot is not pinpoint-precise.
  out.accuracy = Number.isFinite(p.accuracy) && p.accuracy >= 1 ? Math.min(p.accuracy, 500000) : 5000;
  if (typeof p.timezone === 'string' && /^[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+)+$/.test(p.timezone)) {
    try { out.timezone = new Intl.DateTimeFormat('en', { timeZone: p.timezone }).resolvedOptions().timeZone; } catch { /* drop invalid */ }
  }
  return out;
}
// Validate a manual-pin payload from the API. null/empty clears the pin; otherwise lat+long are required.
function validLocationOverride(body) {
  if (body == null || body === '' || (typeof body === 'object' && Object.keys(body).length === 0)) return null;
  if (typeof body !== 'object') throw err(400, 'location must be an object or null');
  const latitude = Number(body.latitude), longitude = Number(body.longitude);
  if (!Number.isFinite(latitude) || Math.abs(latitude) > 90) throw err(400, 'latitude must be between -90 and 90');
  if (!Number.isFinite(longitude) || Math.abs(longitude) > 180) throw err(400, 'longitude must be between -180 and 180');
  const out = { latitude, longitude };
  if (body.accuracy != null) {
    const accuracy = Number(body.accuracy);
    if (!Number.isFinite(accuracy) || accuracy < 1 || accuracy > 500000) throw err(400, 'accuracy must be 1..500000 metres');
    out.accuracy = accuracy;
  }
  if (body.timezone != null && body.timezone !== '') {
    if (typeof body.timezone !== 'string' || !/^[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+)+$/.test(body.timezone)) throw err(400, 'invalid IANA timezone');
    try { out.timezone = new Intl.DateTimeFormat('en', { timeZone: body.timezone }).resolvedOptions().timeZone; }
    catch { throw err(400, 'unsupported IANA timezone'); }
  }
  return out;
}
function publicProxy(r) {
  if (!r) return r;
  return { id: r.id, name: r.name, type: r.type, host: r.host, port: r.port, username: r.username, hasPassword: !!r.password, tags: JSON.parse(r.tags),
    provider: r.provider || null, providerRef: r.provider_ref || null, providerMeta: safeProviderMeta(r.provider_meta),
    // Manual geo pin for this proxy's exit, or null to detect automatically. When set it overrides GeoIP at launch.
    location: safeLocationOverride(r.location_override),
    lastTest: { status: r.last_test_status ?? null, ip: r.last_test_ip ?? null, latencyMs: r.last_test_latency_ms ?? null, error: r.last_test_error ?? null, testedAt: r.last_tested_at ?? null },
    // Recent health checks (oldest→newest) for the card sparkline. A small bounded slice, not the full history.
    latencySeries: db.prepare('SELECT status, latency_ms AS latencyMs, tested_at AS testedAt FROM proxy_checks WHERE proxy_id=? ORDER BY tested_at DESC LIMIT 14').all(r.id).reverse(),
    trafficPolicy: getTrafficPolicy(r.id),
    assignedProfiles: db.prepare('SELECT COUNT(*) n FROM profiles WHERE proxy_id=?').get(r.id).n, createdAt: r.created_at, updatedAt: r.updated_at };
}
function listProxies({ q = '', tag = '', status = '' } = {}) {
  let l = db.prepare('SELECT * FROM proxies ORDER BY created_at DESC, rowid DESC').all();
  if (q) { const s = String(q).toLowerCase(); l = l.filter(r => [r.name, r.host, r.username, ...JSON.parse(r.tags)].join(' ').toLowerCase().includes(s)); }
  if (tag) l = l.filter(r => JSON.parse(r.tags).includes(tag));
  if (status === 'untested') l = l.filter(r => !r.last_test_status); else if (status) l = l.filter(r => r.last_test_status === status);
  return l.map(publicProxy);
}
function patchProxy(id, b) {
  const r = mustProxy(id);
  const next = { name: r.name, type: r.type, host: r.host, port: r.port, username: r.username, password: r.password, tags: JSON.parse(r.tags) };
  if ('name' in b) { next.name = String(b.name || '').trim() || `${next.type}://${next.host}:${next.port}`; if (next.name.length > 200) throw err(400, 'name too long'); }
  if ('type' in b) next.type = validType(b.type);
  if ('host' in b) next.host = validHost(b.host);
  if ('port' in b) next.port = validPort(b.port);
  if ('username' in b) next.username = String(b.username ?? '');
  if ('password' in b) next.password = encrypt(String(b.password ?? ''));
  if ('tags' in b) next.tags = cleanTags(b.tags);
  assertProxyCredentials(next.type, next.username, 'password' in b ? String(b.password ?? '') : null);
  const endpointChanged = ['type', 'host', 'port', 'username'].some(k => next[k] !== r[k]) || 'password' in b;
  db.prepare(`UPDATE proxies SET name=?,type=?,host=?,port=?,username=?,password=?,tags=?,updated_at=?${endpointChanged ? ',last_test_status=NULL,last_test_ip=NULL,last_test_latency_ms=NULL,last_test_error=NULL,last_tested_at=NULL' : ''} WHERE id=?`)
    .run(next.name, next.type, next.host, next.port, next.username, next.password, JSON.stringify(next.tags), new Date().toISOString(), id);
  // The manual geo pin is independent of the endpoint: set it, change it, or clear it (location: null) without a re-test.
  if ('location' in b) {
    const pin = validLocationOverride(b.location);
    db.prepare('UPDATE proxies SET location_override=?, updated_at=? WHERE id=?').run(pin ? JSON.stringify(pin) : null, new Date().toISOString(), id);
  }
  return publicProxy(proxyRow(id));
}
function deleteProxy(id, force) {
  mustProxy(id);
  const assigned = db.prepare('SELECT id, name FROM profiles WHERE proxy_id=?').all(id);
  if (assigned.length && !force) throw Object.assign(err(409, `Proxy is assigned to ${assigned.length} profile(s). Unassign it first or pass ?force=1.`), { code: 'PROXY_IN_USE', extra: { assignedProfiles: assigned } });
  db.transaction(() => { db.prepare('UPDATE profiles SET proxy_id=NULL WHERE proxy_id=?').run(id); db.prepare('DELETE FROM proxies WHERE id=?').run(id); })();
}
function duplicateProxy(id, { name, asTemplate = false, stripTemplate = false } = {}) {
  const r = mustProxy(id);
  let password = '';
  try { password = decrypt(r.password); } catch { password = ''; }
  let tags = [...JSON.parse(r.tags || '[]')];
  if (stripTemplate) tags = tags.filter(t => t !== 'template');
  if (asTemplate && !tags.includes('template')) tags.push('template');
  const label = String(name || `${r.name} (copy)`).trim().slice(0, 200) || `${r.type}://${r.host}:${r.port}`;
  const newId = createProxyRow({
    name: label,
    type: r.type,
    host: r.host,
    port: r.port,
    username: r.username,
    password,
    tags,
    provider: r.provider,
    providerRef: null,
    providerMeta: JSON.parse(r.provider_meta || '{}'),
  });
  copyTrafficPolicy(id, newId);
  return publicProxy(proxyRow(newId));
}
function assignProxy(profileId, proxyId) {
  const p = must(profileId);
  if (proxyId !== null && typeof proxyId !== 'string') throw err(400, 'proxyId must be a string or null');
  if (proxyId) {
    const px = mustProxy(proxyId);
    assertNotPausedTemplate(JSON.parse(px.tags || '[]'));
  }
  db.prepare('UPDATE profiles SET proxy_id=?, updated_at=? WHERE id=?').run(proxyId, new Date().toISOString(), profileId);
  const out = publicP(get(profileId));
  if (p.running) out.appliesOnNextLaunch = true;
  return out;
}

// Import: host:port | host:port:user | host:port:user: | host:port:user:pass | scheme://[user:pass@]host:port | [ipv6]:port
export { parseProxyLine };
function maskLine(line, parsed) {
  if (!parsed?.password) return line.trim();
  const t = line.trim();
  return t.includes('://') ? t.replace(/(:\/\/[^:@\/]*:)[^@\/]*@/, '$1***@') : t.split(':').slice(0, 3).join(':') + ':***';
}
function importProxies(b) {
  const text = typeof b.text === 'string' ? b.text : null;
  if (text === null) throw err(400, 'text (string) is required');
  const defaultType = b.defaultType === undefined ? 'http' : validType(b.defaultType);
  const tags = cleanTags(b.tags);
  const lines = text.split(/\r?\n/);
  if (lines.length > 1000) throw err(400, 'at most 1000 lines per import');
  const results = []; let created = 0, duplicates = 0, failed = 0;
  lines.forEach((raw, i) => {
    if (!raw.trim() || raw.trim().startsWith('#')) return;
    let parsed = null;
    try {
      parsed = parseProxyLine(raw, defaultType);
      const type = validType(parsed.type), host = validHost(parsed.host), port = validPort(parsed.port);
      const dup = db.prepare('SELECT id FROM proxies WHERE type=? AND host=? AND port=? AND username=?').get(type, host, port, parsed.username);
      if (dup) { duplicates++; results.push({ line: i + 1, input: maskLine(raw, parsed), ok: true, id: dup.id, duplicate: true }); return; }
      const id = createProxyRow({ ...parsed, type, host, port, tags });
      created++; results.push({ line: i + 1, input: maskLine(raw, parsed), ok: true, id, duplicate: false });
    } catch (e) { failed++; results.push({ line: i + 1, input: maskLine(raw, parsed), ok: false, error: e.message }); }
  });
  return { created, duplicates, failed, results };
}

// Real request through the proxy to an IP-echo service, with classified errors.
export function classifyProxyError(e) {
  const code = e?.code || '', msg = String(e?.message || e || '');
  if (code === 'PROXY_REFUSED') return 'proxy_refused';
  if (/407|auth(entication)? (failed|required)|Socks5 Authentication failed|authentication/i.test(msg) || code === 'PROXY_AUTH') return 'auth_failed';
  if (code === 'ECONNREFUSED' || /ECONNREFUSED/.test(msg)) return 'connect_refused';
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN' || /ENOTFOUND|EAI_AGAIN|getaddrinfo/.test(msg)) return 'dns';
  if (code === 'ETIMEDOUT' || code === 'PROXY_TIMEOUT' || /timed? ?out/i.test(msg)) return 'timeout';
  if (/socks|handshake|Parse Error|HPE_|wrong version number|packet length too long|unknown protocol|invalid response|Bad response|EPROTO|ERR_SSL/i.test(msg) || /^HPE_|^ERR_SSL|EPROTO/.test(code)) return 'protocol_unsupported';
  // The proxy accepted the connection and then dropped it (reset, closed before answering, hung up).
  if (['ECONNRESET', 'EPIPE', 'ECONNABORTED'].includes(code) || /ECONNRESET|EPIPE|socket hang up|ended before receiving CONNECT|disconnected before secure TLS|socket closed/i.test(msg)) return 'connection_reset';
  return 'unknown';
}
const PROXY_TEST_MESSAGES = {
  timeout: ms => `No response from proxy within ${ms} ms`,
  auth_failed: () => 'Proxy authentication failed. Check the saved username and password.',
  connect_refused: () => 'The proxy host refused the connection. Check the port and that the proxy is online.',
  connection_reset: () => 'The proxy accepted the connection and then dropped it. Check the port, the protocol (HTTP or SOCKS5) and that the proxy allows this computer\u2019s IP.',
};
export async function runProxyTest(px, { targets: targetList } = {}) {
  const timeoutMs = Number(process.env.PM_PROXY_TEST_TIMEOUT_MS || 10000);
  const auth = px.username ? `${encodeURIComponent(px.username)}:${encodeURIComponent(px.password)}@` : '';
  const host = px.host;
  const authority = host.includes(':') && !host.startsWith('[') ? `[${host}]` : host;
  const scheme = px.type === 'socks5' ? 'socks5h' : px.type;
  const url = `${scheme}://${auth}${authority}:${px.port}`; // https = TLS to the proxy itself
  // One IP-echo service is not the proxy: when the proxy connects but a service does not answer, the next one is tried.
  const targets = targetList || (process.env.PROXY_TEST_URL ? [process.env.PROXY_TEST_URL] : EXIT_ENDPOINTS);
  const t0 = Date.now();
  // Resolve the proxy host first so DNS problems are reported as `dns` rather than a generic timeout.
  if (!/^\[|^\d+\.\d+\.\d+\.\d+$/.test(host)) {
    const dnsErr = await Promise.race([
      dns.lookup(host).then(() => null, e => e),
      new Promise(r => setTimeout(() => r(Object.assign(new Error(`DNS lookup for ${host} timed out`), { code: 'EAI_AGAIN' })), timeoutMs)),
    ]);
    if (dnsErr) return { ok: false, ip: null, error: 'dns', message: `Cannot resolve proxy host ${host}: ${dnsErr.code || dnsErr.message}`, latencyMs: Date.now() - t0 };
  }
  // `viaProxy` is true once the proxy has answered the CONNECT with 200: from then on a failure belongs to the
  // destination (the IP-echo service), not to the proxy.
  const attempt = target => new Promise(resolve => {
    const agent = px.type === 'socks5' ? new SocksProxyAgent(url, { timeout: timeoutMs }) : new HttpsProxyAgent(url, { timeout: timeoutMs, rejectUnauthorized: !proxyTestInsecureTls() });
    let settled = false, connectStatus = null;
    const done = v => { if (!settled) { settled = true; clearTimeout(hard); resolve({ latencyMs: Date.now() - t0, ...v }); } };
    const fail = e => {
      const error = classifyProxyError(e);
      const reached = px.type !== 'socks5' && connectStatus === 200;
      done({ ok: false, ip: null, error, message: (PROXY_TEST_MESSAGES[error] || (() => `Proxy connection failed (${error}).`))(timeoutMs), viaProxy: reached });
    };
    const hard = setTimeout(() => { req.destroy(); fail(Object.assign(new Error('timeout'), { code: 'PROXY_TIMEOUT' })); }, timeoutMs);
    const req = (target.startsWith('https') ? https : http).get(target, { agent }, resp => {
      let body = ''; resp.on('data', d => { if (body.length < 4096) body += d; });
      resp.on('end', () => {
        if (resp.statusCode === 407) return fail(Object.assign(new Error('Proxy authentication required (407)'), { code: 'PROXY_AUTH' }));
        // An HTTP proxy that does not answer the CONNECT with 200 (502, 503, 403, 429, ...) is refusing the tunnel; that reply
        // is the proxy's, not the IP-echo service's.
        if (connectStatus != null && connectStatus !== 200) return done({ ok: false, ip: null, error: 'proxy_refused', status: connectStatus, viaProxy: false,
          message: `The proxy refused to open the connection (HTTP ${connectStatus}). It may be out of traffic, rate-limited, blocking this destination or not allowing this computer\u2019s IP.` });
        if (resp.statusCode !== 200) return done({ ok: false, ip: null, error: 'lookup_failed', status: resp.statusCode, viaProxy: true, message: `The proxy connected, but the IP lookup service answered HTTP ${resp.statusCode}.` });
        let ip = null;
        try { ip = JSON.parse(body).ip ?? null; } catch { ip = body.trim().split(/\s/)[0] || null; }
        ip = publicIp(ip);
        if (!ip) return done({ ok: false, ip: null, error: 'lookup_failed', viaProxy: true, message: 'The proxy connected, but did not return a verified public IP.' });
        done({ ok: true, ip, error: null, message: null, status: resp.statusCode });
      });
      resp.on('error', fail);
    });
    req.on('proxyConnect', connect => { connectStatus = connect?.statusCode ?? null; });
    req.on('error', fail);
  });
  let last = null;
  for (const target of targets) {
    last = await attempt(target);
    if (last.ok) return last;
    // Only a destination-side failure (the proxy connected, the service did not answer usably) is worth another service.
    if (!(last.viaProxy || last.error === 'lookup_failed')) break;
  }
  if (last.viaProxy && targets.length > 1) {
    return { ...last, error: 'lookup_failed', inconclusive: true,
      message: `The proxy connected, but none of the ${targets.length} IP lookup services answered usably (${last.message.replace(/\.$/, '')}). The proxy itself may be fine; try again later.` };
  }
  if (last.error === 'lookup_failed') last.inconclusive = true;
  return last;
}
async function testLibraryProxy(id, previewLocation = false) {
  const r = mustProxy(id);
  let password;
  try { password = decrypt(r.password); } catch (e) { throw Object.assign(err(500, 'Cannot decrypt this proxy\'s password: ' + e.message + '. Re-enter it.'), { code: e.code }); }
  const proxy = { id, revision: r.updated_at, type: r.type, host: r.host, port: r.port, username: r.username, password };
  const res = await runProxyTest(proxy);
  const testedAt = new Date().toISOString();
  if (res.inconclusive) {
    // The proxy connected but no IP lookup service answered: that says nothing about the proxy, so it is not marked failed
    // (a failed mark shows "proxy failed" and stops Strict profiles from launching). The earlier verdict stays.
    db.prepare('UPDATE proxies SET last_test_error=?, last_tested_at=? WHERE id=?').run(res.error, testedAt, id);
  } else {
    db.prepare('UPDATE proxies SET last_test_status=?, last_test_ip=?, last_test_latency_ms=?, last_test_error=?, last_tested_at=? WHERE id=?')
      .run(res.ok ? 'ok' : 'failed', res.ip, res.latencyMs, res.error, testedAt, id);
    db.prepare('INSERT INTO proxy_checks (proxy_id, status, latency_ms, error, tested_at) VALUES (?,?,?,?,?)').run(id, res.ok ? 'ok' : 'failed', res.latencyMs, res.error, testedAt);
  }
  db.prepare('DELETE FROM proxy_checks WHERE proxy_id=? AND id NOT IN (SELECT id FROM proxy_checks WHERE proxy_id=? ORDER BY id DESC LIMIT 50)').run(id, id);
  let location, locationError;
  if (previewLocation && res.ok) {
    try { location = await resolveProxyLocation(proxy, { credentials: geoIpCredentials }); }
    catch (error) { locationError = error.message; }
  }
  return { ok: res.ok, ip: res.ip, latencyMs: res.latencyMs, error: res.error, message: res.message, inconclusive: res.inconclusive || undefined, location, locationError,
    network: await exitNetwork(res), proxy: publicProxy(proxyRow(id)) };
}
// Which network the exit IP belongs to (offline DB-IP ASN Lite). Diagnosis only.
async function exitNetwork(res) {
  if (!res.ok || !res.ip) return undefined;
  try { return await lookupDbipNetwork(res.ip); }
  catch (error) { return { ip: res.ip, error: error.code || 'PROXY_NETWORK_UNAVAILABLE' }; }
}
// Legacy ad-hoc test (inline proxy object, not saved)
async function testProxy(px) {
  px = cleanProxy(px);
  if (!px) throw err(400, 'no proxy configured');
  const res = await runProxyTest(px);
  return { ...res, network: await exitNetwork(res) };
}

// Routes shared by /api and /api/v1
function mountExtensionRoutes(r) {
  r.get('/extensions', (req, res) => res.json(listExtensions()));
  r.get('/gecko-extensions', wrap((req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({ report: geckoExtensionReport(), items: listGeckoExtensions().map(row => publicExtension(row)) });
  }));
  r.post('/gecko-extensions/import', wrap((req, res) => {
    const p = req.body?.path ?? req.body?.sourcePath;
    const row = String(p || '').toLowerCase().endsWith('.xpi')
      ? importXpiGeckoExtension(p)
      : importUnpackedGeckoExtension(p);
    res.status(201).json(publicExtension(row));
  }));
  r.post('/profiles/:id/gecko-extensions/:extensionId/install', wrap(async (req, res) => {
    must(req.params.id); res.json(await installGeckoExtension(req.params.id, req.params.extensionId, req.body || {}));
  }));
  r.post('/profiles/:id/gecko-extensions/:extensionId/remove', wrap(async (req, res) => {
    must(req.params.id); res.json(await removeGeckoExtension(req.params.id, req.params.extensionId, req.body || {}));
  }));
  r.get('/profiles/:id/gecko-extensions', wrap((req, res) => {
    const p = must(req.params.id);
    if (p.browserEngine !== 'firefox') throw err(400, 'Profile is not Firefox');
    const profileDir = geckoUserDataDir(p.id, userDataDir);
    res.json({ profileId: p.id, ...readGeckoProfileExtensions(profileDir) });
  }));
  r.patch('/profiles/:id/gecko-extensions/:geckoId', wrap((req, res) => {
    const p = must(req.params.id);
    if (p.browserEngine !== 'firefox') throw err(400, 'Profile is not Firefox');
    if (!('enabled' in req.body) || typeof req.body.enabled !== 'boolean') throw err(400, 'enabled boolean required');
    const profileDir = geckoUserDataDir(p.id, userDataDir);
    res.json(setGeckoProfileExtensionEnabled(profileDir, req.params.geckoId, req.body.enabled));
  }));
  r.get('/human-input', wrap((req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(humanInputReport());
  }));
  r.get('/profiles/:id/human-input/status', wrap((req, res) => {
    must(req.params.id);
    res.json(getHumanInputStatus(req.params.id));
  }));
  r.post('/profiles/:id/human-input/cancel', wrap((req, res) => {
    must(req.params.id);
    res.json(cancelHumanInput(req.params.id));
  }));
  r.post('/profiles/:id/human-input', wrap(async (req, res) => {
    must(req.params.id);
    const text = req.body?.text;
    if (typeof text !== 'string' || !text.trim()) throw err(400, 'text is required');
    res.json(await typeHumanTextForProfile(req.params.id, text, {
      wpm: req.body?.wpm,
      jitterMs: req.body?.jitterMs,
      selector: req.body?.selector,
      deterministic: req.body?.deterministic,
    }));
  }));
  r.post('/extensions/import', wrap((req, res) => res.status(201).json(importUnpackedExtension(req.body?.path ?? req.body?.sourcePath))));
  r.get('/extensions/:id', wrap((req, res) => res.json(publicExtension(mustExtension(req.params.id)))));
  r.delete('/extensions/:id', wrap((req, res) => {
    deleteExtension(req.params.id, req.query.force === '1' || req.query.force === 'true');
    res.status(204).end();
  }));
  r.post('/profiles/:id/extensions', wrap((req, res) => {
    const p = must(req.params.id);
    if (!req.body || typeof req.body.extensionId !== 'string') throw err(400, 'extensionId is required');
    const enabled = 'enabled' in req.body ? req.body.enabled : true;
    if (typeof enabled !== 'boolean') throw err(400, 'enabled must be a boolean');
    assignExtension(p.id, req.body.extensionId, enabled);
    const out = publicP(get(p.id));
    if (p.running) out.appliesOnNextLaunch = true;
    res.status(201).json(out);
  }));
  r.patch('/profiles/:id/extensions/:extensionId', wrap((req, res) => {
    const p = must(req.params.id);
    if (!req.body || !('enabled' in req.body)) throw err(400, 'enabled is required');
    setExtensionEnabled(p.id, req.params.extensionId, req.body.enabled);
    const out = publicP(get(p.id));
    if (p.running) out.appliesOnNextLaunch = true;
    res.json(out);
  }));
  r.delete('/profiles/:id/extensions/:extensionId', wrap((req, res) => {
    const p = must(req.params.id);
    unassignExtension(p.id, req.params.extensionId);
    const out = publicP(get(p.id));
    if (p.running) out.appliesOnNextLaunch = true;
    res.json(out);
  }));
}
function mountProxyRoutes(r) {
  r.get('/proxies/groups', wrap((req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(proxyTagGroups());
  }));
  r.get('/proxies/library/analytics', wrap((req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(proxyHealthAnalytics());
  }));
  r.get('/proxies/templates', wrap((req, res) => {
    res.json(listProxies({ ...req.query, tag: 'template' }));
  }));
  r.post('/proxies/templates', wrap((req, res) => {
    const body = { ...(req.body || {}), tags: cleanTags([...(Array.isArray(req.body?.tags) ? req.body.tags : []), 'template']) };
    const id = createProxyRow(body);
    if (req.body?.trafficPolicy) saveTrafficPolicy(id, req.body.trafficPolicy);
    res.status(201).json(publicProxy(proxyRow(id)));
  }));
  r.patch('/proxies/templates/:id', wrap((req, res) => {
    const row = mustProxy(req.params.id);
    if (!JSON.parse(row.tags || '[]').includes('template')) throw err(400, 'Proxy is not a template preset', 'NOT_TEMPLATE');
    res.json(patchProxy(req.params.id, req.body));
  }));
  r.delete('/proxies/templates/:id', wrap((req, res) => {
    const row = mustProxy(req.params.id);
    if (!JSON.parse(row.tags || '[]').includes('template')) throw err(400, 'Proxy is not a template preset', 'NOT_TEMPLATE');
    deleteProxy(req.params.id, req.query.force === '1' || req.query.force === 'true');
    res.status(204).end();
  }));
  r.post('/proxies/templates/:id/instantiate', wrap((req, res) => {
    const row = mustProxy(req.params.id);
    if (!JSON.parse(row.tags || '[]').includes('template')) throw err(400, 'Proxy is not a template preset', 'NOT_TEMPLATE');
    res.status(201).json(duplicateProxy(req.params.id, { name: req.body?.name, stripTemplate: true }));
  }));
  r.post('/proxies/test-batch', wrap(async (req, res) => {
    const ids = req.body?.ids;
    if (!Array.isArray(ids) || !ids.length || ids.length > 50) throw err(400, 'ids must be an array of 1-50 proxy ids');
    const results = [];
    for (const id of ids) {
      try { results.push({ id, ok: true, ...(await testLibraryProxy(id)) }); }
      catch (e) { results.push({ id, ok: false, error: e.message, code: e.code || null }); }
    }
    res.json({ tested: ids.length, ok: results.filter(r => r.ok && r.status !== 'failed').length, results });
  }));
  r.get('/proxies/library/summary', wrap((req, res) => {
    const rows = db.prepare('SELECT tags, last_test_status, provider FROM proxies').all();
    let templates = 0;
    let testedOk = 0;
    let testedFailed = 0;
    const providers = new Set();
    for (const row of rows) {
      const tags = JSON.parse(row.tags || '[]');
      if (tags.includes('template')) templates += 1;
      if (row.last_test_status === 'ok') testedOk += 1;
      if (row.last_test_status === 'failed') testedFailed += 1;
      if (row.provider) providers.add(row.provider);
    }
    res.json({ total: rows.length, templates, testedOk, testedFailed, providerAccounts: providers.size });
  }));
  r.post('/proxies/traffic/measure', wrap(async (req, res) => {
    const proxyId = req.body?.proxyId || null;
    if (proxyId) mustProxy(proxyId);
    res.status(201).json(await measureTrafficScript({
      scriptId: req.body?.scriptId,
      requests: req.body?.requests,
      policy: req.body?.policy,
      proxyId,
    }));
  }));
  r.get('/proxies/traffic/savings', wrap((req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(compareTrafficSavings(req.query.baseline, req.query.controlled));
  }));
  r.get('/proxies/traffic/sessions/:id', wrap((req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(getTrafficSession(req.params.id));
  }));
  r.get('/proxies', (req, res) => res.json(listProxies(req.query)));
  r.post('/proxies', wrap((req, res) => {
    const id = createProxyRow(req.body || {});
    if (req.body?.trafficPolicy) saveTrafficPolicy(id, req.body.trafficPolicy);
    res.status(201).json(publicProxy(proxyRow(id)));
  }));
  r.post('/proxies/import', wrap((req, res) => res.json(importProxies(req.body))));
  r.get('/proxies/:id/traffic-policy', wrap((req, res) => {
    mustProxy(req.params.id);
    res.json(getTrafficPolicy(req.params.id));
  }));
  r.put('/proxies/:id/traffic-policy', wrap((req, res) => {
    mustProxy(req.params.id);
    res.json(saveTrafficPolicy(req.params.id, req.body || {}));
  }));
  r.get('/proxies/:id', wrap((req, res) => res.json(publicProxy(mustProxy(req.params.id)))));
  r.patch('/proxies/:id', wrap((req, res) => res.json(patchProxy(req.params.id, req.body))));
  r.delete('/proxies/:id', wrap((req, res) => { deleteProxy(req.params.id, req.query.force === '1' || req.query.force === 'true'); res.status(204).end(); }));
  r.post('/proxies/:id/duplicate', wrap((req, res) => res.status(201).json(duplicateProxy(req.params.id, req.body || {}))));
  r.post('/proxies/:id/test', wrap(async (req, res) => res.json(await testLibraryProxy(req.params.id, req.query.location === '1'))));
  r.get('/proxies/:id/checks', wrap((req, res) => {
    mustProxy(req.params.id);
    res.json(db.prepare('SELECT status, latency_ms AS latencyMs, error, tested_at AS testedAt FROM proxy_checks WHERE proxy_id=? ORDER BY tested_at ASC, id ASC').all(req.params.id));
  }));
  r.post('/profiles/:id/proxy', wrap((req, res) => {
    if (!('proxyId' in req.body)) throw err(400, 'proxyId is required (string or null)');
    res.json(assignProxy(req.params.id, req.body.proxyId));
  }));
  r.post('/profiles/:id/proxy/switch', wrap((req, res) => {
    must(req.params.id);
    const mode = req.body?.mode;
    if (mode === 'direct') return res.json(assignProxy(req.params.id, null));
    if (mode === 'library') {
      if (!req.body?.proxyId) throw err(400, 'proxyId is required for library mode');
      return res.json(assignProxy(req.params.id, req.body.proxyId));
    }
    throw err(400, 'mode must be direct or library');
  }));
}
function mountTeam(router) {
  // Team roster + per-workspace share roles for the encrypted sync relay. A device access token is returned in
  // plaintext ONLY by the create and rotate routes, once; it is stored hashed and never read back.
  router.get('/team/members', wrap((req, res) => { res.set('Cache-Control', 'no-store'); res.json(listMembers()); }));
  router.get('/team/members/:id', wrap((req, res) => {
    const m = getMember(req.params.id);
    if (!m) throw err(404, 'Member not found');
    res.set('Cache-Control', 'no-store'); res.json(m);
  }));
  router.post('/team/members', wrap((req, res) => { res.set('Cache-Control', 'no-store'); res.status(201).json(createMember(req.body || {})); }));
  router.patch('/team/members/:id', wrap((req, res) => res.json(updateMember(req.params.id, req.body || {}))));
  router.delete('/team/members/:id', wrap((req, res) => { deleteMember(req.params.id); res.status(204).end(); }));
  router.post('/team/members/:id/token/rotate', wrap((req, res) => { res.set('Cache-Control', 'no-store'); res.json(rotateToken(req.params.id)); }));
  router.post('/team/members/:id/token/revoke', wrap((req, res) => res.json(revokeToken(req.params.id))));
  router.put('/team/members/:id/workspaces/:workspaceId', wrap((req, res) => {
    const role = req.body?.role ?? null;
    res.json(setWorkspaceRole(req.params.id, req.params.workspaceId, role));
  }));
  // The principals the relay would authorise right now, for the sync setup screen. Hashes only, never tokens.
  router.get('/team/principals', wrap((req, res) => { res.set('Cache-Control', 'no-store'); res.json(syncPrincipals()); }));
}

function mountWorkspace(router) {
  router.post('/workspaces/:id/sync/push', wrap(async (req, res) => {
    res.json(await pushWorkspaceSnapshot(req.params.id, req.body || {}));
  }));
  router.post('/workspaces/sync/pull', wrap(async (req, res) => {
    res.json(await pullWorkspaceSnapshot(req.body || {}));
  }));
  router.get('/workspaces/vault-status', wrap((req, res) => res.json({ vaultStorageAvailable: vaultStorageAvailable(), backend: encryptionStatus().backend })));
  router.get('/workspaces', wrap((req, res) => res.json(listWorkspaces({ q: req.query.q }))));
  router.post('/workspaces', wrap((req, res) => res.status(201).json(createWorkspace(req.body || {}))));
  router.post('/workspaces/import', wrap((req, res) => res.status(201).json(importWorkspaceBundle(req.body || {}))));
  router.post('/workspaces/:id/assign-profiles', wrap((req, res) => {
    const ids = req.body?.profileIds;
    res.json(bulkAssignProfilesToWorkspace(req.params.id, ids));
  }));
  router.patch('/workspaces/:id', wrap((req, res) => res.json(updateWorkspace(req.params.id, req.body || {}))));
  router.delete('/workspaces/:id', wrap((req, res) => { deleteWorkspace(req.params.id); res.status(204).end(); }));
  router.get('/workspaces/:id/export', wrap((req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(exportWorkspaceBundle(req.params.id));
  }));
  router.post('/profiles/:id/workspace', wrap((req, res) => {
    must(req.params.id);
    assignProfileWorkspace(req.params.id, req.body?.workspaceId ?? null);
    res.json(publicP(get(req.params.id)));
  }));
  router.get('/cookie-robot', wrap((req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(cookieRobotReport());
  }));
  router.post('/cookie-robot/jobs', wrap((req, res) => {
    const profileId = req.body?.profileId;
    if (!profileId) throw err(400, 'profileId is required');
    must(profileId);
    res.status(202).json(createCookieRobotJob({ profileId, urls: req.body?.urls, delayMs: req.body?.delayMs }));
  }));
  router.get('/cookie-robot/jobs', wrap((req, res) => res.json(listCookieRobotJobs(req.query.limit))));
  router.get('/cookie-robot/jobs/:id', wrap((req, res) => res.json(getCookieRobotJob(req.params.id))));
  router.post('/cookie-robot/jobs/:id/cancel', wrap((req, res) => res.json(cancelCookieRobotJob(req.params.id))));
  router.post('/cookie-robot/jobs/:id/retry', wrap((req, res) => res.json(retryCookieRobotJob(req.params.id, { failedOnly: !!req.body?.failedOnly }))));
  router.get('/dashboard', wrap((req, res) => res.json(dashboardStats())));
  router.get('/profile-table', wrap((req, res) => {
    const query = { ...req.query };
    if (!('folder' in req.query)) query.folder = '__all';
    // PM_PROFILE_TABLE_FULL=1 keeps the original path (every profile built in full, then filtered); used to prove both agree.
    if (process.env.PM_PROFILE_TABLE_FULL === '1') {
      const result = queryProfiles(list({ folder: query.folder, workspaceId: query.workspaceId }), query);
      return res.json({ ...result, items: result.items.map(publicP) });
    }
    res.json(profileTablePage(query));
  }));
  router.get('/views', wrap((req, res) => res.json(listViews(req.query.surface || 'profiles'))));
  router.post('/views', wrap((req, res) => res.status(201).json(createView(req.body))));
  router.patch('/views/:id', wrap((req, res) => res.json(updateView(req.params.id, req.body))));
  router.delete('/views/:id', wrap((req, res) => { deleteView(req.params.id); res.status(204).end(); }));
  router.get('/profiles/:id/storage', wrap((req, res) => { must(req.params.id); res.json(inspectStorage(req.params.id)); }));
  router.post('/profiles/:id/storage/cleanup', wrap((req, res) => { must(req.params.id); res.json(cleanupStorage(req.params.id, req.body)); }));
}
function mountProviderRoutes(router) {
  router.get('/proxy-providers', wrap((req, res) => res.json(providerCatalog())));
  router.get('/proxy-providers/accounts', wrap((req, res) => res.json(listAccounts())));
  router.post('/proxy-providers/accounts', wrap((req, res) => res.status(201).json(createAccount(req.body || {}))));
  router.delete('/proxy-providers/accounts/:id', wrap((req, res) => { deleteAccount(req.params.id); res.status(204).end(); }));
  router.post('/proxy-providers/accounts/:id/materialize', wrap((req, res) => {
    const built = buildEndpoint(req.params.id, req.body || {});
    const id = createProxyRow(built);
    res.status(201).json(publicProxy(proxyRow(id)));
  }));
  router.post('/proxy-providers/accounts/:id/rotate', wrap((req, res) => {
    if (!req.body || typeof req.body.proxyId !== 'string') throw err(400, 'proxyId is required');
    const built = buildEndpoint(req.params.id, req.body);
    patchProxy(req.body.proxyId, { username: built.username });
    db.prepare('UPDATE proxies SET provider=?, provider_ref=?, provider_meta=?, updated_at=? WHERE id=?')
      .run(built.provider, built.providerRef, JSON.stringify(built.providerMeta), new Date().toISOString(), req.body.proxyId);
    res.json(publicProxy(proxyRow(req.body.proxyId)));
  }));
  router.post('/proxy-providers/accounts/:id/usage', wrap(async (req, res) => res.json(await providerUsage(req.params.id))));
  router.post('/proxy-providers/accounts/:id/import', wrap(async (req, res) => {
    const items = await listWebshareProxies(req.params.id, { mode: req.body?.mode || 'direct', pages: req.body?.pages || 1 });
    const results = items.map(item => {
      try {
        const existing = item.providerRef ? db.prepare('SELECT id FROM proxies WHERE provider=? AND provider_ref=?').get(item.provider, item.providerRef) : null;
        if (existing) {
          db.prepare('UPDATE proxies SET provider_meta=?, updated_at=? WHERE id=?').run(JSON.stringify(item.providerMeta), new Date().toISOString(), existing.id);
          return { ok: true, id: existing.id, duplicate: true, host: item.host, port: item.port, valid: item.providerMeta.valid };
        }
        const id = createProxyRow({ ...item, tags: ['webshare'] });
        return { ok: true, id, duplicate: false, host: item.host, port: item.port, valid: item.providerMeta.valid };
      } catch (error) {
        return { ok: false, host: item.host, port: item.port, error: error.message, code: error.code || null };
      }
    });
    res.json({ created: results.filter(item => item.ok && !item.duplicate).length, duplicates: results.filter(item => item.duplicate).length, failed: results.filter(item => !item.ok).length, results });
  }));
}
function diagnostics() {
  let browserPath = null, browserInstalled = false;
  try { browserPath = getSetting('executablePath', '') || chromium.executablePath(); browserInstalled = fs.existsSync(browserPath); } catch {}
  return {
    app: { version: process.env.PM_APP_VERSION || JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url))).version, mode: process.versions.electron ? 'electron' : 'node' },
    versions: { node: process.versions.node, electron: process.versions.electron || null, chrome: process.versions.chrome || null },
    platform: `${os.platform()} ${os.release()} ${os.arch()}`,
    dataDir: DATA_DIR, schemaVersion: currentVersion(db), migration,
    encryption: encryptionStatus(), browser: { path: browserPath, installed: browserInstalled, browsersPath: process.env.PLAYWRIGHT_BROWSERS_PATH || 'default' },
    profiles: db.prepare('SELECT COUNT(*) n FROM profiles').get().n, proxies: db.prepare('SELECT COUNT(*) n FROM proxies').get().n, running: engine.runningIds().length, pid: process.pid,
    launchLimits: resourceLimitsSummary({ runningCount: engine.runningIds().length, queuePending: engine.pendingLaunchCount?.() ?? 0 }),
    resources: typeof engine.resourceSnapshot === 'function' ? engine.resourceSnapshot() : null,
    browserCompatibility: executableCompatibility(browserPath && browserInstalled ? browserPath : ''),
  };
}


export function createApp({ uiToken = process.env.PM_UI_TOKEN || null, staticDir = path.resolve('web/dist') } = {}) {
  const API_TOKEN = loadApiToken();
  const app = express();
  app.disable('x-powered-by');
  // Diagnostics authentication precedes body parsing, including malformed JSON.
  app.use((req, res, next) => {
    if (!isProfileDiagnosticsRequest(req)) return next();
    res.set('Cache-Control', 'no-store');
    if (diagnosticsAuthorized(req, { uiToken, apiToken: API_TOKEN, tokenOk })) return next();
    const { status, body } = diagnosticsHttpError('UNAUTHORIZED');
    return res.status(status).json(body);
  });
  // Bookmark files can exceed the default 1 MB body limit; bookmark-import.js enforces its own 5 MB cap.
  app.use(/^\/api(\/v1)?\/profiles\/[^/]+\/bookmarks\/import$/, express.json({ limit: BOOKMARK_LIMITS.bytes * 2 }));
  app.use(express.json({ limit: '1mb' }));
  app.use((req, res, next) => { req.body ??= {}; next(); });

  const tokenOk = (given, expected) => { const a = Buffer.from(String(given || '')), b = Buffer.from(expected); return a.length === b.length && crypto.timingSafeEqual(a, b); };

  // --- UI API (/api). If a UI token is configured (Electron), it's required. ---
  const ui = express.Router();
  // Token is accepted ONLY via the X-UI-Token header (never the query string, which leaks into logs/history).
  if (uiToken) ui.use((req, res, next) => tokenOk(req.get('x-ui-token'), uiToken) ? next() : res.status(401).json({ error: 'unauthorized' }));
  ui.use(officeGate);
  ui.get('/activation', (req,res) => res.json(activationStatus()));
  ui.post('/activation', wrap((req,res) => { if(req.body?.confirm !== true) throw err(400,'Confirm this device activation'); res.json(activateOffice(req.body.token)); }));
  ui.use('/profiles/:id', (req, res, next) => { try { if (!['GET', 'HEAD'].includes(req.method)) assertProfileOperationAvailable(req.params.id); next(); } catch (e) { next(e); } });
  ui.get('/profiles', (req, res) => res.json(list(req.query).map(publicP)));
  ui.get('/meta', (req, res) => {
    const all = db.prepare('SELECT id, tags, folder, favorite, workspace_id, last_error, last_launched_at FROM profiles WHERE deleted_at IS NULL').all()
      .filter(canAccessFolderProfile);
    const folderCounts = Object.create(null);
    for (const row of all) folderCounts[row.folder] = (folderCounts[row.folder] || 0) + 1;
    const trashCount = db.prepare('SELECT COUNT(*) n FROM profiles WHERE deleted_at IS NOT NULL').get().n;
    res.json({
      tags: [...new Set(all.flatMap(r => JSON.parse(r.tags)))].sort(),
      folders: [...(folderCounts[''] ? [''] : []), ...listProfileFolders(all.map(r => r.folder))],
      favoriteCount: all.filter(r => r.favorite).length,
      folderCounts,
      profileCount: all.length,
      // For the first-run guide: how many proxies exist and how many profiles have been launched at least once.
      proxyCount: db.prepare('SELECT COUNT(*) n FROM proxies').get().n,
      launchedCount: all.filter(r => r.last_launched_at).length,
      // Interrupted data operations (restores, purges) and backup transfers that wait for a decision. A count only; the
      // details need the desktop or API token and live in Diagnostics.
      recoveryPendingCount: (() => { let n = 0; try { n += recoveryDiagnostics().length; } catch { /* unreadable journal: counted by Diagnostics */ } try { n += interruptedBackupTransfers().length; } catch { /* no transfers directory */ } return n; })(),
      trashCount,
      running: engine.runningIds(),
      // Stopped profiles whose last run ended in an error (for the fleet bar).
      errorCount: all.filter(r => r.last_error && !engine.isRunning(r.id)).length,
      // Profiles whose assigned proxy failed its last test (a stored test result, not a live probe).
      proxyFailedCount: (() => { const ids = new Set(all.map(r => r.id)); return db.prepare("SELECT p.id FROM profiles p JOIN proxies x ON x.id = p.proxy_id WHERE p.deleted_at IS NULL AND x.last_test_status = 'failed'").all().filter(r => ids.has(r.id)).length; })(),
      features: {
        proxyLibrary: true,
        cookieRobotChromiumOnly: true,
        webDriverBridge: true,
        nativeManualLaunch: true,
        geckoExtensionLibrary: true,
        fingerprintStockOnly: true,
        favorites: true,
        nestedFolders: true,
        team: false,
        subscriptions: false,
        cloudStorage: false,
      },
    });
  });
  ui.post('/profile-folders', wrap((req, res) => res.status(201).json(createProfileFolder(req.body.path, canAccessFolderProfile))));
  ui.patch('/profile-folders', wrap((req, res) => res.json(moveProfileFolder(req.body.from, req.body.to, canAccessFolderProfile, profile => assertProfileOperationAvailable(profile.id)))));
  ui.delete('/profile-folders', wrap((req, res) => { deleteProfileFolder(req.body.path, canAccessFolderProfile); res.status(204).end(); }));
  ui.patch('/profiles/:id/favorite', wrap((req, res) => {
    const { id } = must(req.params.id);
    if (typeof req.body.favorite !== 'boolean') throw err(400, 'favorite must be a boolean');
    db.prepare('UPDATE profiles SET favorite = ? WHERE id = ?').run(Number(req.body.favorite), id);
    res.json({ id, favorite: req.body.favorite });
  }));
  ui.post('/profiles/quick', wrap((req, res) => {
    const id = createQuickProfile({ name: req.body?.name, folder: req.body?.folder, insertFn: v => insert({ ...validate(v), isQuick: true }) });
    res.status(201).json(publicP(get(id)));
  }));
  ui.post('/profiles/:id/save-regular', wrap((req, res) => { must(req.params.id); convertQuickToRegular(req.params.id); res.json(publicP(get(req.params.id))); }));
  ui.get('/trash', wrap((req, res) => res.json(listTrash(row2p).map(publicP))));
  ui.post('/trash/:id/restore', wrap((req, res) => { restoreFromTrash(req.params.id); res.json(publicP(get(req.params.id))); }));
  ui.delete('/trash/:id', wrap(async (req, res) => {
    const confirmName = req.query.confirmName || req.body?.confirmName;
    res.json(await purgeProfile(req.params.id, confirmName));
  }));
  ui.get('/templates', wrap((req, res) => res.json(listTemplates())));
  ui.post('/templates', wrap((req, res) => {
    const profileId = req.body?.profileId;
    if (!profileId) throw err(400, 'profileId is required');
    res.status(201).json(createTemplateFromProfile(profileId, { name: req.body?.name, getProfile: id => get(id) }));
  }));
  ui.post('/profiles/from-template/:templateId', wrap((req, res) => {
    const id = applyTemplate(req.params.templateId, {
      name: req.body?.name,
      insertFn: v => insert(validate(withoutMacLabel(v))),
      getTemplateSnapshot: row => JSON.parse(row.snapshot_json),
    });
    res.status(201).json(publicP(get(id)));
  }));
  ui.delete('/templates/:id', wrap((req, res) => { deleteTemplate(req.params.id); res.status(204).end(); }));
  // One-time offer to switch existing Controlled Chrome proxy profiles to Manual. Nothing changes unless
  // the owner chooses "switch"; either answer is remembered.
  const controlledProxyProfiles = () => db.prepare("SELECT id, browser_engine, advanced_settings FROM profiles WHERE deleted_at IS NULL AND proxy_id IS NOT NULL").all()
    .filter(row => {
      if (row.browser_engine === 'firefox') return false;
      let adv = {};
      try { adv = JSON.parse(row.advanced_settings || '{}') || {}; } catch {}
      return !['privacy', 'azwah-native', 'custom-native-chromium'].includes(adv.runtime) && adv.proxyLaunch !== 'manual';
    });
  ui.get('/profiles/proxy-launch-offer', wrap((req, res) => {
    const controlled = controlledProxyProfiles().length;
    res.json({ controlled, offered: controlled > 0 && getSetting('proxyLaunchOfferAnswered', false) !== true });
  }));
  ui.post('/profiles/proxy-launch-offer', wrap((req, res) => {
    const action = req.body?.action;
    if (action !== 'switch' && action !== 'keep') throw err(400, 'action must be "switch" or "keep"');
    let switched = 0;
    if (action === 'switch') {
      const update = db.prepare('UPDATE profiles SET advanced_settings=? WHERE id=?');
      db.transaction(rows => {
        for (const row of rows) {
          // Change only this field; never rewrite the rest of a stored profile.
          let adv = {};
          try { adv = JSON.parse(row.advanced_settings || '{}') || {}; } catch { continue; }
          update.run(JSON.stringify({ ...adv, proxyLaunch: 'manual' }), row.id);
          switched++;
        }
      })(controlledProxyProfiles());
    }
    setSetting('proxyLaunchOfferAnswered', true);
    res.json({ switched });
  }));
  ui.get('/profiles/:id', wrap((req, res) => res.json(publicP(must(req.params.id)))));
  ui.post('/profiles', wrap((req, res) => res.status(201).json(publicP(get(insert(validate(req.body)))))));
  ui.put('/profiles/:id', wrap(updateHandler));
  ui.post('/profiles/:id/clone', wrap((req, res) => res.status(201).json(publicP(clone(req.params.id, req.body)))));
  ui.delete('/profiles/:id', wrap(async (req, res) => { await remove(req.params.id); res.status(204).end(); }));
  ui.post('/profiles/:id/launch', wrap(async (req, res) => res.json(await doLaunch(req.params.id, req.body))));
  ui.post('/profiles/:id/launch/cancel', wrap(async (req, res) => res.json(engine.cancelLaunch(req.params.id))));
  ui.get('/profiles/:id/launch-status', wrap(async (req, res) => { must(req.params.id); res.json(engine.launchStatus(req.params.id)); }));
  // Pre-launch (static) consistency: analyse the saved settings against the proxy's known exit, no browser needed.
  ui.get('/profiles/:id/consistency', wrap((req, res) => {
    const p = must(req.params.id);
    const cached = getSetting('proxy-location:' + p.id, null);
    const proxyLocation = cached && cached.proxyId === (p.proxy?.id ?? null)
      && (cached.proxyRevision ?? null) === (p.proxy?.revision ?? null) && cached.expiresAt > Date.now() ? cached : null;
    res.json(assessProfileConsistency({
      advanced: p.advancedSettings || {}, browserSettings: p.browserSettings || {},
      webrtc: p.webrtcSettings || { mode: 'browser_default' }, proxy: p.proxy || null, proxyLocation,
    }));
  }));
  ui.get('/resources', wrap((req, res) => res.json(engine.resourceSnapshot())));
  ui.get('/monitoring', wrap(async (req, res) => {
    res.json(await buildMonitoringReport(engine.monitoringSessions(), { refresh: req.query.refresh !== '0' }));
  }));
  ui.get('/recovery-status', wrap((req, res) => res.json({
    ...engine.recoveryStatus(),
    chromium: {
      chromium: interruptedInstallState('chromium'),
      'chromium-headless-shell': interruptedInstallState('chromium-headless-shell'),
    },
  })));
  ui.post('/profiles/:id/stop', wrap(async (req, res) => res.json(await doStop(req.params.id))));
  mountProxyRoutes(ui);
  mountExtensionRoutes(ui);
  mountProfileOps(ui, { managedSessions: Boolean(uiToken) });
  mountWorkspace(ui);
  mountTeam(ui);
  mountProviderRoutes(ui);
  ui.post('/proxy/test', wrap(async (req, res) => res.json(await testProxy(req.body.proxy || req.body))));
  ui.post('/profiles/:id/test-proxy', wrap(async (req, res) => {
    const p = must(req.params.id);
    if (!p.proxy_id) throw err(400, 'no proxy configured');
    const r = await testLibraryProxy(p.proxy_id); delete r.proxy; res.json(r);
  }));
  ui.get('/settings/geoip', wrap((req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(geoIpStatus());
  }));
  ui.put('/settings/geoip', wrap((req, res) => {
    if (!uiToken) throw err(403, 'GeoIP credentials require the authenticated desktop UI.');
    res.json(saveGeoIpCredentials(req.body));
  }));
  ui.delete('/settings/geoip', wrap((req, res) => {
    if (!uiToken) throw err(403, 'GeoIP credentials require the authenticated desktop UI.');
    res.json(clearGeoIpCredentials());
  }));
  ui.get('/settings', (req, res) => res.json(Object.fromEntries(Object.entries(SETTINGS_DEFAULTS).map(([k, d]) => [k, getSetting(k, d)]))));
  ui.put('/settings', wrap((req, res) => {
    const b = req.body;
    if ('defaultHeadless' in b) setSetting('defaultHeadless', !!b.defaultHeadless);
    if ('executablePath' in b) { const p = String(b.executablePath || '').trim(); if (p && !fs.existsSync(p)) throw err(400, `Browser executable not found: ${p}`); setSetting('executablePath', p); }
    if ('firefoxExecutablePath' in b) { const p = String(b.firefoxExecutablePath || '').trim(); if (p && !fs.existsSync(p)) throw err(400, `Firefox executable not found: ${p}`); setSetting('firefoxExecutablePath', p); }
    if ('startUrl' in b) { const u = String(b.startUrl || '').trim(); if (u && !/^https?:\/\//.test(u)) throw err(400, 'startUrl must start with http:// or https://'); setSetting('startUrl', u); }
    if ('maxRunningProfiles' in b) {
      const n = Number(b.maxRunningProfiles);
      if (!Number.isInteger(n) || n < 1 || n > 8) throw err(400, 'maxRunningProfiles must be an integer from 1 to 8');
      setSetting('maxRunningProfiles', n);
    }
    if ('minFreeMemoryGiB' in b) {
      const n = Number(b.minFreeMemoryGiB);
      if (!Number.isInteger(n) || n < 0 || n > 4) throw err(400, 'minFreeMemoryGiB must be an integer from 0 to 4');
      setSetting('minFreeMemoryGiB', n);
    }
    if ('maxConcurrentLaunches' in b) {
      const n = Number(b.maxConcurrentLaunches);
      if (!Number.isInteger(n) || n < 1 || n > 4) throw err(400, 'maxConcurrentLaunches must be an integer from 1 to 4');
      setSetting('maxConcurrentLaunches', n);
    }
    if ('launchReservationSeconds' in b) {
      const n = Number(b.launchReservationSeconds);
      if (!Number.isInteger(n) || n < 30 || n > 600) throw err(400, 'launchReservationSeconds must be an integer from 30 to 600');
      setSetting('launchReservationSeconds', n);
    }
    if ('automationDriversOptIn' in b) setSetting('automationDriversOptIn', !!b.automationDriversOptIn);
    if ('strictProxyExitPinning' in b) setSetting('strictProxyExitPinning', !!b.strictProxyExitPinning);
    if ('autoRestartOnCrash' in b) setSetting('autoRestartOnCrash', !!b.autoRestartOnCrash);
    if ('proxyHealthIntervalMinutes' in b) {
      const n = Number(b.proxyHealthIntervalMinutes);
      if (!HEALTH_INTERVALS.includes(n)) throw err(400, `proxyHealthIntervalMinutes must be one of ${HEALTH_INTERVALS.join(', ')} (0 is off)`);
      setSetting('proxyHealthIntervalMinutes', n);
    }
    res.json(Object.fromEntries(Object.entries(SETTINGS_DEFAULTS).map(([k, d]) => [k, getSetting(k, d)])));
  }));
  ui.use('/recovery', (req, res, next) => {
    if ((uiToken && tokenOk(req.get('x-ui-token'), uiToken)) || tokenOk((req.get('authorization') || '').replace(/^Bearer /, ''), API_TOKEN)) return next();
    res.status(401).json({ error: 'Recovery requires a desktop or API token' });
  });
  ui.get('/recovery/transfers', wrap((req, res) => { res.set('Cache-Control', 'no-store'); res.json(interruptedBackupTransfers()); }));
  ui.post('/recovery/transfers/:id/cleanup', wrap((req, res) => {
    if (req.body?.confirm !== true) throw err(400, 'Explicit transfer cleanup confirmation is required');
    res.json(cleanupInterruptedBackupTransfer(req.params.id));
  }));
  ui.get('/recovery/operations', wrap((req, res) => { res.set('Cache-Control', 'no-store'); res.json(recoveryDiagnostics()); }));
  ui.post('/recovery/operations/:id/recover', wrap((req, res) => {
    if (req.body?.confirm !== true) throw err(400, 'Explicit recovery confirmation is required');
    res.json(recoverOperation(req.params.id, { cleanup: req.body?.cleanup === true }));
  }));
  ui.get('/diagnostics', (req, res) => res.json(diagnostics()));
  ui.get('/diagnostics/lifecycle-report', (req, res) => res.json(engine.lifecycleReport()));
  ui.get('/browser', wrap(async (req, res) => {
    // azwahNative: this installation carries AZWAH's own Chromium, so a missing Chrome is not a blocker.
    const status = { ...browserStatus(), azwahNative: azwahNativeAvailable() };
    if (process.env.AZWAH_STABLE_CHROME_EDITION !== '1') return res.json(status);
    const chrome = await resolveWindowsChromeStable().catch(() => null);
    return res.json({ ...status, installed: !!chrome, path: chrome?.path ?? null, custom: false,
      chromium: chrome ? { ...chrome, source: 'chrome-stable' } : null, runtime: 'stable-chrome',
      downloadUrl: 'https://www.google.com/chrome/' });
  }));
  ui.get('/browser/compatibility', wrap((req, res) => {
    let pathValue = getSetting('executablePath', '');
    if (!pathValue) { try { pathValue = chromium.executablePath(); } catch {} }
    res.json(executableCompatibility(pathValue && fs.existsSync(pathValue) ? pathValue : ''));
  }));
  ui.get('/browser/backups', wrap((req, res) => res.json({ chromium: listInstallBackups('chromium'), 'chromium-headless-shell': listInstallBackups('chromium-headless-shell') })));
  ui.post('/browser/rollback', wrap((req, res) => {
    res.json(rollbackBrowserSlot(req.body?.name));
  }));
  ui.post('/browser/install', (req, res) => { installBrowser(); res.status(202).json(browserStatus()); });
  ui.get('/api-token', (req, res) => uiToken ? res.json({ token: API_TOKEN }) : res.status(403).json({ error: 'only available in the desktop app' }));
  // Server-sent events: profile:started / stopped / crashed / launch-failed
  ui.get('/events', (req, res) => {
    res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' }); res.flushHeaders();
    const send = e => res.write(`data: ${JSON.stringify(e)}\n\n`);
    const ping = setInterval(() => res.write(': ping\n\n'), 15000);
    engine.events.on('event', send);
    req.on('close', () => { clearInterval(ping); engine.events.off('event', send); });
  });

  // --- Automation API (/api/v1, token required) ---
  const v1 = express.Router();
  v1.use((req, res, next) => {
    const h = req.get('authorization') || '';
    const t = h.startsWith('Bearer ') ? h.slice(7) : req.get('x-api-key');
    tokenOk(t, API_TOKEN) ? next() : res.status(401).json({ error: 'invalid or missing API token' });
  });
  v1.use(officeGate);
  v1.get('/activation', (req,res) => res.json(activationStatus()));
  v1.post('/activation', wrap((req,res) => { if(req.body?.confirm !== true) throw err(400,'Confirm this device activation'); res.json(activateOffice(req.body.token)); }));
  v1.use('/profiles/:id', (req, res, next) => { try { if (!['GET', 'HEAD'].includes(req.method)) assertProfileOperationAvailable(req.params.id); next(); } catch (e) { next(e); } });
  v1.get('/profiles', (req, res) => res.json(list(req.query).map(publicP)));
  v1.post('/profiles', wrap((req, res) => res.status(201).json(publicP(get(insert(validate(req.body)))))));
  v1.get('/profiles/:id', wrap((req, res) => res.json(publicP(must(req.params.id)))));
  v1.delete('/profiles/:id', wrap(async (req, res) => { await remove(req.params.id); res.status(204).end(); }));
  v1.post('/profiles/:id/clone', wrap((req, res) => res.status(201).json(publicP(clone(req.params.id, req.body)))));
  v1.put('/profiles/:id', wrap(updateHandler));
  v1.patch('/profiles/:id', wrap(updateHandler));
  v1.post('/profiles/:id/launch', wrap(async (req, res) => res.json(await doLaunch(req.params.id, req.body, { allowOverride: true }))));
  v1.post('/profiles/:id/launch/cancel', wrap(async (req, res) => res.json(engine.cancelLaunch(req.params.id))));
  v1.get('/profiles/:id/launch-status', wrap(async (req, res) => { must(req.params.id); res.json(engine.launchStatus(req.params.id)); }));
  v1.get('/resources', wrap((req, res) => res.json(engine.resourceSnapshot())));
  v1.get('/monitoring', wrap(async (req, res) => {
    res.json(await buildMonitoringReport(engine.monitoringSessions(), { refresh: req.query.refresh !== '0' }));
  }));
  v1.get('/recovery-status', wrap((req, res) => res.json({
    ...engine.recoveryStatus(),
    chromium: {
      chromium: interruptedInstallState('chromium'),
      'chromium-headless-shell': interruptedInstallState('chromium-headless-shell'),
    },
  })));
  v1.post('/profiles/:id/stop', wrap(async (req, res) => res.json(await doStop(req.params.id))));
  mountProxyRoutes(v1);
  mountExtensionRoutes(v1);
  mountProfileOps(v1, { allowOverride: true });
  mountWorkspace(v1);
  mountTeam(v1);
  mountProviderRoutes(v1);
  v1.get('/running', (req, res) => res.json(engine.runningIds().map(id => publicP(get(id)))));
  v1.post('/bulk/create', wrap((req, res) => {
    const items = req.body.profiles;
    if (!Array.isArray(items) || !items.length || items.length > 100) throw err(400, 'profiles must be an array of 1-100 items');
    const vals = items.map(i => validate(i || {}));
    const ids = db.transaction(() => vals.map(insert))();
    res.status(201).json(ids.map(id => publicP(get(id))));
  }));

  if (isUltimateEdition) {
    const send = (res, value) => { res.set('Cache-Control', 'no-store'); res.json(value); };
    ui.get('/admin/status', wrap(async (req, res) => { const admin = await import('./ultimate-admin.js'); send(res, admin.adminStatus()); }));
    ui.post('/admin/init', wrap(async (req, res) => { const admin = await import('./ultimate-admin.js'); send(res, admin.adminInit(req.body || {})); }));
    ui.post('/admin/unlock', wrap(async (req, res) => { const admin = await import('./ultimate-admin.js'); send(res, admin.adminUnlock(req.body?.password)); }));
    ui.post('/admin/lock', wrap(async (req, res) => { const admin = await import('./ultimate-admin.js'); send(res, admin.adminLock()); }));
    ui.get('/admin/list', wrap(async (req, res) => { const admin = await import('./ultimate-admin.js'); send(res, admin.adminList()); }));
    ui.post('/admin/employee', wrap(async (req, res) => { const admin = await import('./ultimate-admin.js'); send(res, admin.adminSaveEmployee(req.body || {})); }));
    ui.post('/admin/issue', wrap(async (req, res) => { const admin = await import('./ultimate-admin.js'); send(res, admin.adminIssue(req.body || {})); }));
    ui.post('/admin/backup', wrap(async (req, res) => { const admin = await import('./ultimate-admin.js'); send(res, await admin.adminBackup()); }));
    ui.post('/admin/restore', wrap(async (req, res) => {
      const admin = await import('./ultimate-admin.js');
      const file = await admin.chooseRestoreFile();
      if (!file) return send(res, {canceled: true});
      send(res, admin.adminRestore(req.body?.password, file));
    }));
    ui.post('/admin/office-installer', wrap(async (req, res) => { const admin = await import('./ultimate-admin.js'); send(res, await admin.adminGenerateOffice(req.body || {})); }));
  }
  mountProfileDiagnostics(app, {
    uiToken, apiToken: API_TOKEN, tokenOk,
    // Existence only. Do not decrypt proxy secrets for a diagnostic read.
    loadProfile: id => db.prepare('SELECT id FROM profiles WHERE id=?').get(id) || null,
  });
  app.use('/api/v1', v1);
  app.use('/api', ui);
  app.use('/api', (req, res) => res.status(404).json({ error: 'not found' }));
  if (staticDir && fs.existsSync(staticDir)) { app.use(express.static(staticDir)); app.get(/^\/(?!api).*/, (req, res) => res.sendFile(path.join(staticDir, 'index.html'))); }
  // JSON errors for malformed bodies etc.
  app.use((e, req, res, next) => {
    if (res.headersSent) return next(e);
    if (isProfileDiagnosticsRequest(req)) {
      const { status, body } = diagnosticsHttpError(e.type === 'entity.parse.failed' || e.status === 400 ? 'INVALID_REQUEST' : 'INTERNAL_ERROR');
      res.set('Cache-Control', 'no-store');
      return res.status(status).json(body);
    }
    res.status(e.status || 500).json({ error: e.type === 'entity.parse.failed' ? 'invalid JSON body' : e.message });
  });
  return app;
}

// Start everything: recovery, secret migration, health monitor, HTTP listener.
export async function startServer({ port = Number(process.env.PORT || 3000), host = process.env.HOST || '127.0.0.1', ...appOpts } = {}) {
  const recovery = await engine.recoverAfterRestart();
  recoverAutomationSessions();
  const dataRecovery = recoverDataOperationsAtStartup();
  const purgeRecovery = resumeIncompletePurges();
  const reencrypted = reencryptSecrets();
  // Secrets were rewritten (re-encryption, or migration v6 moved inline proxies): VACUUM once so old values don't survive in free pages/WAL.
  const scrubbed = reencrypted > 0 || migration.applied.includes(6);
  if (scrubbed) scrubDatabaseFile();
  setStrictPrefixes(true); // all stored secrets are now prefixed; reject anything unprefixed from here on
  engine.startHealthMonitor();
  const stopSampler = startProcessSnapshotSampler(Number(process.env.PM_PROCESS_SAMPLE_MS || 4000));
  const stopProxyHealth = startProxyHealthSampler({
    getIntervalMinutes: () => Number(getSetting('proxyHealthIntervalMinutes', 0)) || 0,
    listCandidates: () => db.prepare('SELECT x.id, x.last_tested_at FROM proxies x WHERE EXISTS (SELECT 1 FROM profiles p WHERE p.proxy_id = x.id AND p.deleted_at IS NULL)').all(),
    test: id => testLibraryProxy(id),
    tickMs: Number(process.env.PM_PROXY_HEALTH_TICK_MS || 60_000),
  });
  const app = createApp(appOpts);
  const server = await new Promise((res, rej) => { const s = app.listen(port, host, () => res(s)).on('error', rej); });
  const onBrowserEvent = event => {
    if (event.type === 'profile:crashed' || event.type === 'profile:stopped') {
      actionSync.profileStopped(event.id);
      automationBrowserEnded(event.id, engine.automationLaunch?.(event.id), event.type === 'profile:crashed' || Boolean(event.error));
    }
  };
  engine.events.on('event', onBrowserEvent);
  const actual = server.address().port;
  return { server, port: actual, url: `http://${host}:${actual}`, recovery, dataRecovery, purgeRecovery, reencrypted, scrubbed, migration, events: engine.events,
    close: async () => {
      actionSync.shutdown();
      stopSampler?.();
      stopProxyHealth?.();
      try { await engine.shutdown(); } finally { engine.events.off('event', onBrowserEvent); }
      const closed = new Promise(r => server.close(() => r()));
      server.closeAllConnections?.(); // includes open SSE streams, which would otherwise keep close() pending
      let closeTimer;
      try { await Promise.race([closed, new Promise(r => { closeTimer = setTimeout(r, 3000); })]); }
      finally { clearTimeout(closeTimer); }
    } };
}
