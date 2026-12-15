// Labs → Value Map counts each issue once (from MZ-01.01.34), against Checkmarx One's own results: a project whose scans
// do not report the same results each time (every other scan lists half of them) no longer piles up "fixed" and
// "reoccurred". The totals add up, the returns are counted apart and the page names the project.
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
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'value-map-flap-'));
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
  children.push(spawn(process.execPath, ['loadtest/mock-cxone.mjs'], { env: { ...process.env, PORT: String(MOCK_PORT), LAT: '5', PROJECTS: '2', RISKS: '10', BRANCHES: '1', REPOS: '1', FLAP: 'p0' }, stdio: 'ignore' }));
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


test('scans that drop and bring back half their results: each issue once, the totals add up, the project named', async () => {
  let r = await api('GET', '/api/labs/value-map');
  assert.equal(r.status, 200, r.raw);
  for (let i = 0; i < 600 && !r.body.progress.done; i++) {
    await sleep(200);
    r = await api('GET', '/api/labs/value-map');
  }
  assert.ok(r.body.progress.done, `the whole history read: ${r.body.progress.walked} of ${r.body.progress.scans}`);
  const d = r.body.dashboard;
  assert.ok(d.reported > 0);
  assert.equal(d.reported, d.open + d.fixed + d.changedAway, `reported = open + fixed + changed away: ${JSON.stringify([d.reported, d.open, d.fixed, d.changedAway])}`);
  assert.ok(d.fixed <= d.reported && d.reoccurred <= d.reported, 'never more fixed or reoccurred than reported');
  assert.ok(d.returns >= 10 * d.reoccurred, `the flapping counted apart: ${d.returns} returns of ${d.reoccurred} issues`);
  const flapping = r.body.projects.find((p) => p.projectId === 'p0');
  assert.equal(d.returnsTop[0].name, flapping.name, 'the project named');
  assert.equal(r.body.projects.find((p) => p.projectId === 'p1').returns, 0, 'a project whose scans agree: no returns');
  // Every branch: the same rule.
  const all = (await api('GET', '/api/labs/value-map?branches=all')).body.dashboard;
  assert.ok(all.fixed <= all.reported && all.reoccurred <= all.reported);
  assert.equal(r.body.counting, 2);
  assert.equal(r.body.recountedAt, null, 'a first reading: nothing counted again');
});
