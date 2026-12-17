import fs from 'node:fs';
import { NATIVE_LOG_ARGS } from './native-crash-log.js';
import { createHash, randomUUID } from 'node:crypto';
import { isIP } from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { Server } from 'proxy-chain';
import { db, getSetting, setSetting } from '../db.js';
import { geoIpCredentials } from '../geoip-settings.js';
import { proxyExitRotated, resolveProxyLocationWithRetry } from '../proxy-location.js';
import { isAlive, killTree } from '../proc.js';
import { isPackaged, azwahNativeTestAvailable } from '../testflags.js';
import { nativeIdentityArgs, nativeIdentityFor, noiseSeedsFor } from './native-identity.js';
import { chromiumPolicyArgs } from '../webrtc-policy.js';
import { strictPreconditions } from '../protection-presets.js';
import { binaryVerifyFresh, binaryVerifyRecord } from './binary-verify-cache.js';
import { applyWebRtcPreference } from '../webrtc-settings.js';
import { applyMemorySaver } from './memory-saver.js';
import { applyChromiumLanguagePreferences, followProxyRegional } from '../regional-preferences.js';

// Windows groups taskbar buttons by AppUserModelID, which Chromium derives from the user-data-dir folder NAME. A shared
// name ('azwah-native') put every profile under one taskbar icon, so each profile's folder carries its own id. An existing
// folder (the old name, or one copied from another profile) is renamed in place, never copied: the same files, cookies
// and logins. If the rename fails (for example a file is still locked) the folder keeps working under its current name.
const NATIVE_DIR = /^azwah-native(-[0-9a-f]{8})?$/;
export function nativeDirFor(dir, profileId) {
  const tag = createHash('sha256').update(String(profileId)).digest('hex').slice(0, 8);
  const wanted = path.join(dir, `azwah-native-${tag}`);
  if (fs.existsSync(wanted)) return wanted;
  let existing = [];
  try { existing = fs.readdirSync(dir, { withFileTypes: true }).filter(e => e.isDirectory() && NATIVE_DIR.test(e.name)).map(e => e.name); } catch {}
  if (existing.length === 1) {
    const current = path.join(dir, existing[0]);
    try { fs.renameSync(current, wanted); return wanted; } catch { return current; }
  }
  if (existing.includes('azwah-native')) return path.join(dir, 'azwah-native');
  return wanted;
}

export const RECEIPT_NOT_READY = new Set(['ENOENT', 'EBUSY', 'EPERM', 'EACCES']);
const error = (message, code = 'AZWAH_NATIVE_UNAVAILABLE') =>
  Object.assign(new Error(message), { status: 409, code });

function developmentBinary() {
  if (process.platform !== 'win32') throw error('Native Azwah Chromium is Windows-only.');
  if (isPackaged()) {
    // Never substitute the manager's Electron runtime or the stock bundled Chromium.
    // This directory exists only in the genuine-native, provenance-gated Ultimate build.
    const directory = path.join(process.resourcesPath, 'native-chromium');
    const manifestFile = path.join(directory, 'BASELINE-MANIFEST.json');
    let manifest;
    try { manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8')); }
    catch { throw error('This Ultimate installation has no qualified patched native Chromium payload.'); }
    if (manifest.kind !== 'azwah-native-source-development' ||
        manifest.chromiumCommit !== 'b0cbb99d9f0f9fbbb6c6780e73b17984e991c866' ||
        manifest.depotToolsCommit !== '96a7c1418eedaa6bea333a8941e8a0078681b4d0' ||
        !/^[a-f0-9]{64}$/i.test(manifest.sourcePatchSha256 || '')) {
      throw error('Packaged Chromium is not a pinned Azwah native source build.');
    }
    const fileHash = name => {
      const entries = Array.isArray(manifest.files) ? manifest.files.filter(item => item?.name === name) : [];
      if (entries.length !== 1 || !/^[a-f0-9]{64}$/i.test(entries[0].sha256 || '')) {
        throw error('Packaged Azwah native binary provenance is incomplete: ' + name);
      }
      const file = path.join(directory, name);
      try {
        const stat = fs.lstatSync(file);
        if (!stat.isFile() || stat.isSymbolicLink() || stat.size !== entries[0].bytes) {
          throw new Error('Invalid binary file');
        }
      } catch {
        throw error('Packaged Azwah native binary is missing or has the wrong size: ' + name);
      }
      return entries[0].sha256.toLowerCase();
    };
    // Canvas protection exists only in builds made with native-chromium/canvas-noise.patch (recorded in the manifest).
    const canvas = /^[a-f0-9]{64}$/i.test(manifest.canvasPatchSha256 || '');
    const identity = /^[a-f0-9]{64}$/i.test(manifest.identityPatchSha256 || '');
    const audioScreen = /^[a-f0-9]{64}$/i.test(manifest.audioScreenPatchSha256 || '');
    const gpuFonts = /^[a-f0-9]{64}$/i.test(manifest.gpuFontsPatchSha256 || '');
    const rectsUa = /^[a-f0-9]{64}$/i.test(manifest.rectsUaPatchSha256 || '');
    const mediaWebrtc = /^[a-f0-9]{64}$/i.test(manifest.mediaWebrtcPatchSha256 || '');
    const batterySpeech = /^[a-f0-9]{64}$/i.test(manifest.batterySpeechPatchSha256 || '');
    return { exe: path.join(directory, 'chrome.exe'), hash: fileHash('chrome.exe'), dllHash: fileHash('chrome.dll'), canvas, identity, audioScreen, gpuFonts, rectsUa, mediaWebrtc, batterySpeech };
  }
  const exe = process.env.AZWAH_NATIVE_CHROMIUM_EXE;
  const hash = process.env.AZWAH_NATIVE_CHROMIUM_SHA256;
  const dllHash = process.env.AZWAH_NATIVE_CHROMIUM_DLL_SHA256;
  if (!exe || !path.isAbsolute(exe) ||
      !hash || !/^[a-f0-9]{64}$/i.test(hash) || !dllHash || !/^[a-f0-9]{64}$/i.test(dllHash)) {
    throw error('Native Azwah requires an explicitly qualified development build or a genuine packaged native runtime.');
  }
  return { exe, hash: hash.toLowerCase(), dllHash: dllHash.toLowerCase(), canvas: process.env.AZWAH_NATIVE_CHROMIUM_CANVAS === '1',
    identity: process.env.AZWAH_NATIVE_CHROMIUM_IDENTITY === '1', audioScreen: process.env.AZWAH_NATIVE_CHROMIUM_AUDIO_SCREEN === '1',
    gpuFonts: process.env.AZWAH_NATIVE_CHROMIUM_GPU_FONTS === '1', rectsUa: process.env.AZWAH_NATIVE_CHROMIUM_RECTS_UA === '1',
    mediaWebrtc: process.env.AZWAH_NATIVE_CHROMIUM_MEDIA_WEBRTC === '1',
    batterySpeech: process.env.AZWAH_NATIVE_CHROMIUM_BATTERY_SPEECH === '1' };
}

// Which opt-in protections the installed AZWAH Chromium build contains (from its manifest). All false when no build
// is installed. Presets enable only these, because the launcher refuses a profile that asks for a missing one.
export function azwahNativeFeatures() {
  try {
    const b = developmentBinary();
    return { canvas: Boolean(b.canvas), identity: Boolean(b.identity), audioScreen: Boolean(b.audioScreen), gpuFonts: Boolean(b.gpuFonts), rectsUa: Boolean(b.rectsUa), mediaWebrtc: Boolean(b.mediaWebrtc), batterySpeech: Boolean(b.batterySpeech) };
  } catch {
    // Tests only (PM_TEST_AZWAH_NATIVE_AVAILABLE, never honoured when packaged): features named by environment flags.
    const test = azwahNativeTestAvailable() ? n => process.env[`AZWAH_NATIVE_CHROMIUM_${n}`] === '1' : () => false;
    return { canvas: test('CANVAS'), identity: test('IDENTITY'), audioScreen: test('AUDIO_SCREEN'), gpuFonts: test('GPU_FONTS'), rectsUa: test('RECTS_UA'), mediaWebrtc: test('MEDIA_WEBRTC'), batterySpeech: test('BATTERY_SPEECH') };
  }
}

// True when this installation carries a provenance-checked AZWAH Chromium (packaged Windows build only).
// Cheap: reads the manifest and checks file sizes; the full SHA-256 check still runs at every launch.
export function azwahNativeAvailable() {
  if (azwahNativeTestAvailable()) return true;
  if (process.platform !== 'win32' || !isPackaged()) return false;
  try { developmentBinary(); return true; } catch { return false; }
}

// Chromium's Windows sandbox starts page processes with restricted and AppContainer tokens that must be able to
// read the browser folder ("Sandbox cannot access executable ... Access is denied", measured in CI run 45146948553).
// Program Files grants this; a per-user install folder does not. Grant read/execute to ALL APPLICATION PACKAGES
// and ALL RESTRICTED APPLICATION PACKAGES. The sandbox stays on.
export const SANDBOX_READ_SIDS = ['*S-1-15-2-1:(OI)(CI)(RX)', '*S-1-15-2-2:(OI)(CI)(RX)'];
export function sandboxAccessArgs(directory) { return [directory, '/grant', ...SANDBOX_READ_SIDS, '/T', '/C', '/Q']; }
// Applied before every launch (idempotent, about a second): an update or repair reinstalls the folder without these
// entries even when the browser build is unchanged (measured: installer run 45306804506, Beta A -> Beta B).
async function ensureSandboxAccess(directory) {
  const icacls = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'icacls.exe');
  const code = await new Promise(resolve => {
    const child = spawn(icacls, sandboxAccessArgs(directory), { stdio: 'ignore', windowsHide: true });
    child.on('error', () => resolve(-1));
    child.on('exit', resolve);
  });
  if (code !== 0) throw error(`Could not let the AZWAH browser's sandbox read its folder (icacls exit ${code}).`, 'AZWAH_NATIVE_SANDBOX_ACCESS');
}

async function verifyBinary(binary, expected) {
  let stat;
  try { stat = fs.statSync(binary); }
  catch { throw error('The configured native Azwah browser binary could not be read.'); }
  // Reuse a previous full hash while the file is byte-identical; only re-hash when it actually changes.
  if (binaryVerifyFresh(loadVerifyCache()[binary], stat, expected)) return;
  const hash = createHash('sha256');
  try {
    for await (const chunk of fs.createReadStream(binary)) hash.update(chunk);
  } catch {
    throw error('The configured native Azwah browser binary could not be read.');
  }
  if (hash.digest('hex') !== expected) throw error('A native Azwah browser binary SHA-256 does not match.');
  recordVerified(binary, binaryVerifyRecord(stat, expected));
}
// The verified-binary cache (keyed by file identity) lives below verifyBinary on purpose: the sandbox-grant check
// above must never be cached, and a source test enforces that by scanning the text between the two functions.
const VERIFY_CACHE_KEY = 'native-binary-verified';
function loadVerifyCache() { try { const v = getSetting(VERIFY_CACHE_KEY, null); return v && typeof v === 'object' ? v : {}; } catch { return {}; } }
function recordVerified(binary, record) { try { const all = loadVerifyCache(); all[binary] = record; setSetting(VERIFY_CACHE_KEY, all); } catch { /* a cache write must never fail a launch */ } }

function proxyRelay(proxy) {
  const scheme = { http: 'http', https: 'https', socks5: 'socks5h' }[proxy.type];
  const port = Number(proxy.port);
  if (!scheme || !Number.isInteger(port) || port < 1 || port > 65535 ||
      typeof proxy.host !== 'string' || !/^[a-z0-9.:[\]-]+$/i.test(proxy.host)) {
    throw error('The native Azwah profile has an invalid proxy.');
  }
  const host = isIP(proxy.host) === 6 ? `[${proxy.host}]` : proxy.host;
  const upstream = new URL(`${scheme}://${host}:${port}`);
  upstream.username = encodeURIComponent(proxy.username || '');
  upstream.password = encodeURIComponent(proxy.password || '');
  return new Server({
    host: '127.0.0.1', port: 0, verbose: false,
    prepareRequestFunction: () => ({ upstreamProxyUrl: upstream.href }),
  });
}

// Throws (409) listing every broken Strict rule; does nothing for a profile that does not use Strict.
export function assertStrictLaunchAllowed(profile, features) {
  const failures = strictPreconditions({ profile, features });
  if (failures.length) {
    throw Object.assign(error(`Strict protection did not allow this launch. ${failures.map(f => f.message).join(' ')}`, failures[0].code), { strictFailures: failures });
  }
}

export async function launchAzwahNative(profile, dir, opts, checkCancelled, onRotation) {
  const { exe, hash, dllHash, canvas, identity, audioScreen, gpuFonts, rectsUa, mediaWebrtc, batterySpeech } = developmentBinary();
  if (opts.automation || opts.headless) throw error('Native Azwah interactive profiles cannot start in automation mode.');
  // Strict protection fails closed: nothing is launched unless every rule holds (see server/protection-presets.js).
  assertStrictLaunchAllowed(profile, { canvas, identity, audioScreen, gpuFonts, rectsUa, mediaWebrtc, batterySpeech });
  const canvasProtection = profile.advancedSettings?.experimental?.canvasReadback === 'prototype';
  if (canvasProtection && !canvas) {
    throw error('This AZWAH Chromium build does not include canvas protection. Turn it off for this profile or update AZWAH.', 'AZWAH_NATIVE_CANVAS_UNSUPPORTED');
  }
  const hardwareIdentity = profile.advancedSettings?.experimental?.hardwareIdentity === 'prototype';
  if (hardwareIdentity && !identity) {
    throw error('This AZWAH Chromium build does not include hardware and graphics identity. Turn it off for this profile or update AZWAH.', 'AZWAH_NATIVE_IDENTITY_UNSUPPORTED');
  }
  const audioProtection = profile.advancedSettings?.experimental?.audioReadback === 'prototype';
  if (audioProtection && !audioScreen) {
    throw error('This AZWAH Chromium build does not include audio protection. Turn it off for this profile or update AZWAH.', 'AZWAH_NATIVE_AUDIO_UNSUPPORTED');
  }
  await Promise.all([verifyBinary(exe, hash), verifyBinary(path.join(path.dirname(exe), 'chrome.dll'), dllHash)]);
  checkCancelled();
  if (isPackaged()) await ensureSandboxAccess(path.dirname(exe));
  checkCancelled();

  const nativeDir = nativeDirFor(dir, profile.id);
  fs.mkdirSync(nativeDir, { recursive: true });
  if (fs.lstatSync(nativeDir).isSymbolicLink()) throw error('Linked native Azwah storage is unsupported.');
  const receipt = path.join(nativeDir, `.ready-${randomUUID()}`);
  const proxy = profile.proxy;
  const locationKey = 'proxy-location:' + profile.id;
  const resolveLocation = () => resolveProxyLocationWithRetry(proxy, {
    read: () => getSetting(locationKey, null), credentials: geoIpCredentials,
  });
  const assignmentCurrent = () => {
    const row = db.prepare(`SELECT p.proxy_id AS id, x.updated_at AS revision
      FROM profiles p LEFT JOIN proxies x ON x.id = p.proxy_id
      WHERE p.id = ? AND p.deleted_at IS NULL`).get(profile.id);
    return Boolean(row) && row.id === (proxy?.id ?? null) && row.revision === (proxy?.revision ?? null);
  };
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    !/^(AZWAH_NATIVE_|AZWAH_MAXMIND_|ELECTRON_|NODE_OPTIONS$|PM_API_TOKEN$|PM_SECRET$|PM_UI_TOKEN$)/i.test(key)));
  env.AZWAH_NATIVE_READY_PATH = receipt;

  let child, relay, location, monitor;
  let invalidated = false;
  const closeRelay = async () => {
    if (monitor) clearTimeout(monitor);
    if (!relay) return;
    const server = relay;
    relay = null;
    await server.close(true).catch(() => {});
  };
  const discardReceipt = () => {
    try { fs.rmSync(receipt, { force: true }); } catch {}
  };
  try {
    if (proxy) {
      location = await resolveLocation();
      relay = proxyRelay(proxy);
      await relay.listen();
      env.AZWAH_NATIVE_PROXY_RELAY_PORT = String(relay.port);
      env.AZWAH_NATIVE_EXPECTED_EXIT_IP = location.ip;
      env.AZWAH_NATIVE_PROXY_TIMEZONE = location.timezone;
      env.AZWAH_NATIVE_PROXY_GEOLOCATION = [location.latitude, location.longitude, location.accuracy].join(',');
    }
    checkCancelled();
    if (!assignmentCurrent()) throw error('The assigned proxy changed during native launch.', 'PROXY_BROWSER_IDENTITY_FAILED');
    const args = [`--user-data-dir=${nativeDir}`, '--no-first-run', '--no-default-browser-check', ...NATIVE_LOG_ARGS];
    // Each window's title (taskbar hover, Alt+Tab) starts with the profile name, so profiles are easy to tell apart.
    const windowName = String(profile.name || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 80);
    if (windowName) args.push(`--window-name=${windowName}`);
    // Opt-in canvas readback protection: a new secret per launch, so values are stable within a site for this
    // session and differ between sites, profiles and launches (docs/privacy-threat-model.md).
    // Seeds are persistent per profile (and fingerprint generation): the same fingerprint on every launch, a new one only on request.
    const seeds = noiseSeedsFor(profile.id, profile.advancedSettings?.experimental?.seedEpoch || 0);
    if (canvasProtection) args.push(`--azwah-canvas-seed=${seeds.canvas}`);
    // ClientRects protection travels with canvas protection (new value each launch) when the build has it.
    if (canvasProtection && rectsUa) args.push(`--azwah-rects-seed=${seeds.rects}`);
    // The screen size is part of the hardware identity once the build supports it.
    if (hardwareIdentity) args.push(...nativeIdentityArgs(nativeIdentityFor(profile.id, profile.advancedSettings?.experimental?.seedEpoch || 0), { screen: audioScreen, gpuFonts, clientHints: rectsUa, media: mediaWebrtc, mediaSeed: seeds.media, batterySpeech }));
    // WebRTC server-reflexive candidates show the verified proxy exit address instead of this computer's address.
    if (proxy && mediaWebrtc && location?.ip) args.push(`--azwah-webrtc-public-ip=${location.ip}`);
    if (audioProtection) args.push(`--azwah-audio-seed=${seeds.audio}`);
    // WebRTC must not open UDP outside the proxy (it would reveal the real IP). Proxy profiles always get
    // disable_non_proxied_udp, like Chrome Stable proxy profiles; others keep their own WebRTC setting.
    const webrtcArgs = proxy ? chromiumPolicyArgs({ mode: 'disable_non_proxied_udp' }) : chromiumPolicyArgs(profile.webrtcSettings || {});
    args.push(...webrtcArgs);
    const webrtcMode = webrtcArgs[0]?.split('=')[1];
    if (webrtcMode) applyWebRtcPreference(nativeDir, webrtcMode);
    // Memory Saver: written only when the profile has the setting (new profiles get it on); see memory-saver.js.
    applyMemorySaver(nativeDir, profile.advancedSettings?.experimental?.memorySaver);
    // Follow the proxy: when the profile sets no language of its own, the proxy exit country's language/locale is
    // used (like the Chrome Stable path), so Accept-Language, navigator.language(s) and the UI locale line up with
    // the proxy's country. A profile that sets its own language keeps it. Written to Default/Preferences and args.
    const regional = followProxyRegional(profile.browserSettings || {}, proxy ? location : null);
    applyChromiumLanguagePreferences(nativeDir, regional);
    if (regional.languages.length) {
      args.push('--accept-lang=' + regional.languages.join(','));
      args.push('--lang=' + (regional.locale || regional.languages[0]));
    }
    if (opts.url) {
      const url = new URL(opts.url);
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw error('Enter an HTTP or HTTPS website URL.');
      args.push(url.href);
    } else if (profile.advancedSettings?.preferences?.restoreTabs) {
      args.push('--restore-last-session');
    }
    // Tests only (ignored in a packaged app): extra switches, e.g. software WebGL on a CI runner without a GPU.
    if (!isPackaged() && process.env.AZWAH_NATIVE_TEST_EXTRA_ARGS) args.push(...process.env.AZWAH_NATIVE_TEST_EXTRA_ARGS.split(' ').filter(Boolean));
    child = spawn(exe, args, { env, stdio: 'ignore', windowsHide: false });
    let spawnFailed = false;
    child.on('error', () => { spawnFailed = true; });
    child.once('exit', () => { invalidated = true; discardReceipt(); void closeRelay(); });
    const deadline = Date.now() + 25000;
    const expected = location ? `${location.ip}\n${location.timezone}` : 'direct';
    while (true) {
      checkCancelled();
      if (spawnFailed || child.exitCode !== null || child.signalCode !== null || !child.pid || Date.now() >= deadline) {
        // Say which of the two it was: the browser process ended early (exit code or signal), or it ran but never wrote
        // the verified-startup receipt before the deadline. The message text is unchanged for callers that match it.
        const startupEnded = spawnFailed || child.exitCode !== null || child.signalCode !== null || !child.pid;
        throw Object.assign(error('Native Azwah exited or did not verify browser startup.', 'PROXY_BROWSER_IDENTITY_FAILED'), {
          extra: { startup: startupEnded ? 'browser_exited' : 'receipt_timeout', exitCode: child.exitCode, signal: child.signalCode, spawnFailed, waitedMs: 25000 - Math.max(0, deadline - Date.now()) },
        });
      }
      try {
        if (fs.readFileSync(receipt, 'utf8') === expected) break;
      } catch (err) {
        // Not written yet, or the browser still holds it open while writing (Windows: EBUSY/EPERM/EACCES,
        // measured in the live qualification run 45323301364). Both mean "not ready yet"; the deadline still applies.
        if (!RECEIPT_NOT_READY.has(err.code)) throw err;
      }
      await delay(100);
    }
    discardReceipt();
    if (!assignmentCurrent()) throw error('The assigned proxy changed during native launch.', 'PROXY_BROWSER_IDENTITY_FAILED');
    if (location) {
      location = { ...location, browserExitVerifiedAt: Date.now(), nativeTimezoneVerifiedAt: Date.now() };
      delete location.browserVerifiedAt;
      setSetting(locationKey, location);
    }

    let lastProbe = Date.now();
    const recheck = async () => {
      let rotation = false;
      try {
        if (!assignmentCurrent()) throw error('The assigned proxy changed.');
        if (location && Date.now() - lastProbe >= 30000) {
          // A check that cannot finish (internet down, proxy briefly unreachable, lookup service slow) is not a reason
          // to close the browser: all its traffic goes through the relay and the proxy, never direct, so nothing leaks
          // while the network is down. The check is tried again later. Only a proxy reassignment or a CONFIRMED change of
          // the exit identity (a successful check with a different IP/timezone/location) closes or restarts the browser.
          let current;
          try { current = await resolveLocation(); } catch {
            lastProbe = Date.now();
            if (!invalidated) monitor = setTimeout(recheck, 1000).unref();
            return;
          }
          if (invalidated) return;
          if (!assignmentCurrent()) throw error('The assigned proxy changed.');
          // Only a changed timezone/country (what is fixed into the browser at launch) closes the browser. A plain IP
          // rotation or small coordinate drift within the same timezone/country is normal and keeps the browser open.
          rotation = proxyExitRotated(current, location, { strict: getSetting('strictProxyExitPinning', false) });
          if (rotation) throw error('The proxy exit identity changed.');
          // Not a real identity change: keep the stored exit (IP/coordinates) current for the badge and next check.
          location = { ...current, browserExitVerifiedAt: location.browserExitVerifiedAt,
            nativeTimezoneVerifiedAt: location.nativeTimezoneVerifiedAt };
          delete location.browserVerifiedAt;
          setSetting(locationKey, location);
          lastProbe = Date.now();
        }
      } catch {
        if (invalidated) return;
        invalidated = true;
        try { setSetting(locationKey, null); } catch {}
        await closeRelay();
        if (rotation && onRotation && await onRotation().catch(() => false)) return;
        await killTree(child.pid, { expect: nativeDir }).catch(() => {});
        return;
      }
      if (!invalidated) monitor = setTimeout(recheck, 1000).unref();
    };
    monitor = setTimeout(recheck, 1000).unref();
    return { proc: child, browserPid: child.pid, spawnPid: child.pid, argv: args, cleanup: closeRelay,
      relayUrl: relay ? `http://127.0.0.1:${relay.port}` : null };
  } catch (err) {
    invalidated = true;
    if (proxy) {
      try { setSetting(locationKey, null); } catch {}
    }
    await closeRelay();
    discardReceipt();
    if (child?.pid && isAlive(child.pid)) {
      await killTree(child.pid, { expect: nativeDir }).catch(() => {});
      if (isAlive(child.pid)) {
        err.preserveProfileLock = true;
        err.browserPid = child.pid;
      }
    }
    throw err;
  }
}
