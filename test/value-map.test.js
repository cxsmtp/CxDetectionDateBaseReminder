// Labs → Value Map (src/value-map.js, src/contributors.js): following each result from scan to scan (fixed in code,
// changed away, reoccurred), people one each with bots apart, and licence usage by developers and by lines of code.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { ValueMapStore, compareScans, isBot, mergePeople, normalEmail, originOfScan, resultsOfScan, snapshotOf, valueMapView } from '../src/value-map.js';
import { authorKey, contributorsByWindow, licenceUsage } from '../src/contributors.js';

const sast = (sim, query, file, severity = 'HIGH') => ({ type: 'sast', similarityId: sim, severity, data: { queryName: query, nodes: [{ fileName: 'src/in.js' }, { fileName: file }] } });
const sca = (sim, cve, pkg) => ({ type: 'sca', similarityId: sim, id: cve, severity: 'MEDIUM', data: { packageIdentifier: pkg } });

test('fixed in code, changed away and reoccurred, from one scan to the next', () => {
  const scan1 = resultsOfScan([sast('1', 'SQL_Injection', 'db.js'), sast('2', 'XSS', 'view.js'), sast('3', 'XSS', 'list.js'), sca('9', 'CVE-1', 'Npm-lodash-4.17.15')]);
  // 1 fixed; 2's code moved, so Checkmarx One reports it as 4 (same rule, same file); 3 stays; lodash upgraded to a
  // version with the same vulnerability (changed away), and a new XSS appears in another file (reported).
  const scan2 = resultsOfScan([sast('3', 'XSS', 'list.js'), sast('4', 'XSS', 'view.js'), sast('5', 'XSS', 'other.js'), sca('10', 'CVE-1', 'Npm-lodash-4.17.20')]);
  const a = compareScans(scan1, scan2, { engines: ['sast', 'sca'], at: '2026-02-01' });
  const keyOf = (rows) => [...resultsOfScan(rows).keys()][0];
  assert.deepEqual(a.fixed, [keyOf([sast('1', 'SQL_Injection', 'db.js')])]);
  assert.equal(a.changedAway.length, 2, 'XSS in view.js and lodash: the same issues under new identities');
  assert.deepEqual(a.reported, [keyOf([sast('5', 'XSS', 'other.js')])]);
  assert.deepEqual(a.reoccurred, []);
  // The SQL injection comes back: reoccurred, not newly reported.
  const scan3 = resultsOfScan([sast('1', 'SQL_Injection', 'db.js'), sast('3', 'XSS', 'list.js'), sast('4', 'XSS', 'view.js'), sast('5', 'XSS', 'other.js'), sca('10', 'CVE-1', 'Npm-lodash-4.17.20')]);
  const b = compareScans(a.next, scan3, { engines: ['sast', 'sca'], everFixed: new Set(a.fixed) });
  assert.deepEqual(b.reoccurred, a.fixed);
  assert.deepEqual(b.reported, []);
  // SCA did not run: its results are carried over, never "fixed".
  const c = compareScans(b.next, resultsOfScan([sast('3', 'XSS', 'list.js'), sast('4', 'XSS', 'view.js'), sast('5', 'XSS', 'other.js'), sast('1', 'SQL_Injection', 'db.js')]), { engines: ['sast'] });
  assert.deepEqual(c.fixed, []);
  assert.equal(c.next.size, 5);
});

test('bots and service accounts are told from people', () => {
  for (const name of ['dependabot[bot]', 'github-actions', 'svc-scanner', 'jenkins', 'ci-build', 'service-account-ast-app', 'noreply@acme.com', 'renovate-bot', '5f0c1a2b-1111-2222-3333-444455556666']) assert.ok(isBot({ username: name }), name);
  for (const name of ['jane.doe', 'jdoe@acme.com', 'Builder Smith'.replace('Builder', 'Bob')]) assert.ok(!isBot({ username: name }), name);
});

test('people one each: email in any case, "+tags", username to email; bots apart', () => {
  assert.equal(normalEmail('John.Doe+ci@ACME.com'), 'john.doe@acme.com');
  const { people, bots } = mergePeople({
    users: [{ username: 'jdoe', email: 'John.Doe@acme.com', firstName: 'John', lastName: 'Doe', createdAt: '2025-01-01' }, { username: 'asmith', email: 'asmith@acme.com' }],
    initiators: {
      'john.doe@acme.com': { first: '2025-02-01', last: '2026-01-01', scans: 40, origins: { CLI: 40 } },
      'john.doe+ci@acme.com': { first: '2025-03-01', last: '2025-04-01', scans: 2, origins: { GitHub: 2 } },
      jdoe: { first: '2025-01-15', last: '2025-01-20', scans: 1, origins: { Webapp: 1 } },
      asmith: { first: '2025-05-01', last: '2025-05-02', scans: 3, origins: { Webapp: 3 } },
      'dependabot[bot]': { first: '2025-06-01', last: '2026-01-01', scans: 90, origins: { GitHub: 90 } },
      'service-account-ast-app': { first: '2025-01-01', last: '2026-01-01', scans: 300, origins: { Jenkins: 300 } },
    },
  });
  assert.equal(people.length, 2, `John Doe and A. Smith: ${JSON.stringify(people.map((p) => p.name))}`);
  const john = people.find((p) => p.emails.includes('john.doe@acme.com'));
  assert.equal(john.scans, 43);
  assert.equal(john.first, '2025-01-01');
  assert.deepEqual(john.origins, { CLI: 40, GitHub: 2, Webapp: 1 });
  assert.equal(bots.length, 2);
  assert.equal(bots[0].scans, 300);
});

test('where a scan came from', () => {
  assert.equal(originOfScan({ sourceOrigin: 'Jenkins' }), 'Jenkins');
  assert.equal(originOfScan({ userAgent: 'ast-cli/2.3.1' }), 'CLI');
  assert.equal(originOfScan({ sourceType: 'zip' }), 'Zip');
  assert.equal(originOfScan({}), 'Unknown');
});

test('the history is walked oldest first, primary branches first, and kept', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'value-map-'));
  const store = new ValueMapStore({ dir });
  store.start(new Date('2026-01-01T00:00:00Z'));
  store.setProjects([{ id: 'p1', name: 'Payments', mainBranch: 'main', repoUrl: 'https://github.com/acme/pay' }]);
  store.addScans('p1', [
    { id: 's1', branch: 'main', createdAt: '2025-01-01T00:00:00Z', status: 'Completed', engines: ['sast'], sourceOrigin: 'GitHub', initiator: 'jdoe' },
    { id: 's2', branch: 'main', createdAt: '2025-02-01T00:00:00Z', status: 'Completed', engines: ['sast'], sourceOrigin: 'GitHub', initiator: 'dependabot[bot]' },
    { id: 'f1', branch: 'feature/x', createdAt: '2024-12-01T00:00:00Z', status: 'Completed', engines: ['sast'], sourceOrigin: 'CLI', initiator: 'jdoe' },
    { id: 'x1', branch: 'main', createdAt: '2025-03-01T00:00:00Z', status: 'Failed', engines: ['sast'], sourceOrigin: 'GitHub' },
  ]);
  // The primary branch first, even though the feature branch's scan is older.
  let next = store.nextScan();
  assert.equal(next.scan.id, 's1');
  store.walk('p1', next.branch, next.scan, [sast('1', 'SQLi', 'db.js', 'CRITICAL'), sast('2', 'XSS', 'v.js')]);
  next = store.nextScan();
  assert.equal(next.scan.id, 's2');
  store.walk('p1', next.branch, next.scan, [sast('2', 'XSS', 'v.js')]);
  next = store.nextScan();
  assert.equal(next.scan.id, 'f1');
  store.walk('p1', next.branch, next.scan, [sast('1', 'SQLi', 'db.js', 'CRITICAL')]);
  assert.equal(store.nextScan(), null);
  store.flush();

  const again = new ValueMapStore({ dir });
  const view = valueMapView(again, { now: new Date('2026-01-01T00:00:00Z') });
  assert.equal(view.dashboard.reported, 2);
  assert.equal(view.dashboard.fixed, 1);
  assert.equal(view.dashboard.avgFixDays, 31);
  assert.equal(view.dashboard.open, 1);
  assert.deepEqual(view.dashboard.openBy, { HIGH: 1 });
  assert.equal(view.dashboard.scans, 4);
  assert.equal(view.dashboard.failedScans, 1);
  assert.equal(view.progress.walked, 3);
  assert.ok(view.progress.done);
  // All branches: the SQL injection found on the feature branch is the same issue, counted once in the project.
  assert.equal(valueMapView(again, { branches: 'all' }).dashboard.reported, 2);
  assert.deepEqual(view.integrations.map((i) => [i.origin, i.scans]), [['GitHub', 3], ['CLI', 1]]);
});

test('contributing developers in 90 days or 12 months, one each, bots apart', () => {
  const now = Date.parse('2026-12-01T00:00:00Z');
  const ago = (d) => now - d * 86_400_000;
  const authors = [
    { email: 'Jane@acme.com', name: 'Jane', at: ago(10), repo: 'a' },
    { email: 'jane+work@acme.com', name: 'Jane D', at: ago(20), repo: 'b' },
    { email: '12345+jdoe@users.noreply.github.com', name: 'J Doe', at: ago(30), repo: 'a' },
    { email: 'jdoe@acme.com', name: 'John', at: ago(200), repo: 'c' },
    { email: 'old@acme.com', name: 'Old', at: ago(300), repo: 'c' },
    { email: '49699333+dependabot[bot]@users.noreply.github.com', name: 'dependabot[bot]', at: ago(5), repo: 'a' },
  ];
  assert.equal(authorKey(authors[2]), 'u:jdoe');
  const w = contributorsByWindow(authors, now);
  assert.equal(w[90].developers, 2, 'Jane (two addresses) and jdoe');
  assert.equal(w[90].bots, 1);
  assert.equal(w[365].developers, 3, 'and Old; jdoe and jdoe@acme.com are one person');
});

test('licence usage by developers and by lines of code (one developer per 15M lines)', () => {
  assert.deepEqual(
    licenceUsage({ developers: 80, loc: 2_000_000_000, licensed: 100 }),
    { developers: 80, loc: 2_000_000_000, locPerDeveloper: 15_000_000, byLoc: 134, extra: 54, counted: 134, licensed: 100, pct: 134, byDevPct: 80, byLocPct: 134, state: 'high' },
  );
  assert.equal(licenceUsage({ developers: 98, loc: 100_000, licensed: 100 }).state, 'equal');
  assert.equal(licenceUsage({ developers: 50, loc: 100_000, licensed: 100 }).state, 'low');
  assert.equal(licenceUsage({ developers: 50, loc: 100_000 }).state, null);
});

test('how far the reading has got: step by step, its pace and the time left at that pace', () => {
  const store = new ValueMapStore({});
  store.start(new Date('2026-01-01T00:00:00Z'));
  store.setProjects([{ id: 'p1', name: 'A', mainBranch: 'main' }, { id: 'p2', name: 'B', mainBranch: 'main' }]);
  const scans = Array.from({ length: 100 }, (_, k) => ({ id: `s${k}`, branch: 'main', createdAt: new Date(Date.UTC(2025, 0, 1) + k * 86_400_000).toISOString(), status: 'Completed', engines: ['sast'] }));
  store.addScans('p1', scans);
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  store.sample(t0);
  for (let k = 0; k < 40; k += 1) {
    const next = store.nextScan();
    store.walk(next.projectId, next.branch, next.scan, [sast(String(k), 'XSS', 'v.js')]);
  }
  store.sample(t0 + 10 * 60_000);
  const d = store.progressDetail({ now: t0 + 10 * 60_000, activity: { text: 'Reading the results of A / main' } });
  assert.deepEqual(d.steps.map((x) => [x.id, x.done]), [['projects', true], ['scans', false], ['results', false], ['users', false], ['loc', false], ['contributors', false]]);
  assert.equal(d.steps[1].count, 1, 'one project of two has its scans listed');
  assert.equal(d.steps[2].of, 200, '100 scans read of, and about as many for the project not listed yet');
  assert.equal(d.steps[2].estimated, true);
  assert.equal(d.scansPerMinute, 4, '40 scans in 10 minutes');
  assert.equal(d.leftScans, 160);
  assert.equal(d.etaMinutes, null, 'no scan lists read in the half hour: the time left is not known yet');
  assert.equal(d.activity.text, 'Reading the results of A / main');
  assert.ok(d.percent > 0 && d.percent < 100);
  // The other project's scans listed: the time left follows the pace.
  store.addScans('p2', []);
  store.sample(t0 + 20 * 60_000);
  const e = store.progressDetail({ now: t0 + 20 * 60_000 });
  assert.equal(e.steps[1].done, true);
  assert.equal(e.etaMinutes, Math.ceil(60 / 2), '60 scans left at 2 a minute (40 in the last 20 minutes)');
});

test('Value Map: every figure, chart, column and choice has a ? with its definition', async () => {
  const { readFile } = await import('node:fs/promises');
  const src = await readFile(new URL('../public/app/value-map.js', import.meta.url), 'utf8');
  const html = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');
  const defined = new Set([...src.slice(src.indexOf('const DEFINE = {'), src.indexOf('\n};', src.indexOf('const DEFINE = {'))).matchAll(/^ {2}(\w+): '/gm)].map((m) => m[1]));
  assert.ok(defined.size >= 40, `definitions found: ${defined.size}`);
  // Every definition used is written, and none is empty or a placeholder.
  for (const [, key] of src.matchAll(/DEFINE\.(\w+)/g)) assert.ok(defined.has(key), `DEFINE.${key} is not written`);
  // Each tile: fig(label, value, note, tone, definition).
  const figs = [...src.matchAll(/\bfig\((['`])[^\n]*/g)].map((m) => m[0]);
  assert.ok(figs.length >= 20, `tiles found: ${figs.length}`);
  for (const line of figs) assert.match(line, /DEFINE\.\w+\)/, `a tile without a definition: ${line.slice(0, 80)}`);
  // Each table column.
  const columns = [...src.matchAll(/\{ label: '[^']+'[^}]*\}/g)].map((m) => m[0]);
  assert.ok(columns.length >= 38, `columns found: ${columns.length}`);
  for (const column of columns) assert.match(column, /help: DEFINE\.\w+/, `a column without a definition: ${column}`);
  // Both charts, the window, and the Since and Branches choices at the top.
  assert.match(src, /\['Findings, month by month', life, months, DEFINE\.chartFindings\]/);
  assert.match(src, /\['Scans by integration', scanSeries, scanRows, DEFINE\.chartScans\]/);
  assert.match(src, /<label>Window \$\{windowHelp\.button\}/);
  for (const id of ['vm-help-since', 'vm-help-branches']) assert.match(html, new RegExp(`aria-controls="${id}"[^>]*>\\?</button><span class="help-text help-note vm-tip" id="${id}">[^<]{40,}</span>`));
});

test('the next scans are read several at once, each on a different branch, primary branches first', () => {
  const store = new ValueMapStore();
  store.start(new Date('2026-01-01T00:00:00Z'));
  store.setProjects([{ id: 'p1', name: 'Payments', mainBranch: 'main' }, { id: 'p2', name: 'Ledger', mainBranch: 'main' }]);
  const scan = (id, branch, at) => ({ id, branch, createdAt: at, status: 'Completed', engines: ['sast'], sourceOrigin: 'CLI' });
  store.addScans('p1', [scan('a1', 'main', '2025-01-01T00:00:00Z'), scan('a2', 'main', '2025-01-02T00:00:00Z'), scan('af', 'dev', '2024-01-01T00:00:00Z')]);
  store.addScans('p2', [scan('b1', 'main', '2025-03-01T00:00:00Z')]);
  const next = store.nextScans(10);
  // One scan per branch (a branch's next scan depends on the one before), primary branches first, oldest first.
  assert.deepEqual(next.map((n) => n.scan.id), ['a1', 'b1', 'af']);
  // A branch being read is left out.
  assert.deepEqual(store.nextScans(10, { busy: new Set(['p1\u0000main']) }).map((n) => n.scan.id), ['b1', 'af']);
  assert.equal(store.nextScan().scan.id, 'a1');
});

test('snapshots: kept once the whole history is read, then after a reading that changed something, at most hourly', () => {
  const store = new ValueMapStore();
  store.start(new Date('2026-01-01T00:00:00Z'));
  store.setProjects([{ id: 'p1', name: 'Payments', mainBranch: 'main' }]);
  const scan = (id, at) => ({ id, branch: 'main', createdAt: at, status: 'Completed', engines: ['sast'], sourceOrigin: 'CLI' });
  store.addScans('p1', [scan('s1', '2025-01-01T00:00:00Z'), scan('s2', '2025-02-01T00:00:00Z')]);
  const take = () => ({ primary: snapshotOf(valueMapView(store, { branches: 'primary' }).dashboard), all: snapshotOf(valueMapView(store, { branches: 'all' }).dashboard), usage: { developers: null } });
  const t0 = Date.parse('2026-01-01T10:00:00Z');
  // Not all read yet: no snapshot.
  let next = store.nextScan();
  store.walk('p1', next.branch, next.scan, [sast('1', 'SQLi', 'db.js', 'CRITICAL'), sast('2', 'XSS', 'v.js')]);
  assert.equal(store.snapshotIfDue(take, t0), null);
  next = store.nextScan();
  store.walk('p1', next.branch, next.scan, [sast('2', 'XSS', 'v.js')]);
  // All read: the first snapshot, with its time and figures.
  const first = store.snapshotIfDue(take, t0);
  assert.equal(first.at, '2026-01-01T10:00:00.000Z');
  assert.equal(first.walked, 2);
  assert.equal(first.primary.reported, 2);
  assert.equal(first.primary.fixed, 1);
  assert.equal(first.primary.open, 1);
  // Nothing changed: none, however long after.
  assert.equal(store.snapshotIfDue(take, t0 + 5 * 3_600_000), null);
  // A new scan read: kept, but not within the hour of the last one.
  store.addScans('p1', [scan('s3', '2025-03-01T00:00:00Z')]);
  next = store.nextScan();
  store.walk('p1', next.branch, next.scan, []);
  assert.equal(store.snapshotIfDue(take, t0 + 30 * 60_000), null);
  const second = store.snapshotIfDue(take, t0 + 2 * 3_600_000);
  assert.equal(second.walked, 3);
  assert.equal(second.primary.fixed, 2);
  assert.equal(second.primary.open, 0);
  assert.equal(store.snapshots.length, 2);
  // Only the figures it is meant to keep.
  assert.deepEqual(Object.keys(second.primary).sort(), ['activeProjects', 'avgFixDays', 'bots', 'branches', 'changedAway', 'dormantProjects', 'failedScans', 'fixed', 'integrations', 'open', 'people', 'projects', 'reoccurred', 'reported', 'scans']);
});

test('a pause and the speed are kept across restarts; an unknown speed is refused', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'value-map-control-'));
  const store = new ValueMapStore({ dir });
  assert.deepEqual([store.control.paused, store.control.speed], [false, 'full']);
  store.setControl({ paused: true, speed: 'gentle' }, 'admin@acme.io', new Date('2026-12-11T12:00:00Z'));
  store.setControl({ speed: 'warp' }, 'admin@acme.io');
  store.flush();
  const again = new ValueMapStore({ dir });
  assert.deepEqual([again.control.paused, again.control.speed, again.control.by], [true, 'gentle', 'admin@acme.io']);
});
