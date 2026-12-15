import assert from 'node:assert/strict';
import test from 'node:test';
import { localeFromCountry, followProxyRegional } from '../server/regional-preferences.js';

test('localeFromCountry maps a country to its everyday locale/languages', () => {
  assert.deepEqual(localeFromCountry('DE'), { locale: 'de-DE', languages: ['de-DE', 'de'] });
  assert.deepEqual(localeFromCountry('US'), { locale: 'en-US', languages: ['en-US', 'en'] });
  assert.deepEqual(localeFromCountry('FR'), { locale: 'fr-FR', languages: ['fr-FR', 'fr'] });
  for (const bad of ['', 'USA', 'd1', null, undefined, 'de']) assert.equal(localeFromCountry(bad), null, String(bad));
});

test('followProxyRegional derives language from the proxy country only when none is set', () => {
  // No explicit locale/languages -> follow the proxy country.
  const followed = followProxyRegional({ locale: '', timezoneId: '', languages: [] }, { country: 'DE' });
  assert.equal(followed.locale, 'de-DE');
  assert.deepEqual(followed.languages, ['de-DE', 'de']);

  // An explicit language wins and is never overwritten by the proxy country.
  const explicit = followProxyRegional({ locale: '', timezoneId: '', languages: ['en-GB', 'en'] }, { country: 'DE' });
  assert.deepEqual(explicit.languages, ['en-GB', 'en']);
  assert.equal(explicit.locale, '');

  // An explicit locale also wins.
  const explicitLocale = followProxyRegional({ locale: 'ja-JP', timezoneId: '', languages: [] }, { country: 'DE' });
  assert.equal(explicitLocale.locale, 'ja-JP');

  // No location, or a pin without a country, leaves the host default.
  assert.deepEqual(followProxyRegional({ locale: '', timezoneId: '', languages: [] }, null).languages, []);
  assert.deepEqual(followProxyRegional({ locale: '', timezoneId: '', languages: [] }, { country: null }).languages, []);
});
