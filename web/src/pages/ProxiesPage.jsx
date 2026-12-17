import React, { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api.js';
import { useToast } from '../components/Toasts.jsx';
import { Dialog, Confirm } from '../components/Dialog.jsx';
import { Icon } from '../components/Icon.jsx';
import { ProxyTestResult, proxyErrorLabel } from '../components/ProxyTestResult.jsx';
import { useProxyLibrary } from '../hooks/useProxyLibrary.js';
import { useSelection } from '../hooks/useSelection.js';
import { ProviderPanel } from '../components/ProviderPanel.jsx';
import { runAll, plural } from '../lib.js';
import { runProxyTests, batchSummary } from '../lib/proxyBatch.js';
import { EmptyState } from '../components/EmptyState.jsx';
import { emptyState } from '../lib/emptyStates.js';
import { PageError } from '../components/PageStatus.jsx';

// Proxy library manager (docs/proxy-api.md). Falls back to a read-only summary of
// per-profile proxies when the server doesn't provide /api/proxies yet.
export function ProxiesPage() {
  const toast = useToast();
  const [q, setQ] = useState(''), [status, setStatus] = useState(''), [tag, setTag] = useState('');
  const lib = useProxyLibrary({ q, status, tag });
  const [dialog, setDialog] = useState(null), [testing, setTesting] = useState({});
  const [batch, setBatch] = useState(null);
  const stopBatch = useRef(false);
  const [summary, setSummary] = useState(null);
  const [analytics, setAnalytics] = useState(null);
  const [groups, setGroups] = useState([]);
  useEffect(() => {
    api('/api/proxies/library/summary').then(setSummary).catch(() => {});
    api('/api/proxies/library/analytics').then(setAnalytics).catch(() => {});
    api('/api/proxies/groups').then(setGroups).catch(() => {});
  }, [lib.list.length]);
  const S = useSelection(lib.list.map(p => p.id));
  const tags = useMemo(() => [...new Set(lib.list.flatMap(p => p.tags))].sort(), [lib.list]);
  if (lib.available === false) return <LegacySummary />;

  const test = async ids => {
    if (!ids.length) return;
    setTesting(t => ({ ...t, ...Object.fromEntries(ids.map(i => [i, true])) }));
    try {
      if (ids.length === 1) {
        const result = await api(`/api/proxies/${ids[0]}/test?location=1`, { method: 'POST' });
        if (!result.ok) toast(result.message || proxyErrorLabel(result.error), 'error');
        else if (result.location) {
          const { ip, city, region, country, timezone, radiusKm } = result.location;
          toast(`${ip} · ${[city, region, country].filter(Boolean).join(', ')} · ${timezone} · ~${radiusKm} km`, 'success');
        } else toast(`Proxy reachable · ${result.ip}.${result.network?.asn ? ` AS${result.network.asn} ${result.network.organization || ''}${result.network.type === 'hosting' ? ' (hosting or cloud network; sites often challenge these IPs)' : ''}.` : ''} ${result.locationError || ''}`, result.network?.type === 'hosting' ? 'warning' : 'success');
      } else {
        // One request per proxy, a few at a time, with live progress. Each result is stored by the server as it arrives.
        stopBatch.current = false;
        setBatch({ total: ids.length, done: 0, ok: 0, failed: 0, running: true });
        const result = await runProxyTests(ids, id => api(`/api/proxies/${id}/test`, { method: 'POST' }).finally(() => setTesting(t => ({ ...t, [id]: false }))), {
          concurrency: 5, shouldStop: () => stopBatch.current, onProgress: p => { setBatch(b => ({ ...b, ...p, running: true })); },
        });
        setBatch({ ...result, failed: result.failed.length, failedItems: result.failed, running: false });
        toast(batchSummary(result), result.failed.length ? 'error' : 'success');
      }
    } catch (e) { toast(e.message, 'error'); }
    setTesting(t => ({ ...t, ...Object.fromEntries(ids.map(i => [i, false])) }));
    lib.reload();
  };
  const remove = async (p, force) => {
    try { await api(`/api/proxies/${p.id}${force ? '?force=1' : ''}`, { method: 'DELETE' }); toast(`Deleted ${p.name}`, 'success'); lib.reload(); }
    catch (e) { if (/assigned/i.test(e.message) && !force) setDialog({ kind: 'force', data: p, msg: e.message }); else toast(e.message, 'error'); }
  };
  const selected = lib.list.filter(p => S.sel.has(p.id));
  return <>
    <header className="page-head"><div><h1>Proxies</h1><div className="muted">{plural(lib.list.length, 'proxy')} in library{summary ? <> · {summary.templates} template{summary.templates === 1 ? '' : 's'} · {summary.testedOk} ok / {summary.testedFailed} failed · {summary.providerAccounts} provider account{summary.providerAccounts === 1 ? '' : 's'}</> : null}</div></div>
      <div className="row"><button disabled={!lib.list.length || batch?.running} onClick={() => test(lib.list.filter(p => !p.tags.includes('template')).map(p => p.id))} title="Test every proxy shown below (templates are skipped)"><Icon name="bolt" /> Test all{lib.list.length ? ` (${lib.list.filter(p => !p.tags.includes('template')).length})` : ''}</button>
        <button onClick={() => setDialog({ kind: 'import' })}><Icon name="upload" /> Import</button>
        <button onClick={() => setDialog({ kind: 'edit', data: null, template: true })}>New template</button>
        <button className="primary" onClick={() => setDialog({ kind: 'edit', data: null })}><Icon name="plus" /> Add proxy</button></div></header>
    {summary && <div className="proxy-summary">
      <section className="stat"><span>Working</span><b className="ok-text">{summary.testedOk}</b></section>
      <section className="stat"><span>Failing</span><b className="err-text">{summary.testedFailed}</b></section>
      <section className="stat"><span>Templates</span><b>{summary.templates}</b></section>
      <section className="stat"><span>Provider accounts</span><b>{summary.providerAccounts}</b></section>
    </div>}
    {analytics && <p className="muted small">{analytics.checksLast7Days} checks in last 7 days{analytics.avgOkLatencyMs != null ? ` · ${analytics.avgOkLatencyMs} ms avg latency` : ''} · {analytics.profilesDirect} direct / {analytics.profilesAssigned} proxied profiles</p>}
    {!!groups.length && <div className="chips">{groups.slice(0, 12).map(g => <button key={g.tag} type="button" className="tag" onClick={() => setTag(g.tag === '_untagged' ? '' : g.tag)}>{g.tag === '_untagged' ? 'Untagged' : g.tag} ({g.count})</button>)}</div>}
    {batch && <section className="notice batch-progress" role="status" aria-live="polite" aria-label="Proxy test progress">
      <div className="batch-line"><strong>{batch.running ? `Testing ${batch.done} of ${batch.total}…` : batchSummary({ ...batch, failed: batch.failedItems || [] })}</strong>
        {batch.running && <button type="button" onClick={() => { stopBatch.current = true; }}>Cancel</button>}
        {!batch.running && batch.failed > 0 && <button type="button" onClick={() => { setStatus('failed'); }}>Show failing</button>}
        {!batch.running && <button type="button" className="ghost" onClick={() => setBatch(null)}>Dismiss</button>}</div>
      <progress max={batch.total} value={batch.done} aria-hidden="true" />
      {!batch.running && batch.failedItems?.length > 0 && <p className="muted small">{batch.failedItems.slice(0, 3).map(f => proxyErrorLabel(f.error)).join(' · ')}{batch.failedItems.length > 3 ? ` · and ${batch.failedItems.length - 3} more` : ''}</p>}
    </section>}
    <div className="toolbar">
      <div className="search"><Icon name="search" /><input type="search" placeholder="Search name, host, username, tags…" value={q} onChange={e => setQ(e.target.value)} /></div>
      <select value={status} onChange={e => setStatus(e.target.value)} aria-label="Status filter"><option value="">Any status</option><option value="ok">Working</option><option value="failed">Failing</option><option value="untested">Untested</option></select>
      <select value={tag} onChange={e => setTag(e.target.value)} aria-label="Tag filter"><option value="">All tags</option><option value="template">Templates only</option>{tags.filter(t => t !== 'template').map(t => <option key={t}>{t}</option>)}</select>
      {!!lib.list.length && <label className="proxy-selectall"><input type="checkbox" aria-label="Select all" checked={S.all} ref={el => el && (el.indeterminate = S.some)} onChange={S.toggleAll} /> Select all</label>}
    </div>
    {S.sel.size > 0 && <div className="bulkbar"><strong>{S.sel.size} selected</strong>
      <button onClick={() => test([...S.sel])}><Icon name="bolt" /> Test</button>
      <button className="ghost-danger" onClick={() => setDialog({ kind: 'bulk-delete' })}><Icon name="trash" /> Delete</button>
      <button className="ghost" onClick={S.clear}>Clear</button></div>}
    <PageError message={lib.available && lib.error ? lib.error : null} />
    <div className="proxy-cards">
      {lib.list.map(p => <ProxyCard key={p.id} p={p} testing={!!testing[p.id]} selected={S.sel.has(p.id)}
        onToggle={() => S.toggle(p.id)} onTest={() => test([p.id])} onTag={setTag}
        onHistory={() => setDialog({ kind: 'history', data: p })} onEdit={() => setDialog({ kind: 'edit', data: p })}
        onDelete={() => remove(p, false)}
        onInstantiate={async () => { try { await api(`/api/proxies/templates/${p.id}/instantiate`, { method: 'POST', body: { name: p.name.replace(/template/i, '').trim() || `${p.name} live` } }); toast('Live proxy created from template', 'success'); lib.reload(); } catch (e) { toast(e.message, 'error'); } }}
        onDuplicate={async () => { try { await api(`/api/proxies/${p.id}/duplicate`, { method: 'POST', body: { name: `${p.name} template`, asTemplate: true } }); toast('Template preset created', 'success'); lib.reload(); } catch (e) { toast(e.message, 'error'); } }}
      />)}
      {lib.available && !lib.list.length && <div className="proxy-cards-empty"><EmptyState {...emptyState('proxies', { filtered: Boolean(q || status || tag) })}
        onAction={a => a === 'clear-filters' ? (setQ(''), setStatus(''), setTag('')) : a === 'add' ? setDialog({ kind: 'edit', data: null }) : setDialog({ kind: 'import' })} /></div>}
    </div>
    <ProviderPanel onChanged={lib.reload} />
    {dialog?.kind === 'history' && <LatencyHistory proxy={dialog.data} onClose={() => setDialog(null)} />}
    {dialog?.kind === 'edit' && <ProxyEditor proxy={dialog.data} templateMode={!!dialog.template} onClose={() => setDialog(null)} onSaved={() => { setDialog(null); lib.reload(); }} />}
    {dialog?.kind === 'import' && <ImportDialog onClose={() => setDialog(null)} onDone={lib.reload} />}
    {dialog?.kind === 'force' && <Confirm title="Proxy is in use" danger confirmLabel="Unassign and delete" message={`${dialog.msg} Deleting it switches those profiles to a direct connection.`} onConfirm={() => remove(dialog.data, true)} onClose={() => setDialog(null)} />}
    {dialog?.kind === 'bulk-delete' && <Confirm title={`Delete ${plural(selected.length, 'proxy')}`} danger confirmLabel="Delete" message={`Delete ${plural(selected.length, 'proxy')}? Any profiles using them switch to a direct connection.`}
      onConfirm={async () => { const r = await runAll(selected, p => api(`/api/proxies/${p.id}?force=1`, { method: 'DELETE' })); toast(`Deleted ${r.ok}${r.failed.length ? `, ${r.failed.length} failed` : ''}`, r.failed.length ? 'error' : 'success'); lib.reload(); }} onClose={() => setDialog(null)} />}
  </>;
}

// A health score 0-100 from the last test: lower latency scores higher. Failing/untested have no score (ring shows a mark).
function healthScore(p) {
  if (p.lastTest?.status !== 'ok') return null;
  const ms = p.lastTest.latencyMs || 0;
  return Math.max(5, Math.min(100, Math.round(100 - Math.min(80, ms / 3))));
}
// Two-letter country code (from a provider's own metadata, when present) to a flag emoji. No guessing from IP.
function flagEmoji(cc) {
  if (typeof cc !== 'string' || !/^[A-Za-z]{2}$/.test(cc)) return '';
  return String.fromCodePoint(...[...cc.toUpperCase()].map(c => 0x1f1e6 + c.charCodeAt(0) - 65));
}
function proxyCountry(p) { return p.providerMeta?.countryCode || p.providerMeta?.country || ''; }

// Mini bar chart of recent health checks (oldest→newest). Failing checks show as short red bars. Empty when untested.
function CardSparkline({ series }) {
  if (!Array.isArray(series) || !series.length) return <span className="pcard-spark empty" aria-hidden="true" />;
  const oks = series.filter(s => s.status === 'ok' && s.latencyMs).map(s => s.latencyMs);
  const max = Math.max(1, ...oks);
  return <span className="pcard-spark" role="img" aria-label="Recent latency checks">
    {series.map((s, i) => {
      const bad = s.status !== 'ok';
      const h = bad ? 5 : Math.max(3, Math.round((s.latencyMs / max) * 20));
      return <span key={i} className={bad ? 'bad' : ''} style={{ height: h + 'px' }} />;
    })}
  </span>;
}

function ProxyCard({ p, testing, selected, onToggle, onTest, onTag, onHistory, onEdit, onDelete, onInstantiate, onDuplicate }) {
  const st = testing ? 'testing' : (p.lastTest?.status || 'untested');
  const label = { ok: 'Working', failed: 'Failing', untested: 'Untested', testing: 'Testing' }[st];
  const tone = { ok: 'ok', failed: 'bad', untested: 'idle', testing: 'idle' }[st];
  const score = healthScore(p);
  const isTemplate = p.tags.includes('template');
  const cc = proxyCountry(p);
  const ringP = st === 'ok' ? score : 0;
  const ringText = testing ? '…' : st === 'ok' ? score : st === 'failed' ? '!' : '–';
  return <article className={'pcard' + (selected ? ' selected' : '')}>
    <label className="pcard-pick"><input type="checkbox" aria-label={'Select ' + p.name} checked={selected} onChange={onToggle} /></label>
    <header className="pcard-head">
      <div className={'pcard-ring ring-' + tone} style={{ '--p': ringP }}><b>{ringText}</b></div>
      <div className="pcard-id">
        <div className="pcard-name" title={p.name}>{p.name}</div>
        <div className="pcard-tags">{p.tags.length ? p.tags.map(t => <button key={t} type="button" className="tag" onClick={() => onTag(t)}>{t}</button>) : <span className="muted small">No tags</span>}</div>
      </div>
      <span className={'pcard-status ' + tone}><i />{label}</span>
    </header>
    <div className="pcard-exit">
      {cc && <span className="pcard-flag">{flagEmoji(cc)}</span>}
      <span className="mono-sm">{p.type}://{p.host}:{p.port}</span>
      {p.location && <span className="pcard-pin" title={`Location pinned: ${p.location.latitude.toFixed(3)}, ${p.location.longitude.toFixed(3)}${p.location.timezone ? ' · ' + p.location.timezone : ''}`}>📍 pinned</span>}
    </div>
    <div className="pcard-line small">
      {st === 'ok' && p.lastTest?.ip ? <span className="ok-text">{p.lastTest.ip}</span>
        : st === 'failed' ? <span className="err-text">{proxyErrorLabel(p.lastTest.error)}</span>
        : <span className="muted">Never tested</span>}
      {p.lastTest?.testedAt && <span className="muted"> · {new Date(p.lastTest.testedAt).toLocaleDateString()}</span>}
    </div>
    <div className="pcard-metrics">
      <div><span>Latency</span><b className={st === 'ok' ? 'ok-text' : ''}>{st === 'ok' ? p.lastTest.latencyMs + ' ms' : '—'}</b></div>
      <div><span>Profiles</span><b>{p.assignedProfiles || 0}</b></div>
      <div><span>Auth</span><b>{p.username ? <><Icon name="lock" size={11} /> yes</> : 'none'}</b></div>
      <div className="pcard-trend"><span>Recent</span><CardSparkline series={p.latencySeries} /></div>
    </div>
    <footer className="pcard-foot">
      <button className="pcard-test" disabled={testing} onClick={onTest}><Icon name="bolt" /> Test</button>
      <button className="pcard-ghost" onClick={onHistory}><Icon name="diagnostics" /> History</button>
      <button className="pcard-ghost" onClick={onEdit}><Icon name="edit" /> Edit</button>
      {isTemplate
        ? <button className="icon-btn" title="Create live proxy from template" aria-label={'Instantiate ' + p.name} onClick={onInstantiate}><Icon name="plus" /></button>
        : <button className="icon-btn" title="Duplicate as template preset" aria-label={'Duplicate ' + p.name} onClick={onDuplicate}><Icon name="copy" /></button>}
      <button className="icon-btn danger" title="Delete" aria-label={'Delete ' + p.name} onClick={onDelete}><Icon name="trash" /></button>
    </footer>
  </article>;
}

function ProxyEditor({ proxy, onClose, onSaved, templateMode = false }) {
  const toast = useToast();
  const isTemplate = templateMode || !!proxy?.tags?.includes('template');
  const [f, setF] = useState(() => proxy ? { ...proxy, password: '', tags: proxy.tags.filter(t => t !== 'template').join(', ') } : { name: '', type: 'http', host: '', port: '', username: '', password: '', tags: '' });
  const [clearPw, setClearPw] = useState(false), [result, setResult] = useState(null), [saving, setSaving] = useState(false);
  // Optional manual geo pin for this proxy's exit. Empty latitude/longitude means "detect from the proxy IP".
  const [loc, setLoc] = useState(() => proxy?.location || null);
  const [detecting, setDetecting] = useState(false);
  const setLocField = (k, v) => setLoc(l => ({ ...(l || {}), [k]: v }));
  const detect = async () => {
    if (!proxy) return;
    setDetecting(true);
    try {
      const r = await api(`/api/proxies/${proxy.id}/test?location=1`, { method: 'POST' });
      if (r.location && r.location.latitude != null) { setLoc({ latitude: r.location.latitude, longitude: r.location.longitude, timezone: r.location.timezone || '', accuracy: r.location.accuracy || '' }); toast('Location detected — review and Save to pin it', 'success'); }
      else toast(r.locationError || (r.ok ? 'No location could be resolved for this proxy exit' : 'Proxy test failed'), 'error');
    } catch (e) { toast(e.message, 'error'); }
    setDetecting(false);
  };
  const set = (k, v) => setF({ ...f, [k]: v });
  const save = async (andTest) => {
    if (!f.host.trim() || !f.port) return toast('Host and port are required', 'error');
    const body = { name: f.name.trim() || undefined, type: f.type, host: f.host.trim(), port: Number(f.port), username: f.username, tags: f.tags.split(',').map(t => t.trim()).filter(t => t && t !== 'template') };
    if (f.password || !proxy) body.password = f.password; else if (clearPw) body.password = '';
    // The manual pin travels on edits of a live proxy only. Blank coordinates clear it (back to auto-detect).
    if (proxy && !isTemplate) {
      const lat = Number(loc?.latitude), lon = Number(loc?.longitude);
      body.location = Number.isFinite(lat) && String(loc?.latitude).trim() !== '' && Number.isFinite(lon) && String(loc?.longitude).trim() !== ''
        ? { latitude: lat, longitude: lon, ...(loc.timezone ? { timezone: String(loc.timezone).trim() } : {}), ...(loc.accuracy ? { accuracy: Number(loc.accuracy) } : {}) }
        : null;
    }
    setSaving(true);
    try {
      const url = !proxy
        ? (isTemplate ? '/api/proxies/templates' : '/api/proxies')
        : (isTemplate ? `/api/proxies/templates/${proxy.id}` : `/api/proxies/${proxy.id}`);
      const method = proxy ? 'PATCH' : 'POST';
      const p = await api(url, { method, body });
      if (andTest && !isTemplate) { setResult({ busy: true }); const r = await api(`/api/proxies/${p.id}/test`, { method: 'POST' }); setResult(r); setSaving(false); if (!r.ok) return; }
      toast(proxy ? (isTemplate ? 'Template saved' : 'Proxy saved') : (isTemplate ? 'Template added' : 'Proxy added'), 'success'); onSaved();
    } catch (e) { toast(e.message, 'error'); setResult(null); }
    setSaving(false);
  };
  const title = proxy ? (isTemplate ? 'Edit template' : 'Edit proxy') : (isTemplate ? 'New template' : 'Add proxy');
  return <Dialog title={title} onClose={onClose} footer={<><ProxyTestResult r={result} /><span className="grow" />
    <button onClick={onClose}>Cancel</button>{!isTemplate && <button disabled={saving} onClick={() => save(true)}>Save and test</button>}<button className="primary" disabled={saving} onClick={() => save(false)}>Save</button></>}>
    <label>Name<input autoFocus value={f.name} onChange={e => set('name', e.target.value)} placeholder="Defaults to type://host:port" /></label>
    <div className="proxy-grid">
      <label>Type<select value={f.type} onChange={e => set('type', e.target.value)}><option value="http">HTTP</option><option value="https">HTTPS</option><option value="socks5">SOCKS5</option></select></label>
      <label>Host<input value={f.host} onChange={e => set('host', e.target.value)} placeholder="proxy.example.com" /></label>
      <label>Port<input inputMode="numeric" value={f.port} onChange={e => set('port', e.target.value.replace(/\D/g, ''))} /></label>
      <label className="span2">Username<input value={f.username} onChange={e => set('username', e.target.value)} placeholder="Optional" autoComplete="off" /></label>
      <label>Password<input type="password" value={f.password} disabled={clearPw} onChange={e => set('password', e.target.value)} placeholder={proxy?.hasPassword ? 'Unchanged' : 'Optional'} autoComplete="new-password" /></label>
    </div>
    {proxy?.hasPassword && <label className="check"><input type="checkbox" checked={clearPw} onChange={e => setClearPw(e.target.checked)} /> Remove saved password</label>}
    <label>Tags<input value={f.tags} onChange={e => set('tags', e.target.value)} placeholder="comma, separated" /></label>
    {!isTemplate && <fieldset className="proxy-geo">
      <legend>Exit location</legend>
      <p className="muted small">Where this proxy exits, used for geolocation, timezone and Google Maps. Leave blank to detect it from the proxy IP; pin it when detection lands in the wrong place.</p>
      <div className="proxy-grid">
        <label>Latitude<input inputMode="decimal" value={loc?.latitude ?? ''} onChange={e => setLocField('latitude', e.target.value)} placeholder="e.g. 31.9686" /></label>
        <label>Longitude<input inputMode="decimal" value={loc?.longitude ?? ''} onChange={e => setLocField('longitude', e.target.value)} placeholder="e.g. -99.9018" /></label>
        <label>Timezone<input value={loc?.timezone ?? ''} onChange={e => setLocField('timezone', e.target.value)} placeholder="Auto from coordinates" /></label>
        <label>Accuracy (m)<input inputMode="numeric" value={loc?.accuracy ?? ''} onChange={e => setLocField('accuracy', e.target.value.replace(/\D/g, ''))} placeholder="5000" /></label>
      </div>
      <div className="row">
        <button type="button" disabled={!proxy || detecting} onClick={detect}>{detecting ? 'Detecting…' : 'Detect from proxy'}</button>
        <button type="button" className="ghost" disabled={!loc} onClick={() => setLoc(null)}>Clear pin</button>
      </div>
      {!proxy && <p className="muted small">Save the proxy first, then detect or pin its location.</p>}
    </fieldset>}
    {proxy?.assignedProfiles > 0 && <p className="muted">Used by {plural(proxy.assignedProfiles, 'profile')}. Running profiles pick up changes on their next launch.</p>}
  </Dialog>;
}

function ImportDialog({ onClose, onDone }) {
  const [text, setText] = useState(''), [type, setType] = useState('http'), [tags, setTags] = useState(''), [res, setRes] = useState(null), [busy, setBusy] = useState(false);
  const toast = useToast();
  const lines = text.split('\n').filter(l => l.trim() && !l.trim().startsWith('#')).length;
  const run = async () => {
    setBusy(true);
    try { setRes(await api('/api/proxies/import', { method: 'POST', body: { text, defaultType: type, tags: tags.split(',').map(t => t.trim()).filter(Boolean) } })); onDone(); }
    catch (e) { toast(e.message, 'error'); }
    setBusy(false);
  };
  return <Dialog wide title="Import proxies" onClose={onClose} footer={res ? <button className="primary" onClick={onClose}>Done</button> : <><button onClick={onClose}>Cancel</button><button className="primary" disabled={!lines || lines > 1000 || busy} onClick={run}>{busy ? 'Importing…' : `Import ${plural(lines, 'line')}`}</button></>}>
    {!res ? <>
      <textarea className="mono-input" rows="10" value={text} onChange={e => setText(e.target.value)} placeholder={'1.2.3.4:8080\nsocks5://user:pass@10.0.0.5:1080'} spellCheck="false" />
      <div className="two"><label>Type for lines without a scheme<select value={type} onChange={e => setType(e.target.value)}><option value="http">HTTP</option><option value="https">HTTPS</option><option value="socks5">SOCKS5</option></select></label>
        <label>Tags for all imported<input value={tags} onChange={e => setTags(e.target.value)} placeholder="e.g. batch-1" /></label></div>
    </> : <>
      <p><strong>{res.created}</strong> created · <strong>{res.duplicates}</strong> duplicates skipped · <strong className={res.failed ? 'err-text' : ''}>{res.failed}</strong> failed</p>
      {res.failed > 0 && <table className="grid small"><tbody>{res.results.filter(r => !r.ok).map(r => <tr key={r.line}><td className="muted">Line {r.line}</td><td className="mono-sm">{r.input}</td><td className="err-text">{r.error}</td></tr>)}</tbody></table>}
    </>}
  </Dialog>;
}

function LatencyHistory({ proxy, onClose }) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { api(`/api/proxies/${proxy.id}/checks`).then(setRows).catch(e => setError(e.message)); }, [proxy.id]);
  return <Dialog title={`Latency · ${proxy.name}`} onClose={onClose} footer={<button onClick={onClose}>Close</button>}>
    {error && <p className="err-text">{error}</p>}
    {!rows && !error && <p className="muted">Loading recorded checks…</p>}
    {rows && !rows.length && <p className="muted">No local health checks are stored for this proxy yet. Test it to record latency.</p>}
    {!!rows?.length && <table className="grid"><thead><tr><th>When</th><th>Status</th><th>Latency</th><th>Error</th></tr></thead><tbody>
      {rows.map((row, index) => <tr key={row.testedAt + index}><td className="muted">{new Date(row.testedAt).toLocaleString()}</td><td>{row.status}</td><td>{row.latencyMs} ms</td><td>{row.error || ''}</td></tr>)}
    </tbody></table>}
    {proxy.provider && <p className="muted">Provider: {proxy.provider}{proxy.providerMeta?.valid == null ? '' : ` · provider valid: ${proxy.providerMeta.valid}`}</p>}
  </Dialog>;
}
function LegacySummary() {
  const [list, setList] = useState([]);
  useEffect(() => { api('/api/profiles').then(setList).catch(() => {}); }, []);
  const proxies = Object.values(list.filter(p => p.proxy).reduce((m, p) => { const k = `${p.proxy.type}://${p.proxy.host}:${p.proxy.port}`; (m[k] ||= { key: k, auth: !!p.proxy.username, profiles: [] }).profiles.push(p.name); return m; }, {}));
  return <>
    <header className="page-head"><h1>Proxies</h1></header>
    <div className="notice">This server doesn't have the proxy library yet, so proxies are set per profile in the profile editor. Here's a read-only summary.</div>
    <div className="table-wrap"><table className="grid"><thead><tr><th>Proxy</th><th>Auth</th><th>Used by</th></tr></thead><tbody>
      {proxies.map(p => <tr key={p.key}><td className="mono-sm">{p.key}</td><td>{p.auth ? 'Yes' : 'No'}</td><td>{p.profiles.join(', ')}</td></tr>)}
      {!proxies.length && <tr><td colSpan="3" className="empty">No profiles use a proxy yet.</td></tr>}
    </tbody></table></div>
  </>;
}
