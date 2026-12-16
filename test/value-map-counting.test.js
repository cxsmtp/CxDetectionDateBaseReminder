// Value Map counts each issue once (from MZ-01.01.34): reported the first time it is seen, fixed in code while it is
// gone, reoccurred once if it ever comes back after a fix. So reported = open + fixed in code, on the primary branch
// and in the project. Scans that drop and bring back the same issues no longer pile up "fixed" and "reoccurred":
// those returns are counted apart. A history counted the old way is read again.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { COUNTING, ValueMapStore, valueMapView } from '../src/value-map.js';

const sast = (sim, query = 'XSS', file = `f${sim}.js`, severity = 'HIGH') => ({ type: 'sast', similarityId: String(sim), severity, data: { queryName: query, nodes: [{ fileName: file }] } });
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const at = (month, day = 1) => `2026-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}T00:00:00Z`;

/** A store with one project and its scans on the branches given; each scan's results are read in order. */
function history(scans, { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vm-count-')), projects = [{ id: 'p1', name: 'Payments', mainBranch: 'main' }] } = {}) {
  const store = new ValueMapStore({ dir });
  store.start(new Date('2026-01-01T00:00:00Z'));
  store.setProjects(projects);
  const results = new Map();
  for (const [projectId, list] of Object.entries(Object.groupBy(scans, (s) => s.project ?? 'p1'))) {
    store.addScans(projectId, list.map((s) => ({ id: s.id, branch: s.branch ?? 'main', createdAt: s.at, status: 'Completed', engines: ['sast'], sourceOrigin: 'Push Webhook' })));
    for (const s of list) results.set(s.id, s.rows);
  }
  for (let next = store.nextScan(); next; next = store.nextScan()) store.walk(next.projectId, next.branch, next.scan, results.get(next.scan.id));
  return { store, dir };
}
const viewOf = (store, branches = 'primary', since = null) => valueMapView(store, { branches, since, now: new Date('2026-12-15T00:00:00Z') });

test('scans that drop and bring back the same issues: nothing is fixed, each issue reoccurs once, the returns are counted apart', () => {
  // As in a tenant's evisa-ngp: every other scan of the primary branch reports half the issues, 20 times over.
  const scans = range(1, 39).map((i) => ({ id: `s${i}`, at: at(1 + Math.floor(i / 4), 1 + (i % 4)), rows: (i % 2 ? range(1, 100) : range(1, 50)).map((k) => sast(k)) }));
  const { store } = history(scans);
  const d = viewOf(store).dashboard;
  assert.equal(d.reported, 100);
  assert.equal(d.open, 100, 'the last scan reports all 100');
  assert.equal(d.fixed, 0, 'none is gone now: none is fixed');
  assert.equal(d.reoccurred, 50, 'each of the 50 came back: once each');
  assert.equal(d.reoccurredShare, 50, 'a share of the issues reported');
  assert.equal(d.returns, 50 * 19, 'every time one came back, counted apart');
  assert.deepEqual(d.returnsTop.map((p) => [p.name, p.returns]), [['Payments', 950]]);
  assert.equal(d.reported, d.open + d.fixed + d.changedAway, 'reported = open + fixed in code (+ changed away)');
});

test('a fix that comes back leaves "fixed"; fixed again, it counts once, in the month of the last fix, with its days', () => {
  const { store } = history([
    { id: 'a', at: at(1), rows: [sast(1), sast(2)] },
    { id: 'b', at: at(2), rows: [sast(2)] }, // 1 fixed in February
    { id: 'c', at: at(3), rows: [sast(1), sast(2)] }, // 1 back in March
    { id: 'd', at: at(5), rows: [sast(2)] }, // 1 fixed again in May (120 days after it was first found)
  ]);
  const v = viewOf(store);
  assert.deepEqual([v.dashboard.reported, v.dashboard.fixed, v.dashboard.reoccurred, v.dashboard.returns, v.dashboard.open], [2, 1, 1, 1, 1]);
  assert.equal(v.dashboard.avgFixDays, 120, 'from first found to the fix that stands');
  const month = (m) => v.months.find((x) => x.month === m) ?? {};
  assert.equal(month('2026-02').fixed, 0, 'the February fix did not stand');
  assert.equal(month('2026-05').fixed, 1);
  assert.equal(month('2026-03').reoccurred, 1);
  assert.equal(v.months.reduce((n, m) => n + m.fixed, 0), v.dashboard.fixed, 'the months add up to the total');
  // In a period from April: fixed in May, reported before it (the period counts whole months).
  const since = viewOf(store, 'primary', '2026-04-01T00:00:00Z').dashboard;
  assert.deepEqual([since.reported, since.fixed, since.reoccurred], [0, 1, 0]);
});

test('every branch: an issue is fixed in the project only when no branch reports it any more, and counted once', () => {
  const { store } = history([
    { id: 'm1', at: at(1), rows: [sast(1), sast(2)] },
    { id: 'm2', at: at(2), rows: [sast(2)] }, // 1 fixed on main
    { id: 'f1', branch: 'feature/a', at: at(1, 10), rows: [sast(1), sast(2), sast(3)] },
    { id: 'f2', branch: 'feature/a', at: at(1, 20), rows: [sast(1)] }, // 2 and 3 fixed on the feature branch; 1 still there
  ]);
  const all = viewOf(store, 'all').dashboard;
  assert.equal(all.reported, 3, 'each issue once, whatever branch reports it');
  assert.equal(all.fixed, 1, 'only 3 is gone everywhere: 1 is still on the feature branch, 2 on main');
  const primary = viewOf(store).dashboard;
  assert.deepEqual([primary.reported, primary.fixed, primary.open], [2, 1, 1]);
});

test('an issue that moves (changed away): its old identity changed away, its new one reported, and the counts add up', () => {
  const { store } = history([
    { id: 'a', at: at(1), rows: [sast(1, 'SQLi', 'db.js')] },
    { id: 'b', at: at(2), rows: [sast(9, 'SQLi', 'db.js')] }, // the same rule in the same file under a new identity
    { id: 'c', at: at(3), rows: [] }, // and then really fixed
  ]);
  const d = viewOf(store).dashboard;
  assert.deepEqual([d.reported, d.changedAway, d.fixed, d.open, d.reoccurred], [2, 1, 1, 0, 0]);
  assert.equal(d.avgFixDays, 59, 'the new identity keeps the age of the old one: found in January, fixed in March');
});

test('a history counted the old way is read again: scans kept, counts dropped, the date kept for the page', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vm-recount-'));
  fs.mkdirSync(path.join(dir, 'projects'), { recursive: true });
  // An index and a project file as MZ-01.01.33 wrote them: no "counting", every disappearance a fix.
  const branch = { scans: 2, completed: 2, first: at(1), last: at(2), walked: 2, walkedTo: at(2), open: 1, openBy: { h: 1 }, totals: { reported: 2, fixed: 7, changedAway: 0, reoccurred: 6, fixDays: 31, fixCount: 1 }, months: { '2026-02': { reported: 0, fixed: 7, changedAway: 0, reoccurred: 6 } } };
  fs.writeFileSync(path.join(dir, 'index.json'), JSON.stringify({ startedAt: at(1), projectsReadAt: at(1), projects: { p1: { name: 'Payments', mainBranch: 'main', branches: { main: branch }, scansReadAt: at(2), scanCount: 2, months: { '2026-02': { fixed: 7 } }, totals: { reported: 2, fixed: 7 } } }, setAside: { count: 3, last: [] }, snapshots: [{ at: at(3), walked: 2, scans: 2, projects: 1, primary: { fixed: 7 } }] }));
  const store = new ValueMapStore({ dir });
  assert.ok(store.recountedAt, 'counting again, and when');
  const b = store.index.projects.p1.branches.main;
  assert.deepEqual([b.walked, b.walkedTo, b.totals.fixed, Object.keys(b.months).length], [0, null, 0, 0]);
  assert.equal(store.index.setAside.count, 0, 'scans set aside are tried again');
  assert.equal(store.snapshots.length, 1, 'snapshots are kept…');
  assert.equal(store.snapshots[0].counting, undefined, '…marked as counted the old way');
  store.flush();
  const again = new ValueMapStore({ dir });
  assert.equal(again.recountedAt, store.recountedAt, 'counted again once, not at every start');
  assert.equal(again.index.counting, COUNTING);
  assert.match(again.readLog(), /"event":"counting again"/);
});

test('a project file counted the old way keeps its scans and drops its counts when opened', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vm-recount-file-'));
  const { store } = history([{ id: 'a', at: at(1), rows: [sast(1)] }], { dir });
  store.flush();
  const file = path.join(dir, 'projects', fs.readdirSync(path.join(dir, 'projects'))[0]);
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(raw.counting, COUNTING);
  fs.writeFileSync(file, JSON.stringify({ scans: raw.scans, branches: { main: { prev: { x: {} }, everFixed: ['y'], walkedIds: ['a'] } }, seen: ['x'], fixed: ['y'] }));
  const index = JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8'));
  delete index.counting;
  fs.writeFileSync(path.join(dir, 'index.json'), JSON.stringify(index));
  const again = new ValueMapStore({ dir });
  const p = again.project('p1');
  assert.equal(p.scans.length, 1, 'its scans are kept');
  assert.deepEqual(p.branches, {}, 'its old counts are dropped');
  const next = again.nextScan();
  assert.equal(next?.scan.id, 'a', 'and its scans are read again');
});

test('whatever the scans report, the counts add up: reported = open + fixed + changed away, and the months add up', () => {
  // A small random generator, seeded: the same scans every run.
  let seed = 7;
  const rand = () => ((seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648) / 2_147_483_648);
  for (let round = 0; round < 20; round++) {
    const scans = [];
    for (const [branch, count] of [['main', 60], ['feature/a', 25], ['feature/b', 15]]) {
      for (let i = 0; i < count; i++) {
        // 30 issues, each in a scan or not; a few move to a new identity (the same rule in the same file).
        const rows = range(1, 30).filter(() => rand() < 0.6).map((k) => (rand() < 0.1 ? sast(k + 100, `Q${k}`, `f${k}.js`) : sast(k, `Q${k}`, `f${k}.js`)));
        scans.push({ id: `${branch}-${i}`, branch, at: at(1 + Math.floor((i / count) * 11), 1 + (i % 27)), rows });
      }
    }
    const { store } = history(scans);
    const p = viewOf(store).dashboard;
    assert.equal(p.reported, p.open + p.fixed + p.changedAway, `round ${round}, primary: ${JSON.stringify([p.reported, p.open, p.fixed, p.changedAway])}`);
    const all = viewOf(store, 'all');
    const states = Object.values(store.project('p1').issues).map((x) => x[0]);
    const n = (c) => states.filter((x) => x === c).length;
    assert.equal(all.dashboard.reported, n('o') + n('f') + n('a'), `round ${round}, every branch`);
    assert.deepEqual([all.dashboard.fixed, all.dashboard.changedAway], [n('f'), n('a')], `round ${round}`);
    for (const v of [viewOf(store), all]) for (const k of ['reported', 'fixed', 'changedAway', 'reoccurred']) assert.equal(v.months.reduce((t, m) => t + m[k], 0), v.dashboard[k], `round ${round}: the months of ${k}`);
    assert.ok(p.fixed >= 0 && p.reoccurred <= p.reported);
  }
});
