// The tenant's AI actions in its own Checkmarx One (src/ai-activity.js): read from its record of credit consumption
// by action and by project, each month kept so "since the first reading" grows past Checkmarx One's 12 months.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { AiActivity, previousMonth, readTenantAi } from '../src/ai-activity.js';

/** A stand-in Checkmarx One answering /api/credits/consumption as the real one does. */
function fakeClient({ refuse = false } = {}) {
  const calls = [];
  return {
    calls,
    async request(url, { query }) {
      calls.push(`${query.viewBy}:${query.period}`);
      if (refuse) throw Object.assign(new Error('Forbidden'), { status: 403 });
      const scale = { last_30_days: 1, last_90_days: 3, last_year: 12, last_month: 1 }[query.period];
      const items = query.viewBy === 'action'
        ? [['Triage', 10, 10], ['Auto Triage', 4, 4], ['Remediation', 2, 6], ['Fusion', 1, 50]].map(([actionType, n, c]) => ({ actionType, transactionCount: n * scale, creditsUsed: c * scale }))
        : [{ projectId: 'p1', name: 'Payments', creditsUsed: 12 * scale, actionsPerformed: { actions: [{ actionType: 'triage', transactionCount: 9 * scale }, { actionType: 'remediation', transactionCount: 1 * scale }], total: 10 * scale } }];
      return { items, totalItems: items.length, totalPages: 1, currentPage: 1 };
    },
  };
}

test('every AI action in the tenant is read by action and by project; Fusion scans are left out', async () => {
  const client = fakeClient();
  const { windows, error } = await readTenantAi(client);
  assert.equal(error, '');
  assert.deepEqual(Object.keys(windows), ['last_30_days', 'last_90_days', 'last_year', 'last_month']);
  const w = windows.last_90_days;
  assert.deepEqual(w.actions, { triage: { count: 30, credits: 30 }, auto_triage: { count: 12, credits: 12 }, remediation: { count: 6, credits: 18 } });
  assert.equal(w.credits, 60, 'AI Triage, Auto Triage and Remediation; not Fusion');
  assert.deepEqual(w.projects.p1, { name: 'Payments', credits: 36, triage: 27, remediation: 3 });
});

test('months are kept, so "since the first reading" goes past Checkmarx One\'s 12 months', async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ai-activity-')), 'ai-activity.json');
  const store = new AiActivity({ file });
  assert.ok(store.due());
  assert.equal(store.forPeriod('90'), null, 'nothing before the first read');
  // A read 14 months ago kept its "last month"; another today.
  const old = new Date('2025-10-15T00:00:00Z');
  store.record(await readTenantAi(fakeClient()), old);
  const now = new Date('2026-12-10T00:00:00Z');
  store.record(await readTenantAi(fakeClient()), now);
  assert.ok(!store.due(now.getTime() + 60_000), 'read within the hour');
  assert.ok(store.forMonth(previousMonth(old)), 'September 2025 kept');
  const all = store.forPeriod('all', now);
  assert.equal(all.monthsBefore, 1);
  assert.equal(all.firstMonth, '2025-09');
  assert.equal(all.actions.triage.count, 120 + 10, 'the last 12 months, plus the month kept from before them');
  assert.equal(store.forPeriod('30', now).actions.triage.count, 10);
  // Kept across restarts.
  assert.equal(new AiActivity({ file }).forPeriod('365', now).actions.triage.count, 120);
});

test('a tenant that refuses the record: said, and tried again after ten minutes', async () => {
  const store = new AiActivity({});
  const client = fakeClient({ refuse: true });
  const result = await readTenantAi(client);
  assert.equal(client.calls.length, 1, 'stops at the first refusal');
  assert.match(result.error, /last_30_days/);
  const now = new Date('2026-12-10T10:00:00Z');
  store.record(result, now);
  assert.equal(store.forPeriod('30', now), null);
  assert.match(store.status().error, /last_30_days/);
  assert.ok(!store.due(now.getTime() + 5 * 60_000));
  assert.ok(store.due(now.getTime() + 11 * 60_000));
});
