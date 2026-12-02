// Guards the premium skin: its dark tokens keep text readable, the hero and licence page markup is in place, and the
// pieces that make pages use the full width (grid for licence admin, settings, automation; adaptive hero) stay in the stylesheet.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const css = fs.readFileSync(new URL('../web/src/premium.css', import.meta.url), 'utf8');
const expand = hex => (hex.length === 4 ? '#' + [...hex.slice(1)].map(c => c + c).join('') : hex).toLowerCase();
const block = css.slice(css.indexOf('[data-theme=dark] .app.shell{'), css.indexOf('/* ---------- light tokens'));
const tokens = Object.fromEntries([...block.matchAll(/--([a-z0-9-]+):(#(?:[0-9a-f]{6}|[0-9a-f]{3}))\b/gi)].map(m => [m[1], expand(m[2])]));
const lum = hex => { const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };

test('premium dark tokens: body, muted and status text meet 4.5:1 on the surfaces they sit on', () => {
  for (const bg of ['surface', 'surface-2', 'bg']) for (const fg of ['text', 'text-2', 'text-3']) {
    assert.ok(ratio(tokens[fg], tokens[bg]) >= 4.5, `${fg} on ${bg}: ${ratio(tokens[fg], tokens[bg]).toFixed(2)}`);
  }
  assert.ok(ratio(tokens['accent-text'], tokens['accent-soft']) >= 4.5, 'accent-text on accent-soft');
  assert.ok(ratio(tokens.ok, tokens['ok-soft']) >= 4.5, 'ok on ok-soft');
  assert.ok(ratio(tokens.bad, tokens['bad-soft']) >= 4.5, 'bad on bad-soft');
  assert.ok(ratio(tokens.warn, tokens['warn-soft']) >= 4.5, 'warn on warn-soft');
  assert.ok(ratio('#ffffff', '#2f72ff') >= 3, 'white on the active navigation blue (large, bold text)');
  assert.ok(ratio('#2a1a00', '#e9ac3a') >= 4.5, 'dark ink on the gold Create button');
});

test('the stylesheet keeps the full-width layouts', () => {
  assert.match(css, /\.la-grid\{display:grid;grid-template-columns:repeat\(auto-fit/);
  assert.match(css, /\.settings-layout>div:last-child\{display:grid/);
  assert.match(css, /\[data-shot="cookie-robot"\]\{display:grid/);
  assert.match(css, /container-type:inline-size;container-name:hero/);
  assert.match(css, /@container hero \(max-width: 1080px\)/);
});

test('the Profiles hero and the licence page use the new components', () => {
  const app = fs.readFileSync(new URL('../web/src/App.jsx', import.meta.url), 'utf8');
  assert.match(app, /<ProfilesHero /);
  assert.doesNotMatch(app, /className="profile-heading"/);
  const license = fs.readFileSync(new URL('../web/src/pages/LicenseAdminPage.jsx', import.meta.url), 'utf8');
  assert.match(license, /className="la-grid"/);
  assert.doesNotMatch(license, /settings-layout/);
});
