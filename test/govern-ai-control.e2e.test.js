// Govern and Checkmarx One's AI access control (CX-3066, from MZ-01.01.35), for real against the mock Checkmarx One with
// AI_TR=1: the tenant's access control seen, the server key's AI rights shown, a budget that takes away AI Triage only
// leaving AI Remediation, ast-admin named and never taken, and everything put back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHmac, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

import { freePort } from './free-port.js';
import { FIRST_PASSWORD, NEXT_PASSWORD, mockApiKey } from './test-credentials.js';

const MOCK_PORT = await freePort();
const PORT = await freePort();
const HOOK_PORT = await freePort();
const BASE = `http://127.0.0.1:${PORT}`;
const MOCK = `http://127.0.0.1:${MOCK_PORT}`;
const KEY = mockApiKey({ iss: `${MOCK}/auth/realms/acme`, azp: 'integration' });
const SECRET = `whsec-${randomBytes(12).toString('hex')}`;
const children = [];
const keyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'govern-ai-key-'));
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'govern-ai-'));
const script = (...args) => execFileSync(process.execPath, ['scripts/activation.mjs', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const publicKey = script('keygen', path.join(keyDir, 'issuer.pem')).split('\n').pop();
let log = '';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hooks = [];
const hookServer = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    hooks.push({ headers: req.headers, body });
    res.writeHead(204);
    res.end();
  });
});

function browser() {
  let cookie = '';
  return async (method, url, body, headers = {}) => {
    const r = await fetch(BASE + url, { method, headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
    const set = r.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const text = await r.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {}
    return { status: r.status, body: json, text, headers: r.headers };
  };
}
const admin = browser();
const champ = browser();
const ana = browser();
const uma = browser();
const mock = async (p) => (await fetch(MOCK + p)).json();

/** Ask until `done` says so. */
async function until(read, done, what, ms = 20000) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await read();
    if (done(value)) return value;
    if (Date.now() > end) throw new Error(`Timed out waiting for ${what}: ${JSON.stringify(value).slice(0, 1200)}\n${log.slice(-1500)}`);
    await sleep(100);
  }
}
/** Run a cycle now and wait for it to finish. */
async function cycle(as = admin) {
  // A budget's change starts a quick pass of its own: wait for it, then run a cycle of our own.
  let started = await as('POST', '/api/govern/run');
  for (let i = 0; i < 100 && started.body?.started === false; i++) {
    await sleep(100);
    started = await as('POST', '/api/govern/run');
  }
  assert.equal(started.status, 202, JSON.stringify(started.body));
  assert.equal(started.body.started, true, 'a cycle of our own');
  const { body } = await until(() => as('GET', `/api/govern/runs/${started.body.runId}`), (r) => r.body?.run?.finishedAt, 'the cycle');
  return body.run;
}
const restrictions = async () => (await admin('GET', '/api/govern/restrictions')).body.items;
const budgetRow = async (id) => (await admin('GET', `/api/govern/budgets/${id}`)).body.budget;

test.before(async () => {
  await new Promise((r) => hookServer.listen(HOOK_PORT, '127.0.0.1', r));
  children.push(spawn(process.execPath, ['loadtest/mock-cxone.mjs'], { env: { ...process.env, PORT: String(MOCK_PORT), LAT: '1', PROJECTS: '8', RISKS: '4', GOVERN: '1', AI_TR: '1' }, stdio: 'ignore' }));
  const server = spawn(process.execPath, ['src/server.js'], {
    env: {
      ...process.env, PORT: String(PORT), HOST: '127.0.0.1', DATA_DIR: dataDir, ACCEPT_TERMS: 'tests@acme.io', BACKUP_INTERVAL_HOURS: '0',
      CX_API_KEY: KEY, CX_BASE_URL: MOCK, CX_IAM_URL: MOCK, CX_TENANT: 'acme', MZ_ACTIVATION_TEST_KEY: publicKey, GOVERN_TICK_MS: '300',
      ADMIN_EMAIL: 'admin@acme.io', ADMIN_PASSWORD: FIRST_PASSWORD,
      GITHUB_TOKEN: '', GITLAB_TOKEN: '', AZURE_DEVOPS_TOKEN: '', BITBUCKET_TOKEN: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  server.stdout.on('data', (d) => (log += d));
  server.stderr.on('data', (d) => (log += d));
  children.push(server);
  const end = Date.now() + 15000;
  while (!/Successfully authenticated/.test(log)) {
    if (Date.now() > end) throw new Error(log);
    await sleep(100);
  }
  await admin('POST', '/api/session/password', { email: 'admin@acme.io', password: FIRST_PASSWORD });
  await admin('POST', '/api/me/password', { current: FIRST_PASSWORD, next: NEXT_PASSWORD });
  for (const [as, email, role] of [[champ, 'champ@acme.io', 'champion'], [ana, 'ana@acme.io', 'analyst'], [uma, 'uma@acme.io', 'user']]) {
    assert.equal((await admin('POST', '/api/iam/users', { email, role, password: FIRST_PASSWORD })).status, 201, role);
    await as('POST', '/api/session/password', { email, password: FIRST_PASSWORD });
    assert.equal((await as('POST', '/api/me/password', { current: FIRST_PASSWORD, next: NEXT_PASSWORD })).status, 200);
  }
});

test.after(() => {
  for (const child of children) child.kill();
  hookServer.close();
});


test('the tenant has the AI access control, and the server key may start AI Triage and AI Remediation through ast-admin', async () => {
  const applied = await admin('POST', '/api/activation', { code: script('feature', path.join(keyDir, 'issuer.pem'), 'Acme', 'govern', 'on') });
  assert.equal(applied.status, 200, JSON.stringify(applied.body));
  assert.equal((await admin('PUT', '/api/govern/settings', { cycleMinutes: 0 })).status, 200);
  let s = (await admin('GET', '/api/govern/settings')).body;
  assert.equal(s.settings.aiControl, 'follow');
  assert.deepEqual([s.settings.triageRoles, s.settings.remediationRoles], [['triage-with-ai', 'create-ai-triage'], ['remediate-with-ai', 'create-ai-remediation']]);
  const run = await cycle();
  assert.equal(run.steps.aiControl, true);
  s = (await admin('GET', '/api/govern/settings')).body;
  assert.equal(s.aiControl.on, true, JSON.stringify(s.aiControl));
  const access = (await admin('GET', '/api/settings/connections/ai-access')).body;
  assert.deepEqual([access.on, access.triage, access.remediation, access.triageVia, access.remediationVia], [true, true, true, ['ast-admin'], ['ast-admin']], JSON.stringify(access));
  assert.equal((await uma('GET', '/api/settings/connections/ai-access')).status, 403, 'only for those who manage the Checkmarx One integration');
});

test('a budget taking away AI Triage only: triage-with-ai goes, remediate-with-ai and the AI views stay; put back on release', async () => {
  const u = await admin('POST', '/api/govern/budgets', { entityType: 'user', entityId: 'u-uma', amount: 5, countExisting: true, mode: 'enforce', takesAway: 'triage' });
  assert.equal(u.status, 201, JSON.stringify(u.body));
  assert.equal((await budgetRow(u.body.budget.id)).takesAway, 'triage');
  await cycle();
  const list = await until(restrictions, (l) => l.some((x) => x.key === 'user_roles|u-uma' && ['applied', 'partial'].includes(x.state)), 'the restriction');
  const r = list.find((x) => x.key === 'user_roles|u-uma');
  assert.equal(r.state, 'applied', JSON.stringify(r));
  assert.deepEqual([r.taken, r.takesAway], [['triage-with-ai'], ['triage']]);
  assert.deepEqual((await mock('/__iam')).direct['u-uma'].sort(), ['remediate-with-ai', 'view-risk-management'], 'can still remediate and see Risk Orchestration');
  assert.equal((await admin('DELETE', `/api/govern/budgets/${u.body.budget.id}`)).status, 200);
  await cycle();
  await until(async () => (await mock('/__iam')).direct['u-uma'].sort(), (d) => d.includes('triage-with-ai'), 'triage-with-ai back');
  assert.deepEqual((await mock('/__iam')).direct['u-uma'].sort(), ['remediate-with-ai', 'triage-with-ai', 'view-risk-management']);
});

test('ast-admin includes both permissions: named, never taken away; the person partly restricted', async () => {
  const b = await admin('POST', '/api/govern/budgets', { entityType: 'user', entityId: 'u-admin', amount: 5, countExisting: true, mode: 'enforce' });
  assert.equal(b.status, 201, JSON.stringify(b.body));
  await cycle();
  const list = await until(restrictions, (l) => l.some((x) => x.key === 'user_roles|u-admin' && x.state === 'partial'), 'the partial restriction');
  assert.match(list.find((x) => x.key === 'user_roles|u-admin').partial.join(' | '), /ast-admin includes create-ai-triage, create-ai-remediation: Govern does not take ast-admin away/);
  assert.ok((await mock('/__iam')).direct['u-admin'].includes('ast-admin'));
  assert.deepEqual((await mock('/__iam')).direct['u-admin'].filter((r) => r.startsWith('view-')).sort(), ['view-risk-management', 'view-risk-management-dashboard', 'view-scans'], 'the AI views untouched');
});

test('AI views only (as before): the same person loses the views instead', async () => {
  assert.equal((await admin('PUT', '/api/govern/settings', { aiControl: 'views' })).status, 200);
  const b = await admin('POST', '/api/govern/budgets', { entityType: 'user', entityId: 'u-champ', amount: 1, countExisting: true, mode: 'enforce' });
  assert.equal(b.status, 201, JSON.stringify(b.body));
  await cycle();
  await until(restrictions, (l) => l.some((x) => x.key === 'user_roles|u-champ' && x.state === 'applied'), 'the views taken');
  assert.deepEqual((await mock('/__iam')).direct['u-champ'], []);
});
