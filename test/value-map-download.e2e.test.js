// Labs → Value Map → Download data (from MZ-01.01.31): the figures chosen as one workbook. Every figure can be worked
// out again from its raw sheet exactly as "How it is calculated" says: checked here for each one, both ways of counting
// branches, and a period.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { freePort } from './free-port.js';
import { readXlsx, records } from './xlsx-read.js';
import { FIRST_PASSWORD, NEXT_PASSWORD, mockApiKey } from './test-credentials.js';

const MOCK_PORT = await freePort();
const PORT = await freePort();
const BASE = `http://127.0.0.1:${PORT}`;
const MOCK = `http://127.0.0.1:${MOCK_PORT}`;
const KEY = mockApiKey({ iss: `${MOCK}/auth/realms/acme`, azp: 'integration' });
const children = [];
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'value-map-download-'));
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


async function workbook(q) {
  const r = await fetch(`${BASE}/api/labs/value-map/export?${q}`, { headers: { Cookie: cookie } });
  assert.equal(r.status, 200, await r.clone().text());
  assert.match(r.headers.get('content-type'), /spreadsheetml\.sheet/);
  assert.match(r.headers.get('content-disposition'), /attachment; filename="value-map-data-[\d-T]+\.xlsx"/);
  const { sheets } = readXlsx(Buffer.from(await r.arrayBuffer()));
  return sheets;
}
const sum = (rows, key) => rows.reduce((n, r) => n + (Number(r[key]) || 0), 0);
const figureOf = (figs, name, breakdown = null) => figs.find((f) => f.Figure === name && (breakdown === null || (f.Breakdown ?? '') === breakdown))?.Value ?? null;

test('every figure, worked out again from its raw sheet as its logic says', async () => {
  let r = await api('GET', '/api/labs/value-map');
  assert.equal(r.status, 200, r.raw);
  for (let i = 0; i < 300 && r.body.progress.walked < 40; i++) {
    await sleep(200);
    r = await api('GET', '/api/labs/value-map');
  }
  assert.ok(r.body.progress.walked >= 40, 'some history read');
  const ids = r.body.downloads.flatMap((g) => g.items.map((i) => i.id));
  assert.ok(ids.includes('onboarded') && ids.includes('reported') && ids.length >= 25, ids.join());
  // Nothing chosen, or nothing known: refused.
  for (const q of ['', 'items=', 'items=nonsense']) assert.equal((await api('GET', `/api/labs/value-map/export?${q}`)).status, 400, q);

  for (const [since, branches] of [['all', 'primary'], ['all', 'all'], ['30', 'primary'], ['365', 'all']]) {
    const sheets = await workbook(`items=${ids.join(',')}&since=${since}&branches=${branches}`);
    const names = [...sheets.keys()];
    assert.deepEqual(names.slice(0, 2), ['Figures', 'How it is calculated']);
    for (const raw of ['Raw · Scans', 'Raw · Projects', 'Raw · Branches', 'Raw · Findings by month', 'Raw · Open issues', 'Raw · People', 'Raw · Users', 'Raw · Bots', 'Raw · Developers', 'Raw · Commit authors', 'Raw · Lines of code', 'Raw · Snapshots']) assert.ok(names.includes(raw), `${raw} in ${names.join(', ')}`);
    const figs = records(sheets.get('Figures'));
    const logic = records(sheets.get('How it is calculated'));
    assert.equal(logic.length, ids.length, 'one explanation per figure chosen');
    for (const l of logic) for (const k of ['Definition', 'Formula', 'Source in Checkmarx One', 'Work it out again']) assert.ok(String(l[k] ?? '').length > 10, `${l.Figure}: ${k}`);
    const label = `since ${since}, ${branches}`;
    for (const f of figs.filter((x) => x.Period !== 'now' && !/days|that month|MissionZero|not known/.test(x.Period))) assert.equal(f.Branches, branches === 'all' ? 'all branches' : 'primary branches', `${label}: ${f.Figure}`);

    // Findings: from the counts by month, the level and the branch as the logic says, months in the period.
    const months = records(sheets.get('Raw · Findings by month')).filter((x) => x['In the period'] === 'yes' && (branches === 'all' ? x.Level === 'project' : x.Level === 'branch' && x['Primary branch'] === 'yes'));
    for (const [figure, col] of [['Reported', 'Reported'], ['Fixed in code', 'Fixed in code'], ['Changed away', 'Changed away'], ['Reoccurred', 'Reoccurred']]) assert.equal(figureOf(figs, figure, null), sum(months, col), `${label}: ${figure}`);
    const reported = sum(months, 'Reported');
    const fixed = sum(months, 'Fixed in code');
    if (reported) assert.equal(figureOf(figs, 'Fixed in code, share'), Math.round((fixed / reported) * 1000) / 10, `${label}: fixed share`);
    if (reported) assert.equal(figureOf(figs, 'Reoccurred, share'), Math.round((sum(months, 'Reoccurred') / reported) * 1000) / 10, `${label}: reoccurred share, of reported`);
    // Each issue once: reported = open now + fixed in code + changed away (all time, primary branches; no project removed).
    if (since === 'all' && branches === 'primary') assert.equal(reported, figureOf(figs, 'Open now', '') + fixed + sum(months, 'Changed away'), `${label}: the totals add up`);
    assert.ok(reported > 0, `${label}: something reported`);
    // Month by month: each month's figure is that month's sum.
    for (const m of [...new Set(months.map((x) => x.Month))]) assert.equal(figs.find((f) => f.Figure === 'Reported' && f.Breakdown === m)?.Value ?? 0, sum(months.filter((x) => x.Month === m), 'Reported'), `${label}: ${m}`);
    // Open now: one row per open issue, by severity.
    const open = records(sheets.get('Raw · Open issues'));
    assert.equal(figureOf(figs, 'Open now', ''), open.length, `${label}: open`);
    for (const s of ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'INFO']) assert.equal(figureOf(figs, 'Open now', s), open.filter((x) => x.Severity === s).length, `${label}: open ${s}`);
    // Days to fix: summed days ÷ issues timed.
    const projects = records(sheets.get('Raw · Projects'));
    const timed = sum(projects, 'Issues fixed, timed');
    assert.equal(figureOf(figs, 'Average days to fix'), timed ? Math.round((sum(projects, 'Days to fix, summed') / timed) * 10) / 10 : null, `${label}: days to fix`);
    // Scans, failed, by engine, integrations, branches: from the scans in the period.
    const scans = records(sheets.get('Raw · Scans')).filter((x) => x['In the period'] === 'yes');
    assert.equal(figureOf(figs, 'Scans', ''), scans.length, `${label}: scans`);
    assert.equal(figureOf(figs, 'Failed scans', ''), scans.filter((x) => x.Status === 'Failed').length, `${label}: failed`);
    for (const e of ['sast', 'sca']) if (figureOf(figs, 'Scans by engine', e) !== null) assert.equal(figureOf(figs, 'Scans by engine', e), scans.filter((x) => String(x.Engines).split('; ').includes(e)).length, `${label}: ${e}`);
    assert.equal(figureOf(figs, 'Integrations'), new Set(scans.map((x) => x.Integration)).size, `${label}: integrations`);
    for (const o of new Set(scans.map((x) => x.Integration))) assert.equal(figureOf(figs, 'Scans by integration', o), scans.filter((x) => x.Integration === o).length, `${label}: ${o}`);
    assert.equal(figureOf(figs, 'Branches scanned'), records(sheets.get('Raw · Branches')).filter((x) => x['Scanned in the period'] === 'yes').length, `${label}: branches`);
    // Projects: not removed, and active, dormant, with a repository.
    const live = projects.filter((x) => x.Removed === 'no');
    assert.equal(figureOf(figs, 'Projects'), live.length);
    assert.equal(figureOf(figs, 'Active projects'), live.filter((x) => x['Active (scanned in 30 days)'] === 'yes').length);
    assert.equal(figureOf(figs, 'Dormant projects'), live.filter((x) => x['Dormant (not in 90 days)'] === 'yes').length);
    // People: each once; onboarded = the Checkmarx One users; who started scans; bots.
    const people = records(sheets.get('Raw · People'));
    assert.equal(figureOf(figs, 'People'), people.length);
    assert.equal(figureOf(figs, 'People onboarded'), records(sheets.get('Raw · Users')).length);
    assert.equal(figureOf(figs, 'People who started scans'), people.filter((x) => x['Scans started'] > 0).length);
    assert.equal(figureOf(figs, 'People new this month'), people.filter((x) => x['First seen this month'] === 'yes').length);
    const bots = records(sheets.get('Raw · Bots'));
    assert.equal(figureOf(figs, 'Bots and service accounts'), bots.length);
    assert.equal(figureOf(figs, 'Scans started by bots'), sum(bots, 'Scans started'));
    assert.ok(people.length > 0, 'people found');
  }

  // Only what was chosen: two figures, their own raw sheet each.
  const two = await workbook('items=onboarded,scans');
  assert.deepEqual([...two.keys()], ['Figures', 'How it is calculated', 'Raw · Users', 'Raw · Scans']);
  assert.deepEqual(records(two.get('Figures')).map((f) => f.Figure), ['People onboarded', 'Scans']);
  // In the reading log.
  const log = (await api('GET', '/api/labs/value-map/log')).raw.trim().split('\n').map((l) => JSON.parse(l));
  assert.ok(log.some((l) => l.event === 'data downloaded' && l.by === 'admin@acme.io' && l.figures.join() === 'onboarded,scans'));
});

test('signed out, nothing is downloaded', async () => {
  cookie = '';
  assert.equal((await api('GET', '/api/labs/value-map/export?items=scans')).status, 401);
});
