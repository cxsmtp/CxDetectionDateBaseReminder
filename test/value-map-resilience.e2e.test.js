// Labs → Value Map (from MZ-01.01.27), against the mock Checkmarx One with one scan whose results it always fails on
// (500): that scan never holds up the rest. The other readers carry on; it is tried in the next rounds and, after
// three tries, set aside, counted as read and named, so its branch moves on and the history is read to the end.
// Every scan read or failed, and the one set aside, are in the reading log, which can be downloaded.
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
const BROKEN = 'hist-p0-1';
const children = [];
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'value-map-broken-'));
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
  children.push(spawn(process.execPath, ['loadtest/mock-cxone.mjs'], { env: { ...process.env, PORT: String(MOCK_PORT), LAT: '0', PROJECTS: '3', RISKS: '4', BRANCHES: '1', REPOS: '1', BROKEN_RESULTS: BROKEN }, stdio: 'ignore' }));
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

test('a scan Checkmarx One always fails on holds up nothing: tried three times, set aside and named; the rest is read', async () => {
  let r = await api('GET', '/api/labs/value-map');
  assert.equal(r.status, 200, r.raw);
  for (let i = 0; i < 150 && !r.body.progress.done; i++) {
    await sleep(300);
    r = await api('GET', '/api/labs/value-map');
  }
  const v = r.body;
  assert.ok(v.progress.done, `every completed scan read or set aside: ${JSON.stringify(v.progress)}`);
  // Tried three times (in three rounds), then set aside: counted as read, so the history reads to its end.
  assert.equal((await stats())[`results-broken:${BROKEN}`], 3, 'tried exactly three times');
  const aside = v.progress.detail.setAside;
  assert.equal(aside.count, 1);
  assert.equal(aside.last[0].scanId, BROKEN);
  assert.match(aside.last[0].reason, /failed 3 times: .*500/);
  assert.equal(v.progress.walked, v.progress.scans);
  // A failing scan is not a failed round: no error under the title, and rounds went on back to back.
  assert.equal(v.error, '', 'one scan failing is not Checkmarx One failing');
  // Where the time goes, for the bar.
  const reading = v.progress.detail.reading;
  assert.ok(reading.readers >= 1 && reading.scans > 0 && reading.secondsPerScan !== null && reading.resultsPerScan !== null, JSON.stringify(reading));
  assert.equal(reading.failed, 3);
  assert.match(reading.lastError.text, /500/);
});

test('the reading log is downloaded: every scan read, each failure with Checkmarx One\'s answer, the scan set aside, each round', async () => {
  const r = await api('GET', '/api/labs/value-map/log');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-disposition'), /^attachment; filename="value-map-log-[\dT-]+\.log"$/);
  const lines = r.raw.trim().split('\n').map((l) => JSON.parse(l));
  const of = (event) => lines.filter((l) => l.event === event);
  assert.equal(of('scan failed').filter((l) => l.scanId === BROKEN).length, 3);
  assert.ok(of('scan failed').every((l) => l.status === 500 && /500/.test(l.error) && l.at && l.project && l.branch !== undefined));
  assert.deepEqual(of('scan set aside').map((l) => l.scanId), [BROKEN]);
  const read = of('scan read');
  assert.equal(read.length + 1, (await api('GET', '/api/labs/value-map')).body.progress.scans, 'every other scan read once, and logged');
  assert.ok(read.every((l) => l.scanId && l.project && typeof l.results === 'number' && typeof l.ms === 'number'));
  assert.ok(of('round').length >= 3 && of('scan lists read').length >= 1 && of('projects listed').length >= 1);
  assert.ok(!r.raw.includes('ghp_') && !r.raw.includes(KEY), 'never a token or key');
  // Only for those who may load findings.
  cookie = '';
  assert.equal((await api('GET', '/api/labs/value-map/log')).status, 401);
});
