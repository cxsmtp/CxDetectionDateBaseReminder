// Labs → Value Map (from MZ-01.01.24), for real against the mock Checkmarx One (which also answers as GitHub for each
// project's repository): nothing is read until it is first opened; then the projects, every scan and each scan's
// results are read in the background, primary branches first; the dashboard, the tabs' data, contributing developers
// (people one each, the bot apart) and the licence usage by developers and lines of code; the licence is an Admin's.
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
const children = [];
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'value-map-'));
let log = '';
let cookie = '';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(method, url, body) {
  const r = await fetch(BASE + url, { method, headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const set = r.headers.get('set-cookie');
  if (set) cookie = set.split(';')[0];
  const raw = await r.text();
  let json = null;
  try {
    json = JSON.parse(raw);
  } catch {}
  return { status: r.status, body: json, raw };
}
const stats = async () => (await (await fetch(`${MOCK}/__stats`)).json()).counts;

test.before(async () => {
  children.push(spawn(process.execPath, ['loadtest/mock-cxone.mjs'], { env: { ...process.env, PORT: String(MOCK_PORT), LAT: '0', PROJECTS: '6', RISKS: '6', BRANCHES: '1', REPOS: '1' }, stdio: 'ignore' }));
  const server = spawn(process.execPath, ['src/server.js'], {
    env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', HTTPS: 'off', DATA_DIR: path.join(dir, 'data'), ACCEPT_TERMS: 'tests@acme.io', BACKUP_INTERVAL_HOURS: '0', BACKUP_ENCRYPTION: 'off', SMTP_HOST: '', CX_API_KEY: KEY, CX_BASE_URL: MOCK, CX_IAM_URL: MOCK, CX_TENANT: 'acme', ADMIN_EMAIL: 'admin@acme.io', ADMIN_PASSWORD: FIRST_PASSWORD, GITHUB_API_URL: `${MOCK}/api/v3`, GITHUB_TOKEN: 'ghp_valuemaptest0000000000000000000000', GITHUB_ORG: 'acme', VALUE_MAP_TICK_MS: '60000' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  server.stdout.on('data', (d) => (log += d));
  server.stderr.on('data', (d) => (log += d));
  children.push(server);
  for (let i = 0; i < 150 && !/Successfully authenticated/.test(log); i++) await sleep(100);
  await api('POST', '/api/session/password', { email: 'admin@acme.io', password: FIRST_PASSWORD });
  assert.equal((await api('POST', '/api/me/password', { current: FIRST_PASSWORD, next: NEXT_PASSWORD })).status, 200);
});

test.after(() => {
  for (const child of children) child.kill();
});

test('nothing is read before Value Map is first opened; then the whole history, primary branches first', async () => {
  await sleep(1500);
  assert.equal((await stats())['git-commits'] ?? 0, 0, 'no commits read before anyone opens it');
  assert.ok(!fs.existsSync(path.join(dir, 'data', 'value-map', 'index.json')));
  let r = await api('GET', '/api/labs/value-map');
  assert.equal(r.status, 200, r.raw);
  for (let i = 0; i < 100 && !(r.body.progress.done && r.body.usage.readAt && r.body.dashboard.people); i++) {
    await sleep(300);
    r = await api('GET', '/api/labs/value-map');
  }
  const v = r.body;
  assert.ok(v.progress.done, `every completed scan read: ${JSON.stringify(v.progress)}`);
  // The bar at the bottom of the page: every step read, at 100%.
  const detail = v.progress.detail;
  assert.deepEqual(detail.steps.map((x) => [x.id, x.done]), [['projects', true], ['scans', true], ['results', true], ['users', true], ['loc', true], ['contributors', true]]);
  assert.equal(detail.percent, 100);
  assert.equal(detail.done, true);
  assert.equal(detail.leftScans, 0);
  assert.ok(detail.lastTickAt, 'when it last read');
  assert.equal(v.dashboard.projects, 6);
  assert.ok(v.dashboard.scans > 6, 'every scan of every project, all branches');
  assert.ok(v.dashboard.reported > 0 && v.dashboard.fixed > 0, `the lifecycle: ${JSON.stringify(v.dashboard)}`);
  assert.ok(v.months.length > 1, 'month by month');
  assert.ok(v.integrations.length >= 1 && v.integrations[0].scans > 0);
  assert.ok(v.projects.every((p) => p.primary), 'each project has its primary branch');
  // Contributing developers: dev0..dev3 (one under "+ci" in capitals is the same person), the bot apart; Old ones
  // committed 200 days ago, so only in the 12 months' window.
  assert.equal(v.usage.licence.developers, 4, JSON.stringify({ ...v.usage, people: v.usage.people.map((p) => p.emails), botList: undefined }));
  assert.equal(v.usage.bots, 1);
  assert.ok(v.usage.licence.loc > 0 && v.usage.licence.byLoc >= 1, 'lines of code of each project\'s last primary-branch scan');
  assert.equal(v.usage.licence.state, null, 'no licence given yet');
  const year = (await api('GET', '/api/labs/value-map?window=365')).body;
  assert.equal(year.usage.days, 365);
  assert.equal(year.usage.licence.developers, 4 + 6, 'and the six who committed 200 days ago');
});

test('the licence is an Admin\'s figure, in the audit log; usage high, equal or low against it', async () => {
  const saved = await api('PUT', '/api/labs/value-map/licence', { licensed: 4, locPerDeveloper: 15_000_000 });
  assert.equal(saved.status, 200, saved.raw);
  const v = (await api('GET', '/api/labs/value-map')).body;
  assert.equal(v.usage.licence.licensed, 4);
  assert.ok(['high', 'equal', 'low'].includes(v.usage.licence.state));
  assert.equal(v.usage.licence.counted, Math.max(4, v.usage.licence.byLoc));
  const audit = (await api('GET', '/api/audit?limit=20')).body.entries.map((e) => e.reason).join('\n');
  assert.match(audit, /Value Map: the licence counted as 4 contributing developers/);
});

test('periods and branches narrow the lifecycle; read again on request', async () => {
  const all = (await api('GET', '/api/labs/value-map?branches=all')).body;
  const primary = (await api('GET', '/api/labs/value-map')).body;
  assert.equal(all.branches, 'all');
  assert.ok(all.dashboard.reported >= primary.dashboard.reported);
  const month = (await api('GET', '/api/labs/value-map?since=30')).body;
  assert.ok(month.dashboard.scans <= primary.dashboard.scans);
  assert.equal((await api('POST', '/api/labs/value-map/refresh')).status, 200);
});
