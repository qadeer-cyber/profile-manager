import https from 'node:https';
import { DBIP_SOURCE, lookupDbipLocation } from './dbip-location.js';
import { BlockList, isIP } from 'node:net';
import { HttpsProxyAgent } from 'https-proxy-agent';
import { SocksProxyAgent } from 'socks-proxy-agent';
import tzLookup from 'tz-lookup';

// Label stored on a location result that came from a user's manual pin rather than a GeoIP source.
export const MANUAL_SOURCE = 'Manual pin';

// Normalise a proxy's stored location override into { latitude, longitude, accuracy, timezone }, or null.
// Timezone falls back to the one implied by the coordinates so the browser's clock still matches the pin.
export function manualPin(override) {
  if (!override || typeof override !== 'object') return null;
  const { latitude, longitude } = override;
  if (!Number.isFinite(latitude) || Math.abs(latitude) > 90 || !Number.isFinite(longitude) || Math.abs(longitude) > 180) return null;
  const accuracy = Number.isFinite(override.accuracy) && override.accuracy >= 1 ? Math.min(override.accuracy, 500000) : 5000;
  let timezone = typeof override.timezone === 'string' ? override.timezone : null;
  if (!timezone) { try { timezone = tzLookup(latitude, longitude); } catch { timezone = null; } }
  if (timezone) { try { timezone = new Intl.DateTimeFormat('en', { timeZone: timezone }).resolvedOptions().timeZone; } catch { timezone = null; } }
  if (!timezone) return null;
  return { latitude, longitude, accuracy, timezone };
}

const blocked = new BlockList();
for (const [network, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3],
]) blocked.addSubnet(network, prefix, 'ipv4');
for (const [network, prefix] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]]) {
  blocked.addSubnet(network, prefix, 'ipv6');
}
const globalV6 = new BlockList();
globalV6.addSubnet('2000::', 3, 'ipv6');
const fail = (message, code = 'PROXY_LOCATION_UNAVAILABLE') => Object.assign(new Error(message), { status: 503, code });

export function publicIp(value) {
  if (typeof value !== 'string' || value.includes('%')) return null;
  const version = isIP(value);
  if (version === 4 && !blocked.check(value, 'ipv4')) return value;
  if (version === 6 && globalV6.check(value, 'ipv6') && !blocked.check(value, 'ipv6')) {
    return new URL(`https://[${value}]/`).hostname.slice(1, -1);
  }
  return null;
}

export function validateProxyLocation(payload, ip) {
  const { latitude, longitude, accuracy_radius: radiusKm, time_zone: timezone } = payload?.location || {};
  if (publicIp(payload?.traits?.ip_address) !== ip || !Number.isFinite(latitude) || Math.abs(latitude) > 90 ||
      !Number.isFinite(longitude) || Math.abs(longitude) > 180 || !Number.isSafeInteger(radiusKm) || radiusKm < 1 ||
      typeof timezone !== 'string' || !/^[A-Za-z_]+(?:\/[A-Za-z0-9_+\-]+)+$/.test(timezone)) {
    throw fail('The GeoIP response did not confirm the proxy IP, coordinates, accuracy and timezone.');
  }
  let canonical;
  try { canonical = new Intl.DateTimeFormat('en', { timeZone: timezone }).resolvedOptions().timeZone; }
  catch { throw fail('The GeoIP provider returned an unsupported timezone.'); }
  return {
    ip, latitude, longitude, accuracy: radiusKm * 1000, radiusKm, timezone: canonical,
    country: payload.country?.iso_code ?? null, region: payload.subdivisions?.[0]?.names?.en ?? null,
    city: payload.city?.names?.en ?? null, approximate: true,
  };
}

export function classifyProxyProbeError(error, type) {
  const code = error?.code;
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') {
    return fail('The proxy hostname could not be resolved. Check the saved proxy address and DNS.', 'PROXY_DNS_FAILED');
  }
  if (['ABORT_ERR', 'ETIMEDOUT', 'ESOCKETTIMEDOUT'].includes(code) || error?.name === 'TimeoutError' || (type === 'socks5' && error?.message === 'Proxy connection timed out')) {
    return fail('The proxy exit check timed out. Check proxy connectivity and retry.', 'PROXY_PROBE_TIMEOUT');
  }
  if (['ECONNREFUSED', 'ECONNRESET', 'EHOSTUNREACH', 'ENETUNREACH', 'EPIPE'].includes(code) || (type === 'socks5' && error?.message === 'Socket closed')) {
    return fail('The upstream proxy connection failed. Check whether the proxy is online.', 'PROXY_UPSTREAM_UNAVAILABLE');
  }
  if (type === 'socks5' && /authentication failed|authentication rejected|no acceptable authentication/i.test(error?.message || '')) {
    return fail('The SOCKS5 proxy rejected authentication. Check its saved credentials.', 'PROXY_AUTH_REQUIRED');
  }
  return error;
}

export function isTransientProxyProbeError(error) {
  return ['PROXY_PROBE_TIMEOUT', 'PROXY_UPSTREAM_UNAVAILABLE', 'PROXY_EXIT_SERVICE_UNAVAILABLE'].includes(error?.code);
}

function requestJson(url, agent, headers) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { agent, headers, signal: AbortSignal.timeout(10000) }, response => {
      if (response.statusCode !== 200) {
        response.resume();
        reject(response.statusCode === 407 ? fail('The proxy rejected authentication.', 'PROXY_AUTH_REQUIRED') :
          fail('The proxy or location service returned an unsuccessful response.', response.statusCode >= 500 ? 'PROXY_EXIT_SERVICE_UNAVAILABLE' : 'PROXY_LOCATION_UNAVAILABLE'));
        return;
      }
      let bytes = 0;
      const chunks = [];
      response.on('data', chunk => {
        bytes += chunk.length;
        if (bytes > 65536) response.destroy(fail('The location service response was too large.'));
        else chunks.push(chunk);
      });
      response.on('error', reject);
      response.on('end', () => {
        try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
        catch { reject(fail('The location service returned invalid data.')); }
      });
    });
    req.on('error', reject);
  });
}

// Exit-IP services, tried in order when one does not answer (all return JSON with an "ip" field). ipify first: the
// browsers' own exit checks use it too, so the IPs normally come from the same service.
export const EXIT_ENDPOINTS = Object.freeze(['https://api64.ipify.org?format=json', 'https://api.ipify.org?format=json', 'https://ifconfig.co/json']);
async function observeExitIp(request, agent) {
  let lastError;
  for (const endpoint of EXIT_ENDPOINTS) {
    try {
      const ip = publicIp((await request(endpoint, agent))?.ip);
      if (ip) return ip;
    } catch (error) {
      lastError = error;
      // A refused proxy login is not a service outage: do not hide it behind another service.
      if (/auth|407/i.test(String(error?.code || '') + ' ' + String(error?.message || ''))) throw error;
    }
  }
  if (lastError) throw lastError;
  return null;
}
const cityServices = Object.freeze({
  geoip: { origin: 'https://geoip.maxmind.com', label: 'MaxMind GeoIP City' },
  geolite: { origin: 'https://geolite.info', label: 'MaxMind GeoLite City' },
});

function proxyAgent(proxy) {
  if (!proxy) throw fail('Assign a proxy or select Manual or System location.');
  if (!['http', 'https', 'socks5'].includes(proxy.type)) throw fail('Unsupported proxy protocol.');
  const auth = proxy.username ? `${encodeURIComponent(proxy.username)}:${encodeURIComponent(proxy.password || '')}@` : '';
  const protocol = proxy.type === 'socks5' ? 'socks5h' : proxy.type;
  const host = isIP(proxy.host) === 6 ? `[${proxy.host}]` : proxy.host;
  if (protocol === 'socks5h') return new SocksProxyAgent(`${protocol}://${auth}${host}:${proxy.port}`);
  // https-proxy-agent logs its URL when dependency debugging is enabled.
  const headers = proxy.username ? () => ({
    'Proxy-Authorization': 'Basic ' + Buffer.from(`${proxy.username}:${proxy.password || ''}`).toString('base64'),
  }) : undefined;
  return new HttpsProxyAgent(`${protocol}://${host}:${proxy.port}`, { headers });
}

export async function probeProxyExit(proxy, { request = requestJson } = {}) {
  const agent = proxyAgent(proxy);
  const started = performance.now();
  try {
    const ip = await observeExitIp(request, agent);
    if (!ip) throw fail('The assigned proxy did not return a valid public exit IP.');
    return { ip, latencyMs: Math.round(performance.now() - started) };
  } finally { agent.destroy(); }
}

export async function resolveProxyLocation(proxy, { read, save, request = requestJson, now = Date.now, credentials, offlineLookup = lookupDbipLocation,
  service = process.env.AZWAH_MAXMIND_SERVICE || 'geoip' } = {}) {
  if (!Object.hasOwn(cityServices, service)) throw fail('Select geoip or geolite for AZWAH_MAXMIND_SERVICE.');
  let agent;
  try {
    agent = proxyAgent(proxy);
    const observe = async () => observeExitIp(request, agent);
    const ip = await observe();
    if (!ip) throw fail('The assigned proxy did not return a valid public exit IP.');
    const { account, license: key } = (credentials ? credentials() : {
      account: process.env.AZWAH_MAXMIND_ACCOUNT_ID, license: process.env.AZWAH_MAXMIND_LICENSE_KEY,
    }) || {};
    const provider = account && key ? cityServices[service] : null;
    const source = provider?.label ?? DBIP_SOURCE;
    // A user-pinned location wins over every GeoIP source: the user told us where this proxy exits, so that is what
    // Google Maps and any site reading geolocation should see. We still observe the real exit IP (above and below) to
    // confirm the proxy is up and to detect rotation, but the coordinates and timezone come from the pin.
    const pin = manualPin(proxy?.locationOverride);
    if (pin) {
      if (await observe() !== ip) throw fail('The proxy exit IP changed during location detection. Retry with a consistent proxy exit.', 'PROXY_EXIT_ROTATED');
      const result = { ip, latitude: pin.latitude, longitude: pin.longitude, accuracy: pin.accuracy, radiusKm: Math.round(pin.accuracy / 1000),
        timezone: pin.timezone, country: null, region: null, city: null, approximate: true, source: MANUAL_SOURCE,
        proxyId: proxy.id, proxyRevision: proxy.revision ?? null, expiresAt: now() + 24 * 60 * 60 * 1000 };
      save?.(result);
      return result;
    }
    const cached = read?.();
    if (cached?.ip === ip && (cached.source ?? cityServices.geoip.label) === source && cached.proxyId === proxy.id &&
        (cached.proxyRevision ?? null) === (proxy.revision ?? null) && cached.expiresAt > now()) return cached;
    let location;
    if (provider) {
      const payload = await request(`${provider.origin}/geoip/v2.1/city/${encodeURIComponent(ip)}`, agent,
        { Authorization: 'Basic ' + Buffer.from(`${account}:${key}`).toString('base64') });
      location = validateProxyLocation(payload, ip);
    } else {
      location = await offlineLookup(ip);
      if (location?.ip !== ip) throw fail('The offline lookup did not confirm the proxy exit IP.');
    }
    if (await observe() !== ip) throw fail('The proxy exit IP changed during location detection. Retry with a consistent proxy exit.', 'PROXY_EXIT_ROTATED');
    const result = { ...location, source, proxyId: proxy.id, proxyRevision: proxy.revision ?? null, expiresAt: now() + 24 * 60 * 60 * 1000 };
    save?.(result);
    return result;
  } catch (error) {
    const classified = classifyProxyProbeError(error, proxy?.type);
    if (classified !== error || ['PROXY_LOCATION_UNAVAILABLE', 'GEOIP_CREDENTIALS_UNAVAILABLE', 'PROXY_AUTH_REQUIRED',
      'PROXY_EXIT_ROTATED', 'PROXY_EXIT_SERVICE_UNAVAILABLE'].includes(error.code)) throw classified;
    throw fail('Proxy location could not be verified. Check proxy connectivity and the location provider in Settings → Proxy location.');
  } finally { agent?.destroy(); }
}

// Launch-time resolution: one bounded retry for a transient network failure (connection reset,
// timeout, 5xx from the exit service), the same rule the running-profile watchdog uses. A single
// reset between the proxy and the exit-IP service must not fail the launch. Anything else
// (authentication, rotation, bad data) fails at once. The exit is still verified on the retry.
export async function resolveProxyLocationWithRetry(proxy, options = {}, { retryDelayMs = 1500, sleep = ms => new Promise(r => setTimeout(r, ms)) } = {}) {
  try { return await resolveProxyLocation(proxy, options); }
  catch (error) {
    if (!isTransientProxyProbeError(error)) throw error;
    await sleep(retryDelayMs);
    return resolveProxyLocation(proxy, options);
  }
}

// Whether the proxy's exit identity changed in a way that requires the running browser to relaunch.
// The timezone and country are fixed into the browser at launch (timezone spoofing and locale). If either changes, the
// browser is now inconsistent with the proxy and must relaunch. A plain IP change, or a small latitude/longitude/accuracy
// drift within the same timezone and country, is normal for rotating/residential proxies and must NOT keep closing the
// browser. Strict mode (opt-in) restores exact pinning of ip, timezone, latitude, longitude and accuracy.
export function proxyExitRotated(observed, baseline, { strict = false } = {}) {
  if (!observed || !baseline) return false;
  if (strict) return ['ip', 'timezone', 'latitude', 'longitude', 'accuracy'].some(key => observed[key] !== baseline[key]);
  if (observed.timezone !== baseline.timezone) return true;
  if (observed.country && baseline.country && observed.country !== baseline.country) return true;
  return false;
}
