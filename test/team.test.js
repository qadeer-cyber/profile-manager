import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-team-'));
process.env.PM_DATA_DIR = dir;
const { db } = await import('../server/db.js');
const team = await import('../server/team.js');
const { createWorkspace } = await import('../server/workspaces.js');

after(() => { db.close(); fs.rmSync(dir, { recursive: true, force: true }); delete process.env.PM_DATA_DIR; });

// ---------- pure helpers ----------

test('generateToken makes relay-valid tokens and hashToken matches the relay digest', () => {
  for (let i = 0; i < 20; i++) {
    const t = team.generateToken();
    assert.match(t, /^[A-Za-z0-9_-]{32,256}$/, 'token fits the relay Bearer grammar');
    assert.equal(team.hashToken(t), crypto.createHash('sha256').update(t).digest('hex'));
    assert.match(team.hashToken(t), /^[0-9a-f]{64}$/);
  }
});

test('hashToken rejects anything that is not a valid token', () => {
  for (const bad of ['', 'short', 'has space!!!!!!!!!!!!!!!!!!!!!!!!!', null, 123]) {
    assert.throws(() => team.hashToken(bad), /device access token/);
  }
});

test('buildPrincipals produces exactly what the relay expects and drops the unusable', () => {
  const okHash = 'a'.repeat(64), otherHash = 'b'.repeat(64);
  const ws1 = crypto.randomUUID(), ws2 = crypto.randomUUID();
  const principals = team.buildPrincipals([
    { tokenSha256: okHash, disabled: false, workspaces: [{ workspaceId: ws1, role: 'writer' }, { workspaceId: ws2, role: 'reader' }] },
    { tokenSha256: otherHash, disabled: true, workspaces: [{ workspaceId: ws1, role: 'writer' }] }, // disabled -> dropped
    { tokenSha256: 'nothex', disabled: false, workspaces: [{ workspaceId: ws1, role: 'reader' }] }, // bad hash -> dropped
    { tokenSha256: 'c'.repeat(64), disabled: false, workspaces: [] }, // no workspaces -> dropped
    { tokenSha256: 'd'.repeat(64), disabled: false, workspaces: [{ workspaceId: ws1, role: 'owner' }] }, // bad role -> dropped
  ]);
  assert.equal(principals.length, 1);
  assert.deepEqual(principals[0], { tokenSha256: okHash, workspaces: { [ws1]: 'writer', [ws2]: 'reader' } });
});

test('buildPrincipals output satisfies the relay principal validation', () => {
  const ws = crypto.randomUUID();
  const principals = team.buildPrincipals([{ tokenSha256: 'e'.repeat(64), workspaces: [{ workspaceId: ws, role: 'reader' }] }]);
  // Same checks createWorkspaceSyncService applies to principals:
  const valid = principals.every(p => /^[0-9a-f]{64}$/.test(p.tokenSha256)
    && p.workspaces && Object.entries(p.workspaces).every(([id, role]) =>
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) && ['reader', 'writer'].includes(role)));
  assert.ok(valid);
});

// ---------- roster CRUD ----------

test('create, update, and token lifecycle of a member', () => {
  const { member, token } = team.createMember({ name: 'Sara', email: 'sara@example.com', orgRole: 'admin' });
  assert.equal(member.name, 'Sara');
  assert.equal(member.orgRole, 'admin');
  assert.ok(member.hasToken);
  assert.equal(member.tokenHint, token.slice(-4));
  assert.match(token, /^[A-Za-z0-9_-]{32,256}$/);
  // The public shape must never leak the hash.
  assert.ok(!('tokenSha256' in member) && !('token' in member));

  const rotated = team.rotateToken(member.id);
  assert.notEqual(rotated.token, token, 'rotating issues a different token');
  assert.equal(rotated.member.tokenHint, rotated.token.slice(-4));

  const revoked = team.revokeToken(member.id);
  assert.equal(revoked.hasToken, false);
  assert.equal(revoked.tokenHint, '');

  const updated = team.updateMember(member.id, { disabled: true, name: 'Sara K' });
  assert.equal(updated.disabled, true);
  assert.equal(updated.name, 'Sara K');
});

test('invalid member input is rejected', () => {
  assert.throws(() => team.createMember({ name: '' }), /1-120/);
  assert.throws(() => team.createMember({ name: 'x', email: 'not-an-email' }), /valid address/);
  assert.throws(() => team.createMember({ name: 'x', orgRole: 'superuser' }), /orgRole/);
});

test('per-workspace roles drive syncPrincipals, and only usable members become principals', () => {
  const ws = createWorkspace({ name: 'Client A' });
  const active = team.createMember({ name: 'Active' });
  const noToken = team.createMember({ name: 'NoToken', withToken: false });
  const disabled = team.createMember({ name: 'Disabled' });

  team.setWorkspaceRole(active.member.id, ws.id, 'writer');
  team.setWorkspaceRole(noToken.member.id, ws.id, 'reader'); // has a role but no token -> dropped
  team.setWorkspaceRole(disabled.member.id, ws.id, 'reader');
  team.updateMember(disabled.member.id, { disabled: true });

  const principals = team.syncPrincipals();
  const mine = principals.filter(p => p.workspaces[ws.id]);
  assert.equal(mine.length, 1, 'only the active, tokened member with a role is a principal');
  assert.equal(mine[0].workspaces[ws.id], 'writer');

  // Clearing the role removes the principal.
  team.setWorkspaceRole(active.member.id, ws.id, null);
  assert.equal(team.syncPrincipals().filter(p => p.workspaces[ws.id]).length, 0);
});

test('setWorkspaceRole validates the workspace and the role', () => {
  const { member } = team.createMember({ name: 'Role test' });
  assert.throws(() => team.setWorkspaceRole(member.id, 'not-a-uuid', 'reader'), /workspaceId/);
  assert.throws(() => team.setWorkspaceRole(member.id, crypto.randomUUID(), 'reader'), /Workspace not found/);
  const ws = createWorkspace({ name: 'WS' });
  assert.throws(() => team.setWorkspaceRole(member.id, ws.id, 'owner'), /role must be one of/);
});

test('deleting a member cascades its workspace roles', () => {
  const ws = createWorkspace({ name: 'Cascade' });
  const { member } = team.createMember({ name: 'Temp' });
  team.setWorkspaceRole(member.id, ws.id, 'reader');
  assert.equal(team.getMember(member.id).workspaces.length, 1);
  team.deleteMember(member.id);
  assert.equal(team.getMember(member.id), null);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM team_member_workspaces WHERE member_id=?').get(member.id).c, 0);
});
