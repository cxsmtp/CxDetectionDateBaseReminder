// Labs → Scan limits (Beta), for real against the mock Checkmarx One (LIVE_SCANS=1): who sees it, every scan's
// initiator resolved to the person's address from the tenant's users (a username and an address are one person,
// bots are bots), Report only that cancels nothing, an unresolved initiator given an address, Enforce that cancels
// the newest scans past a limit in Checkmarx One and writes each to the audit log, and only an Admin changing it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { freePort } from './free-port.js';
import { FIRST_PASSWORD, NEXT_PASSWORD, mockApiKey } from './test-credentials.js';

const MOCK_PORT = await freePort();
const PORT = await freePort();
const BASE = `http://127.0.0.1:${PORT}`;
const MOCK = `http://127.0.0.1:${MOCK_PORT}`;
const KEY = mockApiKey({ iss: `${MOCK}/auth/realms/acme`, azp: 'integration' });
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scan-limits-'));
const children = [];
let log = '';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function browser() {
  let cookie = '';
  return async (method, url, body) => {
    const r = await fetch(BASE + url, { method, headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const set = r.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const text = await r.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {}
    return { status: r.status, body: json };
  };
}
const admin = browser();
const ana = browser();
const uma = browser();
const mock = async (p) => (await fetch(MOCK + p)).json();
const person = (snap, email) => snap.people.find((p) => p.email === email);

test.before(async () => {
  children.push(spawn(process.execPath, ['loadtest/mock-cxone.mjs'], { env: { ...process.env, PORT: String(MOCK_PORT), LAT: '1', PROJECTS: '3', RISKS: '2', LIVE_SCANS: '1' }, stdio: 'ignore' }));
  const server = spawn(process.execPath, ['src/server.js'], {
    env: {
      ...process.env, PORT: String(PORT), HOST: '127.0.0.1', DATA_DIR: dataDir, ACCEPT_TERMS: 'tests@acme.io', BACKUP_INTERVAL_HOURS: '0',
      CX_API_KEY: KEY, CX_BASE_URL: MOCK, CX_IAM_URL: MOCK, CX_TENANT: 'acme', SCAN_LIMITS_TICK_MS: '600000',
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
  for (const [as, email, role] of [[ana, 'ana@acme.io', 'analyst'], [uma, 'uma@acme.io', 'user']]) {
    assert.equal((await admin('POST', '/api/iam/users', { email, role, password: FIRST_PASSWORD })).status, 201, role);
    await as('POST', '/api/session/password', { email, password: FIRST_PASSWORD });
    assert.equal((await as('POST', '/api/me/password', { current: FIRST_PASSWORD, next: NEXT_PASSWORD })).status, 200);
  }
});

test.after(() => {
  for (const child of children) child.kill();
});

test('in Labs while Beta: the Admin and the Security Analyst see it, a User does not; only the Admin may change it', async () => {
  assert.ok((await admin('GET', '/api/me')).body.permissions.includes('feature.scanLimits'));
  assert.ok((await ana('GET', '/api/me')).body.permissions.includes('feature.scanLimits'));
  assert.ok(!(await uma('GET', '/api/me')).body.permissions.includes('feature.scanLimits'));
  assert.equal((await uma('GET', '/api/scan-limits')).status, 403);
  const seen = await ana('GET', '/api/scan-limits');
  assert.equal(seen.status, 200);
  assert.equal(seen.body.mayManage, false);
  assert.equal((await ana('PUT', '/api/scan-limits/policy', { policy: { all: { running: 1 } } })).status, 403);
  assert.equal((await ana('POST', '/api/scan-limits/enforce', { on: true })).status, 403);
  assert.equal((await admin('POST', '/api/scan-limits/enforce', { on: true })).status, 400, 'nothing to enforce before a limit is saved');
  const bad = await admin('PUT', '/api/scan-limits/policy', { policy: { all: { running: -1 } } });
  assert.deepEqual([bad.status, bad.body.error], [400, 'All users: the running limit must be a whole number, 0 or more.'], 'a wrong limit is said plainly');
});

test('every initiator is a person by address from the tenant\'s users; bots are bots; only the one stranger has no address', async () => {
  const { body } = await admin('GET', '/api/scan-limits');
  assert.equal(body.connected, true);
  assert.equal(body.mayManage, true);
  const s = body.snapshot;
  assert.deepEqual([s.running, s.queued, s.directorySize], [4, 6, 6]);
  const julian = person(s, 'julian.chuan@acme.io');
  assert.deepEqual([julian.name, julian.running, julian.queued], ['Julian Chuan', 2, 2], 'cx-julian-chuan and two spellings of his address');
  assert.deepEqual(julian.initiators, ['cx-julian-chuan'], 'his address in another case is not another name');
  assert.deepEqual([person(s, 'uma@acme.io').running, person(s, 'uma@acme.io').queued], [1, 1]);
  assert.equal(person(s, 'sean.casey@acme.io').name, 'Sean Casey');
  const bot = s.people.find((p) => p.bot);
  assert.deepEqual([bot.name, bot.queued, bot.via], ['dependabot[bot]', 2, 'bot']);
  assert.equal(s.unresolved, 1);
  assert.equal(s.people.find((p) => p.via === 'unresolved').name, 'contractor-ravi');
  const users = (await admin('GET', '/api/scan-limits/users')).body.users;
  assert.deepEqual(users.map((u) => u.email), ['admin@acme.io', 'champ@acme.io', 'julian.chuan@acme.io', 's.casey@acme.io', 'sean.casey@acme.io', 'uma@acme.io']);
});

test('Report only shows what is past a limit and cancels nothing; giving the stranger an address makes them a person', async () => {
  const saved = await admin('PUT', '/api/scan-limits/policy', { policy: { all: { running: 1, queued: 1 }, users: [{ id: 'dependabot[bot]', limit: { unlimited: true } }] }, options: { graceSeconds: 0 } });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  const s = saved.body.snapshot;
  // Julian: 2 running (limit 1) and 2 queued (limit 1).
  assert.equal(person(s, 'julian.chuan@acme.io').past, 2);
  assert.equal(s.pastLimit, 2);
  assert.equal(person(s, 'julian.chuan@acme.io').scans.find((x) => x.id === 'live-j2').why, 'julian.chuan@acme.io (limit for all users) has 2 running, limit 1');
  assert.equal(person(s, 'julian.chuan@acme.io').scans.find((x) => x.id === 'live-j4').why, 'julian.chuan@acme.io (limit for all users) has 2 queued, limit 1');
  assert.equal((await mock('/__stats')).counts['scan-cancel'] ?? 0, 0);
  assert.deepEqual(saved.body.activity.filter((a) => a.action === 'would-cancel').map((a) => a.scanId).sort(), ['live-j2', 'live-j4']);

  assert.equal((await admin('POST', '/api/initiators/tag', { initiator: 'contractor-ravi', email: 'ravi@partner.io' })).status, 200);
  const again = (await admin('POST', '/api/scan-limits/check')).body.snapshot;
  assert.equal(again.unresolved, 0, 'no one left without an address');
  assert.equal(person(again, 'ravi@partner.io').queued, 1);
});

test('Enforce cancels the newest scans past a limit in Checkmarx One, each in the audit log; Report only stops it', async () => {
  const on = await admin('POST', '/api/scan-limits/enforce', { on: true });
  assert.equal(on.status, 200, JSON.stringify(on.body));
  assert.equal(on.body.enforce.on, true);
  assert.equal((await mock('/__stats')).counts['scan-cancel'], 2);
  const s = on.body.snapshot;
  assert.equal(s.pastLimit, 0);
  assert.deepEqual([person(s, 'julian.chuan@acme.io').running, person(s, 'julian.chuan@acme.io').queued], [1, 1]);
  assert.deepEqual(person(s, 'julian.chuan@acme.io').scans.map((x) => x.id), ['live-j1', 'live-j3'], 'the oldest stay');
  assert.deepEqual(on.body.activity.filter((a) => a.action === 'cancelled').map((a) => a.scanId).sort(), ['live-j2', 'live-j4']);
  const audit = (await admin('GET', '/api/audit?limit=50')).body;
  const entries = (audit.entries ?? audit.items ?? audit).filter?.((e) => /Scan limits/.test(e.reason ?? '')) ?? [];
  assert.ok(entries.some((e) => /cancelled the running scan live-j2/.test(e.reason)), JSON.stringify(entries.map((e) => e.reason)));
  assert.ok(entries.some((e) => /switched to Enforce by admin@acme\.io/.test(e.reason)));
  const off = await admin('POST', '/api/scan-limits/enforce', { on: false });
  assert.equal(off.body.enforce.on, false);
  const kept = JSON.parse(fs.readFileSync(path.join(dataDir, fs.readdirSync(dataDir).find((d) => fs.existsSync(path.join(dataDir, d, 'scan-limits.json'))) ?? '', 'scan-limits.json'), 'utf8'));
  assert.deepEqual(kept.policy.all, { running: 1, queued: 1 });
});
