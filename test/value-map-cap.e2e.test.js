// Labs → Value Map (from MZ-01.01.31): an Admin caps the requests Value Map sends to Checkmarx One in any 5 minutes.
// At the cap, the reading waits for room: no request more reaches Checkmarx One. The bar shows the count and the
// wait; the change is in the audit log and the reading log.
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
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'value-map-cap-'));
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
  return { status: r.status, body: json, raw, headers: r.headers };
}
const stats = async () => (await (await fetch(`${MOCK}/__stats`)).json()).counts;

test.before(async () => {
  children.push(spawn(process.execPath, ['loadtest/mock-cxone.mjs'], { env: { ...process.env, PORT: String(MOCK_PORT), LAT: '300', PROJECTS: '5', RISKS: '4', BRANCHES: '1', REPOS: '1' }, stdio: 'ignore' }));
  const server = spawn(process.execPath, ['src/server.js'], {
    env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', HTTPS: 'off', DATA_DIR: path.join(dir, 'data'), ACCEPT_TERMS: 'tests@acme.io', BACKUP_INTERVAL_HOURS: '0', BACKUP_ENCRYPTION: 'off', SMTP_HOST: '', CX_API_KEY: KEY, CX_BASE_URL: MOCK, CX_IAM_URL: MOCK, CX_TENANT: 'acme', ADMIN_EMAIL: 'admin@acme.io', ADMIN_PASSWORD: FIRST_PASSWORD, GITHUB_API_URL: `${MOCK}/api/v3`, GITHUB_TOKEN: 'ghp_valuemaptest0000000000000000000000', GITHUB_ORG: 'acme', VALUE_MAP_TICK_MS: '5000' },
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

test('at the cap, nothing more is sent to Checkmarx One until there is room; no cap, it reads on', async () => {
  // Bad caps change nothing.
  for (const cap of [50, 100_001, 'many', 1.5, -1]) assert.equal((await api('PUT', '/api/labs/value-map/reading', { cap })).status, 400, String(cap));
  const set = await api('PUT', '/api/labs/value-map/reading', { cap: 100 });
  assert.equal(set.status, 200, set.raw);
  assert.equal(set.body.cap, 100);
  // Opening Value Map starts the reading: 100 requests, then it waits.
  let r = await api('GET', '/api/labs/value-map');
  assert.equal(r.status, 200, r.raw);
  assert.equal(r.body.progress.detail.control.cap, 100);
  for (let i = 0; i < 300 && !r.body.progress.detail.reading?.requests?.waiting; i++) {
    await sleep(100);
    r = await api('GET', '/api/labs/value-map');
  }
  const q = r.body.progress.detail.reading.requests;
  assert.ok(q.waiting > 0, 'requests are held back');
  assert.deepEqual([q.count, q.cap, q.windowMinutes], [100, 100, 5]);
  assert.ok(q.waitingSince);
  // Requests already sent when the cap was reached finish; then nothing more moves.
  await sleep(1500);
  r = await api('GET', '/api/labs/value-map');
  const walked = r.body.progress.walked;
  assert.ok(walked > 0 && walked < r.body.progress.scans, 'some history read, some left');
  const calls = (await stats()).results ?? 0;
  await sleep(3000);
  r = await api('GET', '/api/labs/value-map');
  assert.equal((await stats()).results ?? 0, calls, 'no results asked for while at the cap');
  assert.equal(r.body.progress.walked, walked);
  assert.equal(r.body.progress.detail.reading.requests.count, 100, 'never over the cap');
  // No cap: the waiting requests go within a second, and the reading goes on.
  const none = await api('PUT', '/api/labs/value-map/reading', { cap: 0 });
  assert.equal(none.body.cap, 0);
  for (let i = 0; i < 50 && r.body.progress.walked <= walked; i++) {
    await sleep(200);
    r = await api('GET', '/api/labs/value-map');
  }
  assert.ok(r.body.progress.walked > walked, 'reading goes on with no cap');
  assert.ok(r.body.progress.detail.reading.requests.count > 100, 'still counted');
  // In the audit log and the reading log.
  const audit = (await api('GET', '/api/audit?limit=20')).body.entries.map((e) => e.reason).join('\n');
  assert.match(audit, /Value Map: reads the history with at most 100 requests to Checkmarx One per 5 minutes \(was 5,000\)/);
  assert.match(audit, /Value Map: reads the history with no cap on requests to Checkmarx One \(was 100\)/);
  let log = [];
  for (let i = 0; i < 100 && !log.some((l) => l.event === 'round'); i++) {
    if (i) await sleep(200);
    log = (await api('GET', '/api/labs/value-map/log')).raw.trim().split('\n').map((l) => JSON.parse(l));
  }
  assert.ok(log.some((l) => l.event === 'request cap' && l.cap === 100 && l.by === 'admin@acme.io'));
  assert.ok(log.some((l) => l.event === 'round' && Number.isInteger(l.requestsLast5Minutes) && Number.isInteger(l.cap)), 'each round logs the count and the cap');
});

test('only those who may manage the Checkmarx One integration set the cap; signed out, nobody', async () => {
  cookie = '';
  assert.equal((await api('PUT', '/api/labs/value-map/reading', { cap: 100 })).status, 401);
});
