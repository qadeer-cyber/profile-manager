import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { useToast } from '../components/Toasts.jsx';
import { Dialog } from '../components/Dialog.jsx';

// Team roster + per-workspace share roles for the encrypted sync relay. Admins add teammates (one roster row per
// teammate device), hand each a one-time access token, and grant per-workspace "Can view" (reader) or "Can edit"
// (writer) roles. Nothing here shares profile contents, cookies or proxy credentials — only who may pull or push
// which shared workspace through the relay.
const ROLE_LABEL = { reader: 'Can view', writer: 'Can edit' };

export function TeamPage() {
  const toast = useToast();
  const [members, setMembers] = useState([]);
  const [workspaces, setWorkspaces] = useState([]);
  const [dialog, setDialog] = useState(null);
  const [reveal, setReveal] = useState(null); // { name, token } shown once
  const load = useCallback(async () => {
    try {
      setMembers(await api('/api/team/members'));
      setWorkspaces(await api('/api/workspaces'));
    } catch (e) { toast(e.message, 'error'); }
  }, [toast]);
  useEffect(() => { load(); }, [load]);

  const act = async (fn, okMsg) => { try { const r = await fn(); if (okMsg) toast(okMsg, 'success'); await load(); return r; } catch (e) { toast(e.message, 'error'); } };

  return <>
    <header className="page-head">
      <div><h1>Team</h1><p className="muted">Share workspaces with teammates through the encrypted sync relay. Each member gets a one-time device token and per-workspace roles. Profiles, cookies and proxy passwords are never shared here — only who may pull or push which workspace.</p></div>
      <div className="row"><button className="primary" onClick={() => setDialog({ kind: 'new' })}>Add member</button></div>
    </header>

    <div className="workspace-cards">
      {members.map(m => <article className={'panel workspace-card' + (m.disabled ? ' team-disabled' : '')} key={m.id}>
        <header>
          <h2>{m.name}</h2>
          <span className={'pill ' + (m.orgRole === 'admin' ? 'pill-admin' : '')}>{m.orgRole === 'admin' ? 'Admin' : 'Member'}</span>
          {m.disabled && <span className="pill pill-danger">Disabled</span>}
        </header>
        {m.email && <p className="muted small">{m.email}</p>}
        <p className="muted small">
          {m.hasToken
            ? <>Device token active <code className="token-hint">…{m.tokenHint}</code></>
            : <span className="warn-text">No device token — this member can’t connect until you issue one.</span>}
        </p>
        <div className="team-roles">
          {m.workspaces.length === 0 && <span className="muted small">No workspace access yet.</span>}
          {m.workspaces.map(w => {
            const ws = workspaces.find(x => x.id === w.workspaceId);
            return <span key={w.workspaceId} className={'role-chip role-' + w.role}>{ws?.name || w.workspaceId.slice(0, 8)} · {ROLE_LABEL[w.role]}</span>;
          })}
        </div>
        <div className="actions">
          <button onClick={() => setDialog({ kind: 'roles', data: m })}>Workspace roles</button>
          <button onClick={() => act(async () => { const r = await api(`/api/team/members/${m.id}/token/rotate`, { method: 'POST' }); setReveal({ name: m.name, token: r.token }); }, 'New token issued')}>{m.hasToken ? 'Rotate token' : 'Issue token'}</button>
          {m.hasToken && <button onClick={() => act(() => api(`/api/team/members/${m.id}/token/revoke`, { method: 'POST' }), 'Token revoked')}>Revoke token</button>}
          <button onClick={() => act(() => api(`/api/team/members/${m.id}`, { method: 'PATCH', body: { disabled: !m.disabled } }), m.disabled ? 'Member enabled' : 'Member disabled')}>{m.disabled ? 'Enable' : 'Disable'}</button>
          <button onClick={() => setDialog({ kind: 'edit', data: m })}>Edit</button>
          <button className="ghost-danger" onClick={() => { if (confirm(`Remove ${m.name} from the team? Their token stops working immediately.`)) act(() => api(`/api/team/members/${m.id}`, { method: 'DELETE' }), 'Member removed'); }}>Remove</button>
        </div>
      </article>)}
      {!members.length && <section className="panel empty">Add a teammate to share workspaces with them. You’ll get a one-time access token to hand over securely.</section>}
    </div>

    <RelaySetup members={members} />

    {dialog?.kind === 'new' && <MemberForm onClose={() => setDialog(null)} onDone={(created) => { setDialog(null); if (created?.token) setReveal({ name: created.member.name, token: created.token }); load(); }} toast={toast} />}
    {dialog?.kind === 'edit' && <MemberForm member={dialog.data} onClose={() => setDialog(null)} onDone={() => { setDialog(null); load(); }} toast={toast} />}
    {dialog?.kind === 'roles' && <RolesDialog member={dialog.data} workspaces={workspaces} onClose={() => setDialog(null)} onDone={load} toast={toast} />}
    {reveal && <TokenReveal name={reveal.name} token={reveal.token} onClose={() => setReveal(null)} toast={toast} />}
  </>;
}

function MemberForm({ member, onClose, onDone, toast }) {
  const editing = !!member;
  const [name, setName] = useState(member?.name || '');
  const [email, setEmail] = useState(member?.email || '');
  const [orgRole, setOrgRole] = useState(member?.orgRole || 'member');
  const [withToken, setWithToken] = useState(true);
  return <Dialog title={editing ? 'Edit member' : 'Add team member'} onClose={onClose} footer={<><button onClick={onClose}>Cancel</button>
    <button className="primary" disabled={!name.trim()} onClick={async () => {
      try {
        if (editing) { await api(`/api/team/members/${member.id}`, { method: 'PATCH', body: { name: name.trim(), email: email.trim(), orgRole } }); toast('Member updated', 'success'); onDone(); }
        else { const r = await api('/api/team/members', { method: 'POST', body: { name: name.trim(), email: email.trim(), orgRole, withToken } }); toast('Member added', 'success'); onDone(r); }
      } catch (e) { toast(e.message, 'error'); }
    }}>{editing ? 'Save' : 'Add'}</button></>}>
    <label>Name<input autoFocus value={name} onChange={e => setName(e.target.value)} /></label>
    <label>Email (optional)<input type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="teammate@example.com" /></label>
    <label>Role
      <select value={orgRole} onChange={e => setOrgRole(e.target.value)}>
        <option value="member">Member</option>
        <option value="admin">Admin</option>
      </select>
    </label>
    {!editing && <label className="check"><input type="checkbox" checked={withToken} onChange={e => setWithToken(e.target.checked)} /> Issue a device token now (shown once)</label>}
  </Dialog>;
}

function RolesDialog({ member, workspaces, onClose, onDone, toast }) {
  const [roles, setRoles] = useState(() => Object.fromEntries(member.workspaces.map(w => [w.workspaceId, w.role])));
  const set = async (workspaceId, role) => {
    try {
      await api(`/api/team/members/${member.id}/workspaces/${workspaceId}`, { method: 'PUT', body: { role } });
      setRoles(prev => { const next = { ...prev }; if (role) next[workspaceId] = role; else delete next[workspaceId]; return next; });
      onDone();
    } catch (e) { toast(e.message, 'error'); }
  };
  return <Dialog title={`Workspace roles — ${member.name}`} onClose={onClose} footer={<button className="primary" onClick={onClose}>Done</button>}>
    <p className="muted small">“Can view” lets this member pull the shared workspace; “Can edit” also lets them push changes.</p>
    {!workspaces.length && <p className="muted">Create a workspace first to share it.</p>}
    <div className="team-role-grid">
      {workspaces.map(ws => <div className="team-role-row" key={ws.id}>
        <span className="team-role-ws">{ws.name}</span>
        <div className="seg">
          <button className={!roles[ws.id] ? 'sel' : ''} onClick={() => set(ws.id, null)}>None</button>
          <button className={roles[ws.id] === 'reader' ? 'sel' : ''} onClick={() => set(ws.id, 'reader')}>Can view</button>
          <button className={roles[ws.id] === 'writer' ? 'sel' : ''} onClick={() => set(ws.id, 'writer')}>Can edit</button>
        </div>
      </div>)}
    </div>
  </Dialog>;
}

function TokenReveal({ name, token, onClose, toast }) {
  return <Dialog title="Device access token" onClose={onClose} footer={<button className="primary" onClick={onClose}>I’ve saved it</button>}>
    <p className="muted small">Give this token to <strong>{name}</strong> through a secure channel. It is shown only once — AZWAH stores only a hash and can’t show it again. If it’s lost, rotate the token.</p>
    <div className="token-reveal">
      <code>{token}</code>
      <button onClick={async () => { try { await navigator.clipboard.writeText(token); toast('Token copied', 'success'); } catch { toast('Copy failed — select the text manually', 'error'); } }}>Copy</button>
    </div>
  </Dialog>;
}

// The principals block an admin pastes into the relay config (scripts/workspace-sync-server.mjs reads a JSON file with
// a "principals" field). It contains only token hashes and workspace roles — never a token or any profile data.
function RelaySetup({ members }) {
  const [principals, setPrincipals] = useState(null);
  const [open, setOpen] = useState(false);
  const toast = useToast();
  const load = useCallback(async () => { try { setPrincipals(await api('/api/team/principals')); } catch (e) { toast(e.message, 'error'); } }, [toast]);
  useEffect(() => { if (open && !principals) load(); }, [open, principals, load]);
  const ready = members.filter(m => m.hasToken && !m.disabled && m.workspaces.length).length;
  return <section className="panel team-relay">
    <header className="row"><h2>Relay setup</h2><button onClick={() => { setOpen(o => !o); if (!open) load(); }}>{open ? 'Hide' : 'Show relay principals'}</button></header>
    <p className="muted small">The self-hosted relay (<code>scripts/workspace-sync-server.mjs</code>) authorises teammates from a <code>principals</code> list. {ready} member{ready === 1 ? '' : 's'} are ready to connect. Paste the block below into your relay config’s <code>principals</code> field and restart it. It holds only token hashes — no tokens or profile data.</p>
    {open && <>
      <pre className="code-block" aria-label="Relay principals JSON">{JSON.stringify({ principals: principals || [] }, null, 2)}</pre>
      <button onClick={async () => { try { await navigator.clipboard.writeText(JSON.stringify({ principals: principals || [] }, null, 2)); toast('Principals copied', 'success'); } catch { toast('Copy failed', 'error'); } }}>Copy principals</button>
    </>}
  </section>;
}
