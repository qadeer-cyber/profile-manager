// Pre-launch (static) fingerprint consistency engine.
//
// Looks at what a profile WILL present — its saved settings and its proxy's exit location (from the geoip cache) —
// and flags internal contradictions BEFORE the profile is launched, so a user can fix them before a site sees them.
// This is separate from server/fingerprint-consistency.js, which compares saved settings with what a LIVE browser
// actually exposed (post-launch). This engine needs no running browser and makes no stealth claims: it only reports
// where a profile's own chosen values disagree with each other or with its proxy.
//
// Every check is pure. Inputs are the parsed profile pieces plus an optional proxyLocation ({ country, timezone,
// latitude, longitude }) which is the proxy's real exit as geoip resolved it. Output is a score (0-100), a grade,
// and findings [{ id, severity, summary, fix }]. Severities: 'risk' (likely detectable or a real leak), 'warn'
// (inconsistent, a site may flag it), 'ok' (checked and consistent). Unknown / not-applicable checks are omitted,
// never counted against the score.

import { timezoneOffsetMinutes } from './regional-consistency.js';

// Primary everyday language (ISO-639-1) per country (ISO-3166-1 alpha-2). Compact, covers common anti-detect markets;
// an unlisted country simply skips the language check rather than guessing.
const COUNTRY_LANGUAGE = Object.freeze({
  US: 'en', GB: 'en', CA: 'en', AU: 'en', NZ: 'en', IE: 'en',
  DE: 'de', AT: 'de', CH: 'de', FR: 'fr', BE: 'fr', ES: 'es', MX: 'es', AR: 'es', CO: 'es', CL: 'es',
  IT: 'it', NL: 'nl', PT: 'pt', BR: 'pt', RU: 'ru', UA: 'uk', PL: 'pl', TR: 'tr', SE: 'sv', NO: 'no',
  DK: 'da', FI: 'fi', CZ: 'cs', GR: 'el', RO: 'ro', HU: 'hu', JP: 'ja', KR: 'ko', CN: 'zh', TW: 'zh',
  HK: 'zh', IN: 'en', PK: 'en', BD: 'bn', ID: 'id', TH: 'th', VN: 'vi', PH: 'en', MY: 'ms', SG: 'en',
  SA: 'ar', AE: 'ar', EG: 'ar', IL: 'he', ZA: 'en', NG: 'en', KE: 'en',
});

const SEVERITY_WEIGHT = { risk: 30, warn: 12, ok: 0 };
const RUNTIME_PROTECTION_CAPABLE = new Set(['azwah-native', 'custom-native-chromium']);

function finding(id, severity, summary, fix) {
  return fix ? { id, severity, summary, fix } : { id, severity, summary };
}

function primaryLanguage(tag) {
  if (typeof tag !== 'string' || !tag) return null;
  const base = tag.toLowerCase().split(/[-_]/)[0];
  return /^[a-z]{2,3}$/.test(base) ? base : null;
}

// Haversine distance in km; used only to tell "same region" from "other side of the world".
function distanceKm(aLat, aLon, bLat, bLon) {
  const R = 6371, rad = d => (d * Math.PI) / 180;
  const dLat = rad(bLat - aLat), dLon = rad(bLon - aLon);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(rad(aLat)) * Math.cos(rad(bLat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}

export function gradeFor(score) {
  if (score >= 90) return 'excellent';
  if (score >= 75) return 'good';
  if (score >= 50) return 'fair';
  return 'poor';
}

/**
 * @param {object} args
 * @param {object} args.advanced      parsed advancedSettings
 * @param {object} args.browserSettings  { locale, timezoneId, languages }
 * @param {object} args.webrtc        { mode }
 * @param {object|null} args.proxy    the profile's proxy (or null)
 * @param {object|null} args.proxyLocation  geoip exit { country, timezone, latitude, longitude } or null
 * @param {string} args.hostPlatform  process.platform of this machine
 */
export function assessProfileConsistency({
  advanced = {},
  browserSettings = {},
  webrtc = { mode: 'browser_default' },
  proxy = null,
  proxyLocation = null,
  hostPlatform = process.platform,
} = {}) {
  const findings = [];
  const geo = advanced.geolocation || {};
  const runtime = advanced.runtime || 'compatibility';
  const experimental = advanced.experimental || {};
  const tz = browserSettings.timezoneId || '';
  const languages = Array.isArray(browserSettings.languages) ? browserSettings.languages : [];
  const locale = browserSettings.locale || '';
  const hasProxy = !!(proxy && proxy.host);
  const proxyCountry = proxyLocation && /^[A-Z]{2}$/.test(proxyLocation.country || '') ? proxyLocation.country : null;

  // 1. Proxy present but WebRTC not restricted — the real IP can leak past the proxy over WebRTC. The single most
  //    common way a proxied profile is unmasked. Only "disable_non_proxied_udp" forces WebRTC's UDP through the proxy;
  //    "default_public_interface_only" hides the LAN IP but still gathers public candidates over the default (non-
  //    proxied) route, so the real public IP can still leak; every other mode (default, both-interfaces, or the browser
  //    default) exposes the real IP outright.
  if (hasProxy) {
    const mode = (webrtc && webrtc.mode) || 'browser_default';
    if (mode === 'disable_non_proxied_udp') {
      findings.push(finding('webrtc_leak', 'ok', 'WebRTC is restricted to the proxy, so the real IP does not leak past it.'));
    } else if (mode === 'default_public_interface_only') {
      findings.push(finding('webrtc_leak', 'warn',
        'WebRTC hides the local network IP, but public candidates still use the default route, so the real public IP can leak past the proxy.',
        'Set WebRTC to "Disable non-proxied UDP" so all WebRTC traffic goes through the proxy.'));
    } else {
      findings.push(finding('webrtc_leak', 'risk',
        'This profile uses a proxy but WebRTC is not forced through it, so the real IP can leak past the proxy.',
        'Set WebRTC to "Disable non-proxied UDP" for this profile.'));
    }
  }

  // 2. Timezone vs the proxy's exit timezone. A profile that keeps a timezone different from where its IP is looks
  //    inconsistent to any site that checks. An empty timezone means "follow the proxy", which is consistent.
  if (hasProxy && proxyLocation?.timezone) {
    if (!tz) {
      findings.push(finding('timezone_proxy', 'ok', 'Timezone follows the proxy exit, so it matches the IP.'));
    } else {
      let same = tz === proxyLocation.timezone;
      if (!same) {
        try { same = timezoneOffsetMinutes(tz) === timezoneOffsetMinutes(proxyLocation.timezone); } catch { same = false; }
      }
      findings.push(same
        ? finding('timezone_proxy', 'ok', 'The profile timezone matches the proxy exit timezone.')
        : finding('timezone_proxy', 'warn',
          `The profile timezone (${tz}) does not match the proxy exit (${proxyLocation.timezone}).`,
          'Clear the timezone to follow the proxy, or set it to the proxy exit timezone.'));
    }
  }

  // 3. Language vs the proxy's country. A US exit presenting only de-DE is an easy flag. Only checked when the
  //    country's everyday language is known and a language/locale is actually set.
  if (proxyCountry && COUNTRY_LANGUAGE[proxyCountry]) {
    const expected = COUNTRY_LANGUAGE[proxyCountry];
    const chosen = primaryLanguage(languages[0]) || primaryLanguage(locale);
    if (chosen) {
      findings.push(chosen === expected
        ? finding('language_proxy', 'ok', `The profile language matches the proxy country (${proxyCountry}).`)
        : finding('language_proxy', 'warn',
          `The profile's main language (${chosen}) does not match the proxy country ${proxyCountry} (expected ${expected}).`,
          `Add ${expected} as the first language, or clear the language to follow the default for the proxy country.`));
    }
  }

  // 4. Manual geolocation coordinates vs the proxy exit. Allowed, pinned coordinates far from the proxy's country
  //    contradict the IP. ~600 km tolerance keeps same-country city picks from flagging.
  if (hasProxy && geo.permission === 'allow' && geo.latitude != null && geo.longitude != null
      && proxyLocation && proxyLocation.latitude != null && proxyLocation.longitude != null) {
    const km = distanceKm(geo.latitude, geo.longitude, proxyLocation.latitude, proxyLocation.longitude);
    findings.push(km <= 600
      ? finding('geo_proxy', 'ok', 'The pinned location is near the proxy exit.')
      : finding('geo_proxy', 'warn',
        `The pinned location is about ${Math.round(km)} km from the proxy exit.`,
        'Clear the manual coordinates to follow the proxy, or set them near the proxy exit.'));
  }

  // 5. Protections that only the AZWAH Chromium runtime can apply, enabled on a runtime that cannot — the setting
  //    will not take effect, so the profile is weaker than it looks.
  const wantedProtections = [
    ['canvasReadback', 'canvas'], ['webglReadback', 'WebGL'], ['hardwareIdentity', 'hardware & graphics identity'],
    ['audioReadback', 'audio'],
  ].filter(([key]) => experimental[key] === 'prototype').map(([, label]) => label);
  if (wantedProtections.length && !RUNTIME_PROTECTION_CAPABLE.has(runtime)) {
    findings.push(finding('protection_runtime', 'warn',
      `${wantedProtections.join(', ')} protection is enabled, but the selected runtime cannot apply it, so it will not take effect.`,
      'Switch this profile to the AZWAH Chromium runtime, or turn the protection off.'));
  }

  // 6. A proxy is set but no location could be resolved for it. Not the profile's fault, but the timezone/language
  //    checks could not run, so say so rather than imply everything is consistent.
  if (hasProxy && !proxyLocation) {
    findings.push(finding('proxy_location_unknown', 'warn',
      'The proxy exit location is not known yet, so timezone and language could not be checked against it.',
      'Launch the profile once (or test the proxy) so AZWAH can resolve the exit location.'));
  }

  const penalty = findings.reduce((sum, f) => sum + (SEVERITY_WEIGHT[f.severity] || 0), 0);
  const score = Math.max(0, 100 - penalty);
  const counts = findings.reduce((acc, f) => { acc[f.severity] = (acc[f.severity] || 0) + 1; return acc; },
    { risk: 0, warn: 0, ok: 0 });
  return { score, grade: gradeFor(score), counts, findings };
}
