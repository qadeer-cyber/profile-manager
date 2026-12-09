import React from 'react';
import { fleetModel } from '../lib/fleet.js';

// Gold crown used next to the product name and in the edition badge.
export function Crown({ size = 18 }) {
  return <svg className="crown" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
    <defs><linearGradient id="crownGold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ffe9a6" /><stop offset=".55" stopColor="#f3c15a" /><stop offset="1" stopColor="#c98a1c" /></linearGradient></defs>
    <path d="M2.5 8.2l4.6 4.1L12 4.8l4.9 7.5 4.6-4.1-1.9 11.3H4.4z" fill="url(#crownGold)" stroke="#fff3c4" strokeWidth=".6" strokeLinejoin="round" />
  </svg>;
}

// Stacked browser windows with a globe: the 3D mark that sits left of the page title.
export function HeroArt() {
  return <svg className="hero-art" viewBox="0 0 200 170" aria-hidden="true">
    <defs>
      <linearGradient id="haWin" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#7fb0ff" /><stop offset=".55" stopColor="#3f6ef0" /><stop offset="1" stopColor="#1a2fa0" /></linearGradient>
      <linearGradient id="haWin2" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#5f95ff" /><stop offset="1" stopColor="#1b3aa8" /></linearGradient>
      <linearGradient id="haBase" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#8fb6ff" /><stop offset=".5" stopColor="#e4eeff" /><stop offset="1" stopColor="#6d97f5" /></linearGradient>
      <radialGradient id="haGlow" cx=".5" cy=".5" r=".5"><stop offset="0" stopColor="#6aa0ff" stopOpacity=".75" /><stop offset="1" stopColor="#6aa0ff" stopOpacity="0" /></radialGradient>
    </defs>
    <ellipse cx="102" cy="138" rx="86" ry="22" fill="url(#haGlow)" />
    <path d="M18 122l84 28 82-28-82-30z" fill="url(#haBase)" stroke="#ffffffaa" strokeWidth="1" />
    <path d="M18 122v6l84 28v-6z" fill="#2c4fb8" /><path d="M184 122v6l-82 28v-6z" fill="#1d3590" />
    <g transform="translate(34 10)">
      <rect x="44" y="6" width="84" height="64" rx="7" fill="url(#haWin2)" stroke="#bcd3ff" strokeOpacity=".7" />
      <rect x="44" y="6" width="84" height="12" rx="7" fill="#9dc0ff" opacity=".55" /><circle cx="53" cy="12" r="1.8" fill="#fff" /><circle cx="60" cy="12" r="1.8" fill="#fff" opacity=".8" /><circle cx="67" cy="12" r="1.8" fill="#fff" opacity=".6" />
    </g>
    <g transform="translate(18 28)">
      <rect x="38" y="6" width="96" height="76" rx="8" fill="url(#haWin)" stroke="#d6e4ff" strokeOpacity=".85" />
      <rect x="38" y="6" width="96" height="13" rx="8" fill="#b4d0ff" opacity=".6" /><circle cx="48" cy="12.5" r="2" fill="#fff" /><circle cx="56" cy="12.5" r="2" fill="#fff" opacity=".8" /><circle cx="64" cy="12.5" r="2" fill="#fff" opacity=".6" />
      <g transform="translate(86 50)" fill="none" stroke="#f4f8ff" strokeWidth="2.2" strokeLinecap="round">
        <circle r="19" /><ellipse rx="8" ry="19" /><path d="M-19 0h38M-16 -9h32M-16 9h32" strokeWidth="1.6" />
      </g>
    </g>
  </svg>;
}

// A sparkline of real samples (profiles running over this session); a flat line when nothing changed.
export function Sparkline({ samples }) {
  const w = 150, h = 44, pad = 4;
  const values = samples.length > 1 ? samples : [0, 0];
  const max = Math.max(1, ...values);
  const step = (w - pad * 2) / (values.length - 1);
  const points = values.map((v, i) => [pad + i * step, h - pad - (v / max) * (h - pad * 2)]);
  const path = points.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
  return <svg className="spark" viewBox={`0 0 ${w} ${h}`} role="img" aria-label={`Running profiles over this session, now ${values.at(-1)}`}>
    <defs><linearGradient id="sparkStroke" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="150" y2="0"><stop offset="0" stopColor="#2f7dff" /><stop offset="1" stopColor="#7fe6ff" /></linearGradient></defs>
    <path d={path} fill="none" stroke="url(#sparkStroke)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
  </svg>;
}

const cardIcons = {
  play: <path d="M9 7l9 5-9 5z" fill="currentColor" />,
  pause: <path d="M8.5 7h2.6v10H8.5zM13 7h2.6v10H13z" fill="currentColor" />,
  profiles: <g fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><rect x="5" y="6" width="14" height="12" rx="2" /><path d="M5 10h14M8 8h.01M10.5 8h.01" /></g>,
  layers: <g fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round"><path d="M12 5l8 4-8 4-8-4z" /><path d="M4 13l8 4 8-4M4 16.5l8 4 8-4" /></g>,
};
function StatCard({ icon, value, label, onClick, children, tone }) {
  const body = <>
    <span className={'stat-icon ' + (tone || '')}><svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">{cardIcons[icon]}</svg></span>
    <span className="stat-text"><strong>{value}</strong><span>{label}</span></span>{children}
  </>;
  return onClick ? <button type="button" className="stat-card" onClick={onClick}>{body}</button> : <div className="stat-card">{body}</div>;
}

// The Profiles page header: a slim, table-first bar (Multilogin-style) — small title on the left, compact clickable
// counters on the right. Counts come from the same model as before; the big summary cards, mountain art and session
// sparkline were removed so the profile table is the focus of the page.
function HeroCount({ n, label, scope, cls, onShow }) {
  const inner = <><strong>{n}</strong><span>{label}</span></>;
  return scope
    ? <button type="button" className={'hero-count ' + (cls || '')} onClick={() => onShow(scope)}>{inner}</button>
    : <span className={'hero-count ' + (cls || '')}>{inner}</span>;
}
export function ProfilesHero({ total, running, errors, proxyFailed, onShow }) {
  const model = fleetModel({ total, running, errors, proxyFailed });
  const idle = model.keys.find(k => k.key === 'idle')?.count ?? 0;
  const problems = model.keys.filter(k => k.key === 'err' || k.key === 'proxy');
  return <section className="hero hero-slim" aria-label="Profile summary">
    <div className="hero-text"><h1>Profiles</h1><p>Manage isolated browser sessions and their network settings.</p></div>
    <div className="hero-counts" role="group" aria-label="Profile counts">
      <HeroCount n={running} label="Running" scope="running" onShow={onShow} />
      <HeroCount n={idle} label="Idle" onShow={onShow} />
      <HeroCount n={total} label={total === 1 ? 'Total' : 'Total'} scope="all" onShow={onShow} />
      {problems.map(k => <HeroCount key={k.key} n={k.count} label={k.label} scope={k.scope} cls={'hero-problem ' + k.key} onShow={onShow} />)}
    </div>
  </section>;
}

// Small engine mark for the table: the AZWAH "A" for AZWAH Chromium, a Chrome-style ring for Chrome Stable, a plain dot otherwise.
export function EngineMark({ name = '' }) {
  if (/^azwah/i.test(name)) return <img className="engine-mark" src="/azwah.svg" alt="" width="18" height="18" />;
  if (/chrome/i.test(name)) return <svg className="engine-mark" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
    <path d="M12 12L4.5 7.7A9 9 0 0112 3h9z" fill="#ea4335" /><path d="M12 12l-7.5 4.3A9 9 0 013 12 9 9 0 014.5 7.7z" fill="#34a853" transform="rotate(0)" />
    <path d="M12 12l4.5 7.8A9 9 0 014.5 16.3z" fill="#34a853" /><path d="M12 12h9a9 9 0 01-4.5 7.8z" fill="#fbbc04" /><circle cx="12" cy="12" r="4.2" fill="#fff" /><circle cx="12" cy="12" r="3.2" fill="#4285f4" />
  </svg>;
  return <span className="engine-mark dot" aria-hidden="true" />;
}
