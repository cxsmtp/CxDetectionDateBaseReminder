// A tenant not connected to Checkmarx One yet (from MZ-01.01.29) is how it was set up, not an error of the server.
// The page asking for the AI credits pool hears "not connected" (503, code not-connected), and none of it counts
// towards "Errors on the server": a tab left open on Settings raised support case SUP-0008 by itself, every 15 seconds.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { freePort } from './free-port.js';
import { FIRST_PASSWORD, NEXT_PASSWORD } from './test-credentials.js';

const PORT = await freePort();
const BASE = `http://127.0.0.1:${PORT}`;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'not-connected-'));
const children = [];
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

test.before(async () => {
  const env = { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', HTTPS: 'off', DATA_DIR: path.join(dir, 'data'), ACCEPT_TERMS: 'tests@acme.io', BACKUP_INTERVAL_HOURS: '0', BACKUP_ENCRYPTION: 'off', SMTP_HOST: '', ADMIN_EMAIL: 'admin@acme.io', ADMIN_PASSWORD: FIRST_PASSWORD };
  for (const k of ['CX_API_KEY', 'CX_BASE_URL', 'CX_IAM_URL', 'CX_TENANT']) delete env[k];
  const server = spawn(process.execPath, ['src/server.js'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  server.stdout.on('data', (d) => (log += d));
  server.stderr.on('data', (d) => (log += d));
  children.push(server);
  // The first administrator is made just after the server starts listening: sign in once it is.
  for (let i = 0; i < 150 && !/\[access\] First administrator/.test(log); i++) await sleep(100);
  const signin = await api('POST', '/api/session/password', { email: 'admin@acme.io', password: FIRST_PASSWORD });
  assert.equal(signin.status, 201, `sign-in: ${signin.raw}`);
  assert.equal((await api('POST', '/api/me/password', { current: FIRST_PASSWORD, next: NEXT_PASSWORD })).status, 200);
});

test.after(() => {
  for (const child of children) child.kill();
});

test('not connected to Checkmarx One: said to the page, never counted as an error of the server', async () => {
  for (let i = 0; i < 40; i++) {
    const r = await api('GET', '/api/credits');
    assert.equal(r.status, 503);
    assert.equal(r.body.code, 'not-connected');
    assert.match(r.body.error, /not connected on this server yet/);
  }
  const t = await api('GET', '/api/diagnostics/download');
  assert.equal(t.status, 200, t.raw.slice(0, 200));
  const d = JSON.parse(t.raw);
  assert.equal(d.errors.total, 0, `no error counted: ${JSON.stringify(d.errors.byEvent)}`);
  assert.ok(!(d.selfCheck?.events ?? []).some((e) => e.key === 'errors'), 'no "Errors on the server" problem');
  assert.ok(!/GET \/api\/credits ->/.test(log), 'not written to the server log as an error either');
});
