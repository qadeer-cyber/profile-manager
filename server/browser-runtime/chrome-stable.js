import fs from 'node:fs';
import path from 'node:path';
import { isIP } from 'node:net';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execute = promisify(execFile);
const error = (code, message) => Object.assign(new Error(message), { code, status: 503 });
const versionPattern = /^\d+\.\d+\.\d+\.\d+$/;

export function assertProfileVersion(dir, version) {
  let previous;
  try { previous = fs.readFileSync(path.join(dir, 'Last Version'), 'utf8').trim(); }
  catch (err) { if (err.code === 'ENOENT') return; throw err; }
  if (!versionPattern.test(previous)) throw error('CHROME_PROFILE_VERSION_UNKNOWN', 'Chrome profile version could not be verified.');
  const left = previous.split('.').map(Number);
  const right = version.split('.').map(Number);
  const difference = left.map((n, i) => n - right[i]).find(n => n !== 0) ?? 0;
  if (difference > 0) throw error('CHROME_PROFILE_DOWNGRADE', 'This profile was opened by a newer Chrome version. Update Chrome Stable before reopening it.');
}

export async function resolveWindowsChromeStable({ run = execute } = {}) {
  const command = `
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$env:PSModulePath = Join-Path $PSHOME 'Modules'
Import-Module (Join-Path $env:PSModulePath 'Microsoft.PowerShell.Security\\Microsoft.PowerShell.Security.psd1')
$paths = @($env:LOCALAPPDATA, $env:ProgramFiles, \${env:ProgramFiles(x86)}) |
  Where-Object { $_ } | ForEach-Object { Join-Path $_ 'Google\\Chrome\\Application\\chrome.exe' }
$registry = @('HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\App Paths\\chrome.exe',
  'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\App Paths\\chrome.exe',
  'HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\App Paths\\chrome.exe')
foreach ($key in $registry) {
  $entry = Get-Item -LiteralPath $key -ErrorAction SilentlyContinue
  if ($entry) {
    $candidate = [Environment]::ExpandEnvironmentVariables([string]$entry.GetValue('')).Trim([char]34)
    if ($candidate -match '^[A-Z]:\\\\.*\\\\Google\\\\Chrome\\\\Application\\\\chrome\\.exe$') { $paths += $candidate }
  }
}
foreach ($candidate in ($paths | Select-Object -Unique)) {
  if (!(Test-Path -LiteralPath $candidate -PathType Leaf)) { continue }
  $file = Get-Item -LiteralPath $candidate
  $signature = Get-AuthenticodeSignature -LiteralPath $file.FullName
  if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notmatch '(^|, )CN=Google LLC(,|$)') { continue }
  if ($file.VersionInfo.ProductName -ne 'Google Chrome') { continue }
  $reader = [IO.BinaryReader]::new([IO.File]::OpenRead($file.FullName))
  try {
    if ($reader.ReadUInt16() -ne 0x5A4D) { continue }
    $reader.BaseStream.Position = 60
    $offset = $reader.ReadUInt32()
    if ($offset -lt 64 -or ($offset + 26) -gt $reader.BaseStream.Length) { continue }
    $reader.BaseStream.Position = $offset
    if ($reader.ReadUInt32() -ne 0x4550 -or $reader.ReadUInt16() -ne 0x8664) { continue }
    $reader.BaseStream.Position = $offset + 24
    if ($reader.ReadUInt16() -ne 0x20B) { continue }
  } finally { $reader.Dispose() }
  @{path=$file.FullName;version=$file.VersionInfo.ProductVersion} | ConvertTo-Json -Compress
  exit 0
}
`;
  let result;
  try {
    const system = process.env.SystemRoot || 'C:\\Windows';
    const { stdout } = await run(path.win32.join(system, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
      ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(command, 'utf16le').toString('base64')], { timeout: 20000, windowsHide: true });
    result = stdout.trim() ? JSON.parse(stdout) : null;
  } catch { throw error('CHROME_STABLE_UNVERIFIED', 'Chrome Stable identity could not be verified. Check the official installation and try again.'); }
  if (!result || !path.win32.isAbsolute(result.path) || !versionPattern.test(result.version)) {
    throw error('CHROME_STABLE_MISSING', 'Install Google Chrome Stable from https://www.google.com/chrome/ and retry. Chrome for Testing is reserved for automated tests.');
  }
  if (Number(result.version.split('.')[0]) < 136) throw error('CHROME_STABLE_TOO_OLD', 'Update Chrome Stable to a supported version before launch.');
  return result;
}

export function stableProxyNetworkArgs(host, authenticated) {
  // Chromium applies resolver mapping to the proxy endpoint too, even when
  // it is an IP literal. Exempt only the actual endpoint seen by Chrome.
  const name = authenticated ? '127.0.0.1' : host.replace(/^\[|\]$/g, '');
  if (!isIP(name) && !/^[a-z0-9][a-z0-9.-]*$/i.test(name)) {
    throw error('CHROME_PROXY_HOST_INVALID', 'Use a valid proxy hostname or IP address.');
  }
  return ['--disable-quic', '--dns-prefetch-disable', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE ' + name];
}

export async function verifyStableBrowserLocation(context, expected, { verifyCoordinates = true, retryDelayMs = 1500 } = {}) {
  let page;
  let permissionsGranted = false;
  let stage = 'proxy exit IP';
  try {
    page = await context.newPage();
    const { publicIp, EXIT_ENDPOINTS } = await import('../proxy-location.js');
    // Each try uses the next exit-IP service (the server-side probe does the same), so one service being down does not
    // block a launch. A reply naming a different exit IP is not retried.
    let observed = null;
    let origin = new URL(EXIT_ENDPOINTS[0]).origin;
    for (let attempt = 0; attempt < EXIT_ENDPOINTS.length && observed == null; attempt++) {
      if (attempt) await new Promise(resolve => setTimeout(resolve, retryDelayMs));
      const endpoint = new URL(EXIT_ENDPOINTS[attempt]);
      let response;
      try { response = await page.goto(endpoint.href, { timeout: 15000 }); }
      catch { continue; }
      if (!response?.ok() || new URL(response.url()).origin !== endpoint.origin) continue;
      const body = await response.json().catch(() => null);
      observed = publicIp(body?.ip) ?? '';
      origin = endpoint.origin;
    }
    if (observed !== expected.ip) throw new Error('Exit IP mismatch');
    stage = 'page timezone';
    const instant = new Date();
    const year = instant.getUTCFullYear();
    const samples = [instant.toISOString(), `${year}-01-15T12:00:00Z`, `${year}-07-15T12:00:00Z`];
    const { timezone, offsets } = await page.evaluate(dates => ({
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      offsets: dates.map(date => -new Date(date).getTimezoneOffset()),
    }), samples);
    if (new Intl.DateTimeFormat('en', { timeZone: timezone }).resolvedOptions().timeZone !== expected.timezone) {
      throw new Error('Timezone mismatch');
    }
    const formatter = new Intl.DateTimeFormat('en', { timeZone: expected.timezone, timeZoneName: 'longOffset' });
    const expectedOffsets = samples.map(date => {
      const name = formatter.formatToParts(new Date(date)).find(part => part.type === 'timeZoneName').value;
      if (name === 'GMT') return 0;
      const match = /^GMT([+-])(\d\d):(\d\d)$/.exec(name);
      if (!match) throw new Error('Unexpected timezone offset');
      return (match[1] === '-' ? -1 : 1) * (Number(match[2]) * 60 + Number(match[3]));
    });
    stage = 'browser UTC offsets';
    if (!Array.isArray(offsets) || offsets.length !== expectedOffsets.length ||
        !expectedOffsets.every((offset, index) => offsets[index] === offset)) throw new Error('Timezone offset mismatch');
    if (verifyCoordinates) {
      stage = 'browser geolocation';
      await context.grantPermissions(['geolocation'], { origin });
      permissionsGranted = true;
      const coordinates = await page.evaluate(() => new Promise((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(({ coords }) => resolve({
          latitude: coords.latitude, longitude: coords.longitude, accuracy: coords.accuracy,
        }), reject, { timeout: 5000, maximumAge: 0 });
      }));
      if (!['latitude', 'longitude', 'accuracy'].every(key => Number.isFinite(coordinates[key]) &&
        Math.abs(coordinates[key] - expected[key]) < 0.000001)) throw new Error('Coordinates mismatch');
    }
    return { utcOffsetMinutes: offsets[0] };
  } catch {
    throw error('PROXY_BROWSER_IDENTITY_FAILED', `Chrome could not verify the ${stage}. Check the proxy and GeoIP configuration, then retry.`);
  } finally {
    try { if (permissionsGranted) await context.clearPermissions(); }
    finally { await page?.close().catch(() => {}); }
  }
}
