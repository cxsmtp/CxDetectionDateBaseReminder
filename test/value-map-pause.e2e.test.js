// Labs → Value Map (from MZ-01.01.29): an Admin pauses the reading of the history (nothing more is read from Checkmarx
// One, not even on Read again, until resumed) and chooses its speed (full, or gentle: two at once, a round a minute).
// Both are in the audit log and the reading log.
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
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'value-map-pause-'));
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

test('paused, nothing more is read from Checkmarx One, not even on Read again; resumed, it reads on, gently', async () => {
  let r = await api('GET', '/api/labs/value-map');
  assert.equal(r.status, 200, r.raw);
  assert.deepEqual([r.body.progress.detail.control.paused, r.body.progress.detail.control.speed, r.body.progress.detail.control.canChange], [false, 'full', true]);
  for (let i = 0; i < 200 && r.body.progress.walked < 10; i++) {
    await sleep(200);
    r = await api('GET', '/api/labs/value-map');
  }
  assert.ok(r.body.progress.walked >= 10, 'reading has started');
  // Bad requests change nothing.
  assert.equal((await api('PUT', '/api/labs/value-map/reading', {})).status, 400);
  assert.equal((await api('PUT', '/api/labs/value-map/reading', { speed: 'fast' })).status, 400);
  const paused = await api('PUT', '/api/labs/value-map/reading', { paused: true });
  assert.equal(paused.status, 200, paused.raw);
  assert.equal(paused.body.paused, true);
  await sleep(1500); // the reads in flight finish
  const walked = (await api('GET', '/api/labs/value-map')).body.progress.walked;
  const calls = (await stats()).results ?? 0;
  assert.equal((await api('POST', '/api/labs/value-map/refresh')).status, 200);
  await sleep(4000);
  const still = (await api('GET', '/api/labs/value-map')).body;
  assert.equal(still.progress.walked, walked, 'no scan read while paused');
  assert.equal((await stats()).results ?? 0, calls, 'no call to Checkmarx One while paused, Read again included');
  assert.equal(still.progress.detail.control.paused, true);
  assert.equal(still.progress.detail.control.by, 'admin@acme.io');
  assert.ok(still.progress.walked < still.progress.scans, 'history left to read');
  // Resumed, gently: two at once; it reads on.
  const resumed = await api('PUT', '/api/labs/value-map/reading', { paused: false, speed: 'gentle' });
  assert.deepEqual([resumed.body.paused, resumed.body.speed], [false, 'gentle']);
  let after = still;
  for (let i = 0; i < 50 && after.progress.walked <= walked; i++) {
    await sleep(200);
    after = (await api('GET', '/api/labs/value-map')).body;
  }
  assert.ok(after.progress.walked > walked, 'reading goes on once resumed');
  assert.equal(after.progress.detail.reading.readers, 2);
  assert.equal(after.progress.detail.control.speed, 'gentle');
  // In the audit log and the reading log.
  const audit = (await api('GET', '/api/audit?limit=20')).body.entries.map((e) => e.reason).join('\n');
  assert.match(audit, /Value Map: paused reading the history from Checkmarx One/);
  assert.match(audit, /Value Map: resumed reading the history from Checkmarx One \(speed gentle\)/);
  const log = (await api('GET', '/api/labs/value-map/log')).raw.trim().split('\n').map((l) => JSON.parse(l));
  assert.ok(log.some((l) => l.event === 'reading paused' && l.by === 'admin@acme.io'));
  assert.ok(log.some((l) => l.event === 'reading resumed' && l.speed === 'gentle'));
  // Back to full speed, for whoever comes next.
  assert.equal((await api('PUT', '/api/labs/value-map/reading', { speed: 'full' })).body.speed, 'full');
});

test('only those who may manage the Checkmarx One integration pause it; signed out, nobody', async () => {
  cookie = '';
  assert.equal((await api('PUT', '/api/labs/value-map/reading', { paused: true })).status, 401);
});
