// Labs → Scan limits (src/scan-limits.js): who a scan is (its initiator resolved to an email address from the
// tenant's users, the initiator addresses and those found before), the limits as saved, which scans are past a
// limit, and one check in Report only and in Enforce.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { ScanLimits, cleanPolicy, cleanOptions, describePolicy, evaluate, isBot, limitFor, makeResolver, pastLimit } from '../src/scan-limits.js';

const NOW = Date.parse('2026-12-23T12:00:00Z');
const ago = (minutes) => new Date(NOW - minutes * 60_000).toISOString();
const scan = (id, initiator, status, minutes, extra = {}) => ({ id, initiator, status, createdAt: ago(minutes), projectName: 'acme/api', branch: 'main', ...extra });
const USERS = [
  { username: 'cx-julian-chuan', email: 'julian.chuan@acme.io', firstName: 'Julian', lastName: 'Chuan' },
  { username: 'uma', email: 'uma@acme.io', firstName: 'Uma', lastName: 'User' },
  { username: 'sean.casey', email: 'sean.casey@acme.io', firstName: 'Sean', lastName: 'Casey' },
];
const OPTS = { keepRunning: false, graceSeconds: 60, intervalSeconds: 60, notifyOwner: false };

test('a username and an address of the same person are one person, by their address from the tenant\'s users', () => {
  const resolve = makeResolver({ users: USERS });
  assert.deepEqual(resolve('cx-julian-chuan'), { key: 'julian.chuan@acme.io', email: 'julian.chuan@acme.io', name: 'Julian Chuan', via: 'directory', bot: false });
  assert.equal(resolve('Julian.Chuan@acme.io').key, 'julian.chuan@acme.io', 'an address in another case');
  assert.equal(resolve('julian.chuan').key, 'julian.chuan@acme.io', 'the local part of the address');
  assert.equal(resolve('uma').name, 'Uma User');
});

test('addresses given by hand, found before and the default domain resolve the rest; bots are bots, not unresolved', () => {
  const memory = new Map([['old-timer', 'Old.Timer@acme.io']]);
  const resolve = makeResolver({ users: USERS, rules: { overrides: { 'contractor-ravi': 'ravi@partner.io' } }, memory });
  assert.deepEqual([resolve('contractor-ravi').email, resolve('contractor-ravi').via], ['ravi@partner.io', 'override']);
  assert.deepEqual([resolve('old-timer').email, resolve('old-timer').via], ['old.timer@acme.io', 'remembered']);
  assert.equal(resolve('dependabot[bot]').via, 'bot');
  assert.equal(resolve('dependabot[bot]').bot, true);
  assert.equal(resolve('someone-new').via, 'unresolved');
  assert.equal(resolve('someone-new').key, 'someone-new');
  for (const name of ['renovate', 'github-actions', 'ci-bot', 'release_bot']) assert.ok(isBot(name), name);
  for (const name of ['abbot', 'bottomley']) assert.ok(!isBot(name), name);
});

test('the limits are saved clean: whole numbers, people by lowercased address, each person once', () => {
  const p = cleanPolicy({ all: { running: 2, queued: '3' }, users: [{ id: ' Uma@ACME.io ', limit: { blocked: true } }, { id: 'svc-release', limit: { unlimited: true } }], tenant: { total: 20 } });
  assert.deepEqual(p, { all: { running: 2, queued: 3 }, users: [{ id: 'uma@acme.io', limit: { blocked: true } }, { id: 'svc-release', limit: { unlimited: true } }], tenant: { total: 20 } });
  assert.equal(describePolicy(p), 'all users: running 2, queued 3; uma@acme.io: blocked; svc-release: unlimited; tenant: total 20');
  for (const bad of [{ all: { running: -1 } }, { all: { running: 1.5 } }, { users: [{ id: 'a@b.io', limit: { running: 1 } }, { id: 'A@b.io', limit: { queued: 1 } }] }]) {
    assert.throws(() => cleanPolicy(bad), (e) => e.status === 400, JSON.stringify(bad));
  }
  assert.equal(cleanPolicy({ tenant: { blocked: true } }).tenant, null, 'the whole tenant takes numbers only');
  assert.deepEqual(cleanPolicy({ users: [{ id: 'a@b.io', limit: null }] }).users, [], 'a person set to "as all users" is not kept');
  assert.throws(() => cleanOptions({ intervalSeconds: 5 }), (e) => e.status === 400);
  assert.deepEqual(cleanOptions({ keepRunning: true, graceSeconds: 0 }), { ...OPTS, keepRunning: true, graceSeconds: 0 });
});

test('past a limit: the newest go first, a queued scan in its first minute is left alone, keep running spares running ones', () => {
  const list = [scan('r1', 'u', 'Running', 30), scan('r2', 'u', 'Running', 20), scan('q1', 'u', 'Queued', 10), scan('q2', 'u', 'Queued', 0.5)];
  const ids = (out) => out.map((x) => x.scan.id);
  assert.deepEqual(ids(pastLimit(list, { running: 1 }, 'u', { now: NOW })), ['r2']);
  assert.deepEqual(ids(pastLimit(list, { queued: 0 }, 'u', { now: NOW })), ['q1'], 'q2 is younger than the grace period');
  assert.deepEqual(ids(pastLimit(list, { queued: 0 }, 'u', { now: NOW, graceMs: 0 })), ['q2', 'q1']);
  assert.deepEqual(ids(pastLimit(list, { total: 2 }, 'u', { now: NOW, graceMs: 0 })), ['q2', 'q1'], 'over a total, queued ones go before running ones');
  assert.deepEqual(ids(pastLimit(list, { total: 1 }, 'u', { now: NOW, graceMs: 0, keepRunning: true })), ['q2', 'q1']);
  assert.deepEqual(ids(pastLimit(list, { blocked: true }, 'u', { now: NOW })), ['q1', 'r2', 'r1']);
  assert.deepEqual(pastLimit(list, { unlimited: true }, 'u', { now: NOW }), []);
  assert.match(pastLimit(list, { running: 1 }, 'Uma (own limit)', { now: NOW })[0].why, /^Uma \(own limit\) has 2 running, limit 1$/);
});

test('every scan counts for one person, their own limit wins, and unlimited people are not counted towards the tenant', () => {
  const scans = [
    scan('j1', 'cx-julian-chuan', 'Running', 40), scan('j2', 'julian.chuan@acme.io', 'Running', 30), scan('j3', 'Julian.Chuan@acme.io', 'Queued', 5),
    scan('u1', 'uma', 'Running', 20),
    scan('b1', 'dependabot[bot]', 'Running', 15), scan('b2', 'dependabot[bot]', 'Running', 14),
    scan('v1', 'rescan-x', 'Running', 10),
  ];
  const policy = cleanPolicy({ all: { running: 1 }, users: [{ id: 'dependabot[bot]', limit: { unlimited: true } }], tenant: { running: 4 } });
  const attributed = (id) => (id === 'v1' ? { email: 'uma@acme.io' } : null);
  const out = evaluate(scans, { policy, options: OPTS, resolve: makeResolver({ users: USERS }), attributed, now: NOW });
  const julian = out.people.find((p) => p.key === 'julian.chuan@acme.io');
  assert.equal(julian.scans.length, 3, 'a username and two spellings of the address are one person');
  assert.deepEqual([...julian.initiators].sort(), ['Julian.Chuan@acme.io', 'cx-julian-chuan', 'julian.chuan@acme.io']);
  assert.equal(out.people.find((p) => p.key === 'uma@acme.io').scans.length, 2, 'a verification rescan counts for the developer it was made for');
  assert.deepEqual(limitFor(out.people.find((p) => p.bot), policy), { limit: { unlimited: true }, rule: 'own' });
  // Julian's newest running (j2) and Uma's rescan (v1) are past their limit of 1; the bot's two are not counted;
  // that leaves j1 and u1 running, within the tenant's 4.
  assert.deepEqual(out.todo.map((t) => t.scan.id).sort(), ['j2', 'v1']);
  const tight = evaluate(scans, { policy: cleanPolicy({ tenant: { running: 2 } }), options: OPTS, resolve: makeResolver({ users: USERS }), attributed, now: NOW });
  assert.deepEqual(tight.todo.map((t) => t.scan.id), ['v1', 'b2', 'b1', 'u1'], 'with no one unlimited, the tenant\'s newest running scans past 2');
});

function service({ scans, users = USERS, enforce = false, notify = false }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scan-limits-'));
  const live = [...scans];
  const calls = { cancelled: [], audit: [], mail: [] };
  const client = {
    async request(p, opts = {}) {
      if (p === '/api/scans' && !opts.method) return { scans: live.filter((s) => opts.query.statuses.includes(s.status)).slice(opts.query.offset, opts.query.offset + 100) };
      const m = p.match(/^\/api\/scans\/(.+)$/);
      if (m && opts.method === 'PATCH') {
        assert.deepEqual(opts.body, { status: 'Canceled' });
        calls.cancelled.push(decodeURIComponent(m[1]));
        live.splice(live.findIndex((s) => s.id === decodeURIComponent(m[1])), 1);
        return null;
      }
      throw new Error(`unexpected ${opts.method ?? 'GET'} ${p}`);
    },
  };
  const svc = new ScanLimits({ file: path.join(dir, 'scan-limits.json'), clientOf: () => client, usersOf: async () => users, rulesOf: () => ({}), audit: (e) => calls.audit.push(e), sendMail: async (msg, to) => calls.mail.push({ msg, to }), now: () => NOW });
  svc.setPolicy({ policy: { all: { running: 1, queued: 0 } }, options: { notifyOwner: notify } }, 'admin@acme.io');
  if (enforce) svc.setEnforce(true, 'admin@acme.io');
  return { svc, calls, live, dir };
}

test('Report only: the scans past a limit are shown and listed once; nothing is cancelled', async () => {
  const { svc, calls, dir } = service({ scans: [scan('j1', 'cx-julian-chuan', 'Running', 40), scan('j2', 'julian.chuan@acme.io', 'Running', 30), scan('x1', 'someone-new', 'Queued', 5)] });
  const s1 = await svc.check();
  await svc.check();
  assert.deepEqual(calls.cancelled, []);
  assert.equal(s1.pastLimit, 2);
  assert.equal(s1.unresolved, 1, 'someone-new has no address');
  assert.equal(s1.directorySize, 3);
  const julian = s1.people.find((p) => p.email === 'julian.chuan@acme.io');
  assert.deepEqual([julian.name, julian.running, julian.past, julian.initiators], ['Julian Chuan', 2, 1, ['cx-julian-chuan']]);
  assert.match(julian.scans.find((x) => x.id === 'j2').why, /has 2 running, limit 1/);
  assert.deepEqual(svc.data.activity.filter((a) => a.action === 'would-cancel').map((a) => a.scanId).sort(), ['j2', 'x1'], 'each listed once over two checks');
  const saved = JSON.parse(fs.readFileSync(path.join(dir, 'scan-limits.json'), 'utf8'));
  assert.equal(saved.enforce.on, false);
  assert.deepEqual(saved.policy.all, { running: 1, queued: 0 });
});

test('Enforce: the scans past a limit are cancelled, written to the audit log, the owner told when asked; the picture is read again', async () => {
  const { svc, calls, live } = service({ enforce: true, notify: true, scans: [scan('u1', 'uma', 'Running', 40), scan('u2', 'uma@acme.io', 'Running', 30), scan('s1', 'sean.casey', 'Running', 20)] });
  const snap = await svc.check();
  assert.deepEqual(calls.cancelled, ['u2']);
  assert.deepEqual(live.map((s) => s.id), ['u1', 's1']);
  assert.equal(snap.pastLimit, 0, 'after cancelling, everyone is within their limit');
  assert.equal(snap.people.find((p) => p.email === 'uma@acme.io').running, 1);
  const cancel = calls.audit.find((e) => e.details?.scanLimits?.event === 'cancelled');
  assert.equal(cancel.type, 'system');
  assert.match(cancel.reason, /cancelled the running scan u2 of acme\/api \(main\): uma@acme\.io \(limit for all users\) has 2 running, limit 1/);
  assert.deepEqual(calls.audit.map((e) => e.details.scanLimits.event), ['policy', 'enforce-on', 'cancelled']);
  assert.deepEqual(calls.mail.map((m) => m.to), [['uma@acme.io']]);
  assert.match(calls.mail[0].msg.subject, /Your Checkmarx One scan of acme\/api \(main\) was cancelled/);
});

test('people with a limit of their own are listed even with nothing running; a failed cancel is noted, not hidden', async () => {
  const { svc, calls } = service({ enforce: true, scans: [scan('j1', 'cx-julian-chuan', 'Running', 40), scan('j2', 'cx-julian-chuan', 'Running', 30)] });
  svc.setPolicy({ policy: { all: { running: 1 }, users: [{ id: 'sean.casey@acme.io', limit: { blocked: true } }] }, options: {} }, 'admin@acme.io');
  const client = { request: async (p, o = {}) => { if (o.method === 'PATCH') throw new Error('403 Forbidden'); return { scans: [scan('j1', 'cx-julian-chuan', 'Running', 40), scan('j2', 'cx-julian-chuan', 'Running', 30)] }; } };
  const failing = new ScanLimits({ file: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'scan-limits-')), 'x.json'), clientOf: () => client, usersOf: async () => USERS, rulesOf: () => ({}), now: () => NOW });
  failing.setPolicy({ policy: svc.data.policy, options: {} }, 'admin@acme.io');
  failing.setEnforce(true, 'admin@acme.io');
  const snap = await failing.check();
  const sean = snap.people.find((p) => p.key === 'sean.casey@acme.io');
  assert.deepEqual([sean.name, sean.running, sean.limitText, sean.rule], ['Sean Casey', 0, 'blocked', 'own']);
  assert.deepEqual(failing.data.activity[0], { at: new Date(NOW).toISOString(), action: 'cancel-failed', scanId: 'j2', person: 'julian.chuan@acme.io', reason: 'julian.chuan@acme.io (limit for all users) has 2 running, limit 1', status: 'Running', project: 'acme/api', branch: 'main', error: '403 Forbidden' });
  assert.deepEqual(calls.cancelled, []);
});

test('not connected: nothing is read or cancelled, and the page says why', async () => {
  const svc = new ScanLimits({ file: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'scan-limits-')), 'x.json'), clientOf: () => null, usersOf: async () => [], rulesOf: () => ({}), now: () => NOW });
  assert.equal(svc.active, false);
  assert.equal(svc.due(), false, 'no limits: nothing to check on the tick');
  await svc.check();
  assert.match(svc.state().lastError, /not connected to Checkmarx One/);
});
