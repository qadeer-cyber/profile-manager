// Team roster + per-workspace share roles for the encrypted workspace sync relay (server/workspace-sync-service.js).
//
// A "member" is a teammate's device that may pull or push shared workspaces through the relay. This module stores only
// what the relay needs to authorise that device: the SHA-256 of its access token (never the token itself), a short
// display hint, an org role used for labelling and defaults, and a per-workspace role the relay understands
// (reader = pull only, writer = pull and push). It never stores profile contents, cookies, proxy credentials, or the
// desktop owner's own identity. Revoking a member deletes its token hash, which immediately stops its token working.
//
// The pure helpers (generateToken, hashToken, buildPrincipals, relayRole) have no database or crypto-at-rest
// dependency and are unit-tested directly; the relay builds its principals list from buildPrincipals(listPrincipals()).

import crypto from 'crypto';
import { db } from './db.js';

const fail = (status, message, code) => Object.assign(new Error(message), { status, code });

export const ORG_ROLES = Object.freeze(['admin', 'member']);
export const SHARE_ROLES = Object.freeze(['reader', 'writer']);

// A device access token the relay will accept: its Bearer grammar is [A-Za-z0-9_-]{32,256}. base64url of 24 random
// bytes is 32 url-safe chars with no padding, so it is always in range and has 192 bits of entropy.
export function generateToken() {
  return crypto.randomBytes(24).toString('base64url');
}

export function hashToken(token) {
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{32,256}$/.test(token)) {
    throw fail(400, 'A device access token must be 32-256 URL-safe characters', 'INVALID_TOKEN');
  }
  return crypto.createHash('sha256').update(token).digest('hex');
}

// Last 4 characters of a token, shown in the roster so an admin can tell two tokens apart without the token itself.
export function tokenHint(token) {
  return typeof token === 'string' && token.length >= 4 ? token.slice(-4) : '';
}

// The relay only understands reader|writer. The org role is a label; it never silently grants workspace access.
export function relayRole(shareRole) {
  return SHARE_ROLES.includes(shareRole) ? shareRole : null;
}

/**
 * Turn roster rows into the exact principals array createWorkspaceSyncService expects:
 *   [{ tokenSha256, workspaces: { [workspaceId]: 'reader'|'writer' } }]
 * Only enabled members that have a token hash AND at least one valid workspace role become principals; everyone else
 * is omitted so a disabled or token-less member can never authenticate.
 * @param {Array<{tokenSha256:string|null, disabled?:boolean, workspaces:Array<{workspaceId:string, role:string}>}>} members
 */
export function buildPrincipals(members = []) {
  const principals = [];
  for (const m of members) {
    if (!m || m.disabled || !/^[0-9a-f]{64}$/.test(m.tokenSha256 || '')) continue;
    const workspaces = {};
    for (const w of m.workspaces || []) {
      const role = relayRole(w.role);
      if (role && /^[0-9a-f-]{36}$/i.test(w.workspaceId || '')) workspaces[w.workspaceId] = role;
    }
    if (Object.keys(workspaces).length) principals.push({ tokenSha256: m.tokenSha256, workspaces });
  }
  return principals;
}

// ---------- db-backed roster ----------

function workspaceRolesOf(memberId) {
  return db.prepare('SELECT workspace_id AS workspaceId, role FROM team_member_workspaces WHERE member_id=? ORDER BY workspace_id').all(memberId);
}

// Public shape of a member. Never includes the token hash: the API and UI only ever see the hint and whether a token
// is set, so the raw hash cannot leak to the renderer or an export.
function publicMember(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    email: row.email || '',
    orgRole: row.org_role,
    hasToken: !!row.token_sha256,
    tokenHint: row.token_hint || '',
    tokenRotatedAt: row.token_rotated_at || null,
    disabled: !!row.disabled,
    workspaces: workspaceRolesOf(row.id),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function listMembers() {
  return db.prepare('SELECT * FROM team_members ORDER BY name COLLATE NOCASE, created_at').all().map(publicMember);
}

export function getMember(id) {
  return publicMember(db.prepare('SELECT * FROM team_members WHERE id=?').get(id));
}

function cleanName(name) {
  const v = String(name || '').trim();
  if (!v || v.length > 120) throw fail(400, 'name must be 1-120 characters', 'INVALID_MEMBER');
  return v;
}

function cleanEmail(email) {
  const v = String(email || '').trim();
  if (v && (v.length > 200 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v))) throw fail(400, 'email is not a valid address', 'INVALID_MEMBER');
  return v;
}

function cleanOrgRole(role, fallback = 'member') {
  if (role == null) return fallback;
  if (!ORG_ROLES.includes(role)) throw fail(400, `orgRole must be one of ${ORG_ROLES.join(', ')}`, 'INVALID_MEMBER');
  return role;
}

// Create a member. If withToken is true a fresh device token is minted and returned ONCE in plaintext; it is never
// stored or returned again. The caller must show it to the admin and then forget it.
export function createMember({ name, email = '', orgRole = 'member', withToken = true } = {}) {
  const cleanedName = cleanName(name);
  const cleanedEmail = cleanEmail(email);
  const role = cleanOrgRole(orgRole);
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  let token = null, sha = null, hint = '', rotatedAt = null;
  if (withToken) { token = generateToken(); sha = hashToken(token); hint = tokenHint(token); rotatedAt = now; }
  db.prepare('INSERT INTO team_members (id,name,email,org_role,token_sha256,token_hint,token_rotated_at,disabled,created_at,updated_at) VALUES (?,?,?,?,?,?,?,0,?,?)')
    .run(id, cleanedName, cleanedEmail, role, sha, hint, rotatedAt, now, now);
  return { member: getMember(id), token };
}

export function updateMember(id, { name, email, orgRole, disabled } = {}) {
  const row = db.prepare('SELECT * FROM team_members WHERE id=?').get(id);
  if (!row) throw fail(404, 'Member not found', 'NOT_FOUND');
  const nextName = name != null ? cleanName(name) : row.name;
  const nextEmail = email != null ? cleanEmail(email) : row.email;
  const nextRole = orgRole != null ? cleanOrgRole(orgRole, row.org_role) : row.org_role;
  const nextDisabled = disabled != null ? (disabled ? 1 : 0) : row.disabled;
  const now = new Date().toISOString();
  db.prepare('UPDATE team_members SET name=?, email=?, org_role=?, disabled=?, updated_at=? WHERE id=?')
    .run(nextName, nextEmail, nextRole, nextDisabled, now, id);
  return getMember(id);
}

// Mint a new device token for an existing member, invalidating the old one. Returns the plaintext token ONCE.
export function rotateToken(id) {
  const row = db.prepare('SELECT id FROM team_members WHERE id=?').get(id);
  if (!row) throw fail(404, 'Member not found', 'NOT_FOUND');
  const token = generateToken();
  const now = new Date().toISOString();
  db.prepare('UPDATE team_members SET token_sha256=?, token_hint=?, token_rotated_at=?, updated_at=? WHERE id=?')
    .run(hashToken(token), tokenHint(token), now, now, id);
  return { member: getMember(id), token };
}

// Remove a member's token hash without deleting the member. The member stays in the roster for history but can no
// longer authenticate until a new token is issued.
export function revokeToken(id) {
  const row = db.prepare('SELECT id FROM team_members WHERE id=?').get(id);
  if (!row) throw fail(404, 'Member not found', 'NOT_FOUND');
  const now = new Date().toISOString();
  db.prepare('UPDATE team_members SET token_sha256=NULL, token_hint=\'\', token_rotated_at=NULL, updated_at=? WHERE id=?').run(now, id);
  return getMember(id);
}

export function deleteMember(id) {
  const info = db.prepare('DELETE FROM team_members WHERE id=?').run(id);
  if (!info.changes) throw fail(404, 'Member not found', 'NOT_FOUND');
  return { id, deleted: true };
}

// Set (or clear, with role=null) a member's role on one workspace.
export function setWorkspaceRole(memberId, workspaceId, role) {
  const member = db.prepare('SELECT id FROM team_members WHERE id=?').get(memberId);
  if (!member) throw fail(404, 'Member not found', 'NOT_FOUND');
  if (!/^[0-9a-f-]{36}$/i.test(workspaceId || '')) throw fail(400, 'workspaceId must be a workspace UUID', 'INVALID_MEMBER');
  const now = new Date().toISOString();
  if (role == null) {
    db.prepare('DELETE FROM team_member_workspaces WHERE member_id=? AND workspace_id=?').run(memberId, workspaceId);
    db.prepare('UPDATE team_members SET updated_at=? WHERE id=?').run(now, memberId);
    return getMember(memberId);
  }
  if (!SHARE_ROLES.includes(role)) throw fail(400, `role must be one of ${SHARE_ROLES.join(', ')} (or null to remove)`, 'INVALID_MEMBER');
  const ws = db.prepare('SELECT id FROM workspaces WHERE id=?').get(workspaceId);
  if (!ws) throw fail(404, 'Workspace not found', 'NOT_FOUND');
  db.prepare(`INSERT INTO team_member_workspaces (member_id,workspace_id,role,created_at,updated_at) VALUES (?,?,?,?,?)
    ON CONFLICT(member_id,workspace_id) DO UPDATE SET role=excluded.role, updated_at=excluded.updated_at`)
    .run(memberId, workspaceId, role, now, now);
  db.prepare('UPDATE team_members SET updated_at=? WHERE id=?').run(now, memberId);
  return getMember(memberId);
}

// Rows for buildPrincipals: every member with their token hash and workspace roles. Internal use (the relay), so this
// one does include the hash — it never reaches the API or UI.
export function listPrincipals() {
  return db.prepare('SELECT id, token_sha256 AS tokenSha256, disabled FROM team_members').all().map(m => ({
    tokenSha256: m.tokenSha256,
    disabled: !!m.disabled,
    workspaces: workspaceRolesOf(m.id),
  }));
}

// The principals array the relay consumes, built from the current roster.
export function syncPrincipals() {
  return buildPrincipals(listPrincipals());
}
