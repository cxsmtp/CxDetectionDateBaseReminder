import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { FindingJournal } from '../src/finding-journal.js';
import { computeImpact } from '../src/impact.js';

const DAY = 86_400_000;
const t0 = new Date('2026-09-01T00:00:00Z');
const at = (days) => new Date(t0.getTime() + days * DAY);
const risk = (riskId, severity, extra = {}) => ({ riskId, severity, state: 'TO_VERIFY', firstDetectedAt: '2026-08-01T00:00:00Z', ...extra });

test('the journal records first seen, verdicts and gone, and marks gone only on a complete read', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'journal-')), 'finding-journal.json');
  const journal = new FindingJournal({ file, writeDelayMs: 0 });
  const p = { projectId: 'p1', projectName: 'Payments' };
  journal.observe(p, [risk('a', 'HIGH'), risk('b', 'LOW'), risk('c', 'CRITICAL')], { complete: true, now: at(0) });
  // A partial read (a date window) never marks anything gone.
  journal.observe(p, [risk('a', 'HIGH')], { complete: false, now: at(1) });
  assert.ok(journal.entries().every((e) => !e.g));
  // b is judged not exploitable; c no longer reported.
  journal.observe(p, [risk('a', 'HIGH', { state: 'CONFIRMED' }), risk('b', 'LOW', { state: 'PROPOSED_NOT_EXPLOITABLE' })], { complete: true, now: at(2) });
  const byId = Object.fromEntries(journal.entries().map((e) => [e.r, e]));
  assert.equal(byId.a.c, at(2).toISOString());
  assert.equal(byId.b.x, at(2).toISOString());
  assert.equal(byId.c.g, at(2).toISOString());
  assert.equal(byId.a.d, '2026-08-01');
  // Reported again: not fixed after all.
  journal.observe(p, [risk('a', 'HIGH'), risk('b', 'LOW', { state: 'NOT_EXPLOITABLE' }), risk('c', 'CRITICAL')], { complete: true, now: at(3) });
  assert.equal(journal.entries().find((e) => e.r === 'c').g, undefined);
  journal.flush();
  assert.equal(new FindingJournal({ file }).size, 3, 'kept across restarts');
});

test('impact: hours saved, noise removed, AI against manual time to fix, debt and its pace, each result once', () => {
  const journal = [
    // Fixed with AI Remediation: two rows of one Checkmarx One result, gone on day 10.
    { p: 'p1', n: 'Payments', r: 'a1', u: 'a:R1', s: 'CRITICAL', d: '2026-08-01', o: at(0).toISOString(), g: at(10).toISOString() },
    { p: 'p1', n: 'Payments', r: 'a2', u: 'a:R1', s: 'CRITICAL', d: '2026-08-01', o: at(0).toISOString(), g: at(10).toISOString() },
    // Fixed by hand on day 20.
    { p: 'p1', n: 'Payments', r: 'm', u: 'r:m', s: 'CRITICAL', d: '2026-08-01', o: at(0).toISOString(), g: at(20).toISOString() },
    // AI Triage showed it not exploitable on day 5.
    { p: 'p2', n: 'Portal', r: 'n', u: 'r:n', s: 'HIGH', d: '2026-08-15', o: at(0).toISOString(), x: at(5).toISOString() },
    // Still open.
    { p: 'p2', n: 'Portal', r: 'o', u: 'r:o', s: 'LOW', d: '2026-08-15', o: at(0).toISOString() },
  ];
  const ledger = [
    { at: at(1).toISOString(), projectId: 'p1', kind: 'triage', credits: 1, riskIds: ['a1', 'a2'], alternateIds: ['R1'] },
    { at: at(1).toISOString(), projectId: 'p2', kind: 'triage', credits: 1, riskIds: ['n'] },
    { at: at(3).toISOString(), projectId: 'p1', kind: 'remediation', credits: 3, riskIds: ['a1'] },
  ];
  const impact = computeImpact({ journal, ledger, settings: { triageMinutes: 30, fixMinutes: 120, hourlyRate: 100, creditPrice: 2 }, from: at(0).toISOString(), now: at(28) });
  assert.equal(impact.aiFixed, 1, 'two rows, one result, one fix');
  assert.equal(impact.manualFixed, 1);
  assert.equal(impact.noiseRemoved, 1);
  assert.equal(impact.aiTriaged, 2);
  assert.deepEqual(impact.credits, { triage: 2, remediation: 3, total: 5, mz: 5 });
  // 2 results × 30 min + 1 fix × 120 min = 3 h.
  assert.deepEqual(impact.hours, { triage: 1, fix: 2, total: 3 });
  assert.deepEqual(impact.money, { value: 300, cost: 10, net: 290, currency: 'USD' });
  assert.equal(impact.creditsPerClosed, 2.5);
  const critical = impact.timeToFix.find((r) => r.severity === 'CRITICAL');
  assert.deepEqual([critical.ai, critical.manual], [41, 51], 'days from first detection (1 Aug) to gone');
  // Debt: critical 10 + critical 10 + high 5 + low 1 = 26 at the start; only the low one is left.
  assert.equal(impact.debt.start, 26);
  assert.equal(impact.debt.now, 1);
  assert.equal(impact.debt.change, -96);
  assert.ok(impact.series.length >= 4 && impact.series.at(-1).score === 1);
  assert.match(impact.debt.zeroBy ?? '', /^2026-/);
  const portal = impact.byProject.find((p) => p.projectId === 'p2');
  assert.deepEqual([portal.notExploitable, portal.open, portal.credits], [1, 1, 1]);
  // Without a rate or price, no money figures.
  const plain = computeImpact({ journal, ledger, from: at(0).toISOString(), now: at(28) });
  assert.deepEqual([plain.money.value, plain.money.cost, plain.money.net], [null, null, null]);
  assert.equal(plain.hours.total, round(2 * 20 / 60 + 2), 'defaults: 20 min per triage, 120 per fix');
});

const round = (n) => Math.round(n * 10) / 10;

test('AI run anywhere counts: the whole tenant from Checkmarx One, with MissionZero\'s share', () => {
  const journal = [
    // Cleared through MissionZero.
    { p: 'p1', n: 'Payments', r: 'a', u: 'g:A', s: 'HIGH', o: at(0).toISOString(), x: at(5).toISOString() },
    // Cleared by AI Triage run in Checkmarx One itself (its record looked up: t).
    { p: 'p1', n: 'Payments', r: 'b', u: 'g:B', s: 'HIGH', o: at(0).toISOString(), x: at(6).toISOString(), t: at(6).toISOString(), tc: at(7).toISOString() },
    // Judged not exploitable by a person: no AI record.
    { p: 'p1', n: 'Payments', r: 'c', u: 'g:C', s: 'LOW', o: at(0).toISOString(), x: at(6).toISOString(), tc: at(7).toISOString() },
    // Fixed with AI Remediation run elsewhere (m), and one fixed by hand.
    { p: 'p2', n: 'Mobile', r: 'd', u: 'g:D', s: 'CRITICAL', o: at(0).toISOString(), g: at(8).toISOString(), m: at(8).toISOString(), mc: at(9).toISOString() },
    { p: 'p2', n: 'Mobile', r: 'e', u: 'g:E', s: 'MEDIUM', o: at(0).toISOString(), g: at(8).toISOString(), mc: at(9).toISOString() },
  ];
  const ledger = [{ kind: 'triage', projectId: 'p1', riskIds: ['a'], credits: 1, at: at(1).toISOString() }];
  const settings = { triageMinutes: 20, fixMinutes: 120 };
  const window = { from: at(0).toISOString(), to: at(20).toISOString(), now: at(20), settings, journal, ledger };

  // Before the tenant's record is read: MissionZero's triage, but outcomes found in Checkmarx One's AI records count.
  const alone = computeImpact(window);
  assert.equal(alone.noiseRemoved, 2);
  assert.deepEqual(alone.share.noise, { mz: 1, elsewhere: 1 });
  assert.equal(alone.aiFixed, 1);
  assert.equal(alone.manualFixed, 1);
  assert.deepEqual(alone.share.fixed, { mz: 0, elsewhere: 1 });
  assert.equal(alone.tenant, null);

  // With the tenant's record: every AI action in its Checkmarx One, whoever ran it.
  const tenant = {
    readAt: at(19).toISOString(), window: 'last_30_days', credits: 40,
    actions: { triage: { count: 24, credits: 24 }, auto_triage: { count: 6, credits: 6 }, remediation: { count: 3, credits: 10 } },
    projects: { p1: { name: 'Payments', credits: 25, triage: 20, remediation: 0 }, p3: { name: 'Platform', credits: 9, triage: 9, remediation: 0 } },
  };
  const all = computeImpact({ ...window, tenant });
  assert.equal(all.hours.triage, 10, '30 triaged in the tenant × 20 min');
  assert.equal(all.hours.fix, 2, 'one proven AI fix × 120 min');
  assert.deepEqual(all.share.hours, { mz: 0.3, elsewhere: 11.7 });
  assert.deepEqual(all.share.triage, { mz: 1, elsewhere: 29 });
  assert.deepEqual(all.credits, { triage: 1, remediation: 0, total: 40, mz: 1 });
  assert.deepEqual(all.share.credits, { mz: 1, elsewhere: 39 });
  assert.equal(all.tenant.autoTriage, 6);
  // Per project: Checkmarx One's own triage counts and credits; a project with AI actions only there is listed too.
  const p1 = all.byProject.find((p) => p.projectId === 'p1');
  assert.equal(p1.aiTriaged, 20);
  assert.equal(p1.credits, 25);
  assert.ok(all.byProject.some((p) => p.projectId === 'p3' && p.projectName === 'Platform'));
});
