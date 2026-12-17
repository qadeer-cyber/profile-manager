// Chromium profile language list. Firefox uses user.js instead.
import fs from 'fs';
import path from 'path';
import { validateBrowserSettings } from './browser-settings.js';

// The everyday locale/languages of a country (ISO-3166-1 alpha-2), e.g. 'DE' -> de-DE.
// Uses ICU's own likely-subtags data (no hand-maintained table). Returns null for an
// unknown or malformed code so the caller can leave the host default in place.
export function localeFromCountry(country) {
  if (!/^[A-Z]{2}$/.test(country || '')) return null;
  try {
    const maximized = new Intl.Locale('und-' + country).maximize();
    const locale = maximized.language + '-' + country;
    return { locale, languages: [locale, maximized.language] };
  } catch { return null; }
}

// Regional settings a launch should actually use. When a profile sets its own locale or languages they win.
// Otherwise, if it follows a located proxy exit, the exit country's language is used so the profile does not
// present the host language on a foreign proxy. `location` is the resolved proxy exit ({ country, ... }) or null.
export function followProxyRegional(browserSettings, location) {
  const regional = validateBrowserSettings(browserSettings || {});
  if (regional.locale || regional.languages.length) return regional;
  const derived = location && localeFromCountry(location.country);
  return derived ? { ...regional, locale: derived.locale, languages: derived.languages } : regional;
}

function preferenceFile(dir) {
  const root = path.resolve(dir);
  const prefDir = path.join(root, 'Default');
  const file = path.join(prefDir, 'Preferences');
  if (path.resolve(file) !== file || !file.startsWith(prefDir + path.sep)) {
    throw Object.assign(new Error('Refusing to write preferences outside the profile'), { status: 500, code: 'PREFERENCE_PATH' });
  }
  return { prefDir, file };
}

// Writes intl.accept_languages so the ordered profile list is in the profile
// itself, not only on the command line. Empty languages leave the host default.
export function applyChromiumLanguagePreferences(dir, browserSettings) {
  const settings = validateBrowserSettings(browserSettings || {});
  if (!settings.languages.length) return false;
  const { prefDir, file } = preferenceFile(dir);
  let prefs = {};
  if (fs.existsSync(file)) {
    try { prefs = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return false; }
    if (!prefs || typeof prefs !== 'object' || Array.isArray(prefs)) return false;
  }
  const intl = prefs.intl && typeof prefs.intl === 'object' && !Array.isArray(prefs.intl) ? prefs.intl : {};
  const next = settings.languages.join(',');
  if (intl.accept_languages === next) return false;
  prefs.intl = { ...intl, accept_languages: next };
  fs.mkdirSync(prefDir, { recursive: true });
  const tmp = file + '.pm-tmp';
  fs.writeFileSync(tmp, JSON.stringify(prefs));
  fs.renameSync(tmp, file);
  return true;
}
