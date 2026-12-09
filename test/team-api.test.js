import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-team-api-'));
process.env.PM_DATA_DIR = dir;
process.env.PM_API_TOKEN = 'team-api';
const { startServer } = await import('../server/app.js');
let server;

const call = async (method, url, payload) => {
  const response = await fetch(server.url + url, {
    method,
    headers: { Authorization: 'Bearer team-api', 'Content-Type': 'application/json' },
    body: payload == null ? undefined : JSON.stringify(payload),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
};

before(async () => { server = await startServer({ port: 0, staticDir: null }); });
after(async () => {
  await server.close();
  try { const { db } = await import('../server/db.js'); db.close(); } catch {}
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
  delete process.env.PM_DATA_DIR;
  delete process.env.PM_API_TOKEN;
});

test('team member lifecycle over HTTP: token shown once, roles, principals', async () => {
  const ws = await call('POST', '/api/v1/workspaces', { name: 'Shared' });
  assert.equal(ws.status, 201);

  const created = await call('POST', '/api/v1/team/members', { name: 'Sara', email: 'sara@example.com', orgRole: 'admin' });
  assert.equal(created.status, 201);
  assert.match(created.body.token, /^[A-Za-z0-9_-]{32,256}$/, 'plaintext token returned once on create');
  assert.equal(created.body.member.hasToken, true);
  assert.equal(created.body.member.tokenHint, created.body.token.slice(-4));
  const id = created.body.member.id;

  // A later GET never includes the token or its hash.
  const fetched = await call('GET', `/api/v1/team/members/${id}`);
  assert.equal(fetched.status, 200);
  assert.ok(!('token' in fetched.body) && !('tokenSha256' in fetched.body), 'no token/hash leaked on read');

  // No workspace role yet -> no principal.
  assert.equal((await call('GET', '/api/v1/team/principals')).body.length, 0);

  // Grant a role -> appears in principals with only a hash.
  const role = await call('PUT', `/api/v1/team/members/${id}/workspaces/${ws.body.id}`, { role: 'writer' });
  assert.equal(role.status, 200);
  const principals = await call('GET', '/api/v1/team/principals');
  assert.equal(principals.body.length, 1);
  assert.match(principals.body[0].tokenSha256, /^[0-9a-f]{64}$/);
  assert.equal(principals.body[0].workspaces[ws.body.id], 'writer');

  // Rotating issues a new token and changes the hint.
  const rotated = await call('POST', `/api/v1/team/members/${id}/token/rotate`);
  assert.equal(rotated.status, 200);
  assert.notEqual(rotated.body.token, created.body.token);

  // Revoking drops the member from principals.
  await call('POST', `/api/v1/team/members/${id}/token/revoke`);
  assert.equal((await call('GET', '/api/v1/team/principals')).body.length, 0);

  // Clearing the role (role:null) and deleting the member.
  await call('PUT', `/api/v1/team/members/${id}/workspaces/${ws.body.id}`, { role: null });
  const del = await call('DELETE', `/api/v1/team/members/${id}`);
  assert.equal(del.status, 204);
  assert.equal((await call('GET', '/api/v1/team/members')).body.length, 0);
  await call('DELETE', `/api/v1/workspaces/${ws.body.id}`);
});

test('invalid team input is rejected over HTTP', async () => {
  assert.equal((await call('POST', '/api/v1/team/members', { name: '' })).status, 400);
  assert.equal((await call('POST', '/api/v1/team/members', { name: 'x', email: 'bad' })).status, 400);
  assert.equal((await call('GET', '/api/v1/team/members/nope')).status, 404);
});
