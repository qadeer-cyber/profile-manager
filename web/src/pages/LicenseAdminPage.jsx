import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { useToast } from '../components/Toasts.jsx';

export function LicenseAdminPage() {
  const toast = useToast();
  const [status, setStatus] = useState(null);
  const [list, setList] = useState(null);
  const [form, setForm] = useState({organization: '', password: '', confirm: '', reference: '', name: '', device: '', days: '30', version: '1.0.0'});
  const [token, setToken] = useState('');
  const load = useCallback(async () => {
    const next = await api('/api/admin/status');
    setStatus(next);
    if (next.unlocked) setList(await api('/api/admin/list'));
    else setList(null);
  }, []);
  useEffect(() => { load().catch(error => toast(error.message, 'error')); }, [load, toast]);
  const set = key => event => setForm(current => ({...current, [key]: event.target.value}));
  const run = async (path, body, success) => {
    try {
      const result = await api(path, {method: 'POST', body});
      if (result?.canceled) return;
      if (result?.token) setToken(result.token);
      toast(success, 'success');
      await load();
    }
    catch (error) { toast(error.message, 'error'); }
  };
  const reference = form.reference.trim(), name = form.name.trim(), device = form.device.trim();
  const deviceOk = /^AZD1-[a-f0-9]{64}$/.test(device);
  const employeeProblem = !reference ? 'Enter the employee reference.' : !name ? 'Enter the employee name.' : !device ? 'Paste the employee’s device code.'
    : !deviceOk ? 'That is not a device code. It starts with AZD1- and has 64 more characters; the employee copies it from Edition → Copy Device Code.' : '';
  const savedEmployee = list?.employees?.find(item => item.reference === reference);
  const daysOk = /^\d+$/.test(form.days.trim()) && Number(form.days) >= 1 && Number(form.days) <= 3650;
  const issueProblem = !reference ? 'Enter or choose an employee reference.' : !savedEmployee ? 'Save this employee first; a license is issued for a saved employee.' : !daysOk ? 'Validity must be 1 to 3650 days.' : '';
  if (!status) return <p className="muted" aria-busy="true">Loading license administration…</p>;
  return <div className="license-admin-page" data-shot="license-admin">
    <div>
      <header className="page-head"><h1>License administration</h1></header>
      <p className="muted">Browser profiles stay available while this vault is locked. The signing key remains in the encrypted vault and is not shown here.</p>
      {!status.exists && <section className="panel"><h2>Create organization</h2>
        <label>Organization<input value={form.organization} onChange={set('organization')} /></label>
        <label>Master password (14 characters minimum)<input type="password" value={form.password} onChange={set('password')} autoComplete="new-password" /></label>
        <label>Confirm password<input type="password" value={form.confirm} onChange={set('confirm')} autoComplete="new-password" /></label>
        <button className="primary" onClick={() => run('/api/admin/init', {organization: form.organization, password: form.password, confirm: form.confirm}, 'Organization vault created')}>Create vault</button>
        <button onClick={() => run('/api/admin/restore', {password: form.password}, 'Vault restored')}>Restore encrypted backup</button>
      </section>}
      {status.exists && !status.unlocked && <section className="panel"><h2>Unlock vault</h2>
        <label>Master password<input type="password" value={form.password} onChange={set('password')} autoComplete="current-password" /></label>
        <button className="primary" onClick={() => run('/api/admin/unlock', {password: form.password}, 'Vault unlocked')}>Unlock</button>
      </section>}
      {status.unlocked && list && <div className="la-grid">
        <section className="panel la-card la-wide la-vault"><div><h2>Vault</h2>
          <p className="muted">Organization <strong>{list.organization}</strong>. The public key is stored with the organization; the signing key stays in the encrypted vault.</p></div>
          <p className="la-stat"><strong>{list.records.length}</strong> issued {list.records.length === 1 ? 'license' : 'licenses'}</p>
          <div className="row"><button onClick={() => run('/api/admin/lock', {}, 'Vault locked')}>Lock vault</button>
            <button onClick={() => run('/api/admin/backup', {}, 'Backup saved')}>Save encrypted backup</button></div>
        </section>
        <section className="panel la-card"><h2><span className="la-step">1</span>Employee</h2>
          {list.employees?.length > 0 && <label>Saved employees
            <select value="" onChange={event => { const found = list.employees.find(item => item.reference === event.target.value); if (found) setForm(current => ({...current, reference: found.reference, name: found.name, device: found.device || current.device})); }}>
              <option value="">Choose to fill the fields…</option>
              {list.employees.map(item => <option key={item.reference} value={item.reference}>{item.reference} · {item.name}</option>)}
            </select></label>}
          <div className="la-two">
            <label>Employee reference<input value={form.reference} onChange={set('reference')} /></label>
            <label>Name<input value={form.name} onChange={set('name')} /></label>
          </div>
          <label>Device code<input value={form.device} onChange={set('device')} spellCheck="false" placeholder="AZD1-…" aria-invalid={!!device && !deviceOk} aria-describedby="employee-hint" /></label>
          <p id="employee-hint" className={'field-hint' + (employeeProblem && device ? ' bad' : '')} role="status">{employeeProblem || (savedEmployee ? 'Saved. Saving again updates this employee.' : 'Ready to save.')}</p>
          <div className="row"><button className="primary" onClick={() => run('/api/admin/employee', {reference, name, device}, 'Employee saved')} disabled={!!employeeProblem}>Save employee</button></div>
        </section>
        <section className="panel la-card"><h2><span className="la-step">2</span>License</h2>
          <p className="muted">For {savedEmployee ? <strong>{savedEmployee.name}</strong> : 'a saved employee'}{reference && <> · {reference}</>}.</p>
          <label>Validity in days<input value={form.days} onChange={set('days')} inputMode="numeric" aria-invalid={!daysOk} /></label>
          <p className={'field-hint' + (issueProblem && reference ? ' bad' : '')} role="status">{issueProblem || `Valid for ${Number(form.days)} days from today.`}</p>
          <div className="row"><button className="primary" onClick={() => run('/api/admin/issue', {reference, days: Number(form.days)}, 'License issued')} disabled={!!issueProblem}>Issue license</button>
            <button disabled={!!issueProblem} onClick={() => { const previous = list.records.find(item => item.label === reference && !item.replacedBy); if (!previous) return toast('No active license for that employee', 'error'); run('/api/admin/issue', {reference, days: Number(form.days), licenseId: previous.id}, 'License reissued'); }}>Reissue</button></div>
          {token && <label>License token<textarea readOnly value={token} rows="4" spellCheck="false" /></label>}
        </section>
        <section className="panel la-card"><h2><span className="la-step">3</span>Office installer</h2>
          <p className="muted">Builds the installer that carries this organization’s public key.</p>
          <label>Installer version<input value={form.version} onChange={set('version')} /></label>
          <div className="row"><button onClick={() => run('/api/admin/office-installer', {version: form.version}, 'Office installer created')}>Generate Office installer</button></div>
        </section>
        <section className="panel la-card la-wide"><h2>Issued licenses</h2>
          {list.records.length === 0 ? <p className="muted">No licenses issued yet. Save an employee, then issue a license.</p>
            : <div className="table-wrap"><table className="grid"><thead><tr><th>Employee</th><th>Device</th><th>Status</th><th>Expires</th></tr></thead><tbody>
              {list.records.map(item => <tr key={item.id}><td>{item.label}</td><td className="mono-sm">{item.device?.slice(0, 16)}…</td><td><span className={'la-status ' + (item.replacedBy ? 'old' : 'live')}>{item.replacedBy ? 'replaced' : 'active'}</span></td><td>{item.expiresAt ? new Date(item.expiresAt).toLocaleDateString() : ''}</td></tr>)}
            </tbody></table></div>}
        </section>
      </div>}
    </div>
  </div>;
}
