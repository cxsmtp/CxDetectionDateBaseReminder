// AI run anywhere counts (from MZ-01.01.24): closed findings are looked up once in Checkmarx One's own AI Triage and
// AI Remediation records (src/routes/impact.js sweepAiRecords), so a finding cleared or fixed with AI outside
// MissionZero counts on the Impact page. A stand-in Checkmarx One answers as the real one does.
import test from 'node:test';
import assert from 'node:assert/strict';

import { FindingJournal } from '../src/finding-journal.js';
import { AiActivity } from '../src/ai-activity.js';
import { registerImpactRoutes } from '../src/routes/impact.js';

const DAY = 86_400_000;
const t0 = new Date('2026-11-01T00:00:00Z');
const at = (days) => new Date(t0.getTime() + days * DAY);
const risk = (riskId, extra = {}) => ({ riskId, severity: 'HIGH', scanner: 'SAST', scanId: 'scan-1', similarityId: `sim-${riskId}`, state: 'TO_VERIFY', ...extra });

function standIn() {
  const asked = [];
  return {
    asked,
    async request(url) {
      asked.push(url);
      let m = url.match(/^\/api\/ai-triage\/triage\/p1\/(.+)$/);
      if (m) {
        const id = decodeURIComponent(m[1]);
        if (id === 'sim-b') return { triageStatus: 'PROPOSED_NOT_EXPLOITABLE' }; // AI Triage run in Checkmarx One
        if (id === 'sim-c') return { triageStatus: 'VULNERABLE' }; // AI said it is real; a person closed it
        if (id === 'sim-x') return { jobStatus: 'IN_PROGRESS' }; // still running: looked at again
        throw Object.assign(new Error('Not found'), { status: 404 });
      }
      m = url.match(/^\/api\/remediation\/remediation-details\/scan-1\/(.+)$/);
      if (m) {
        if (decodeURIComponent(m[1]) === 'alt-d') return { results: [{ finishedAt: '2026-11-05T00:00:00Z', data: { summary: 'fix' } }] };
        throw Object.assign(new Error('Not found'), { status: 404 });
      }
      throw Object.assign(new Error(`unexpected ${url}`), { status: 500 });
    },
    async *paginate(url) {
      asked.push(url);
      for (const id of ['d', 'e']) yield { type: 'sast', similarityId: `sim-${id}`, alternateId: `alt-${id}`, state: 'TO_VERIFY' };
    },
  };
}

function routes(journal, ledger = []) {
  const app = { get() {}, post() {} };
  return registerImpactRoutes(app, {
    settingsStore: { get: () => ({ impact: { monthlyTo: [] } }) },
    creditLedger: { entriesBetween: () => ledger },
    findingJournal: journal,
    aiActivity: new AiActivity({}),
    tenancy: { current: () => ({ id: 'default' }), each() {} },
    productActive: () => false,
    resolveAutomationSession: async () => null,
    requirePermission: () => () => {},
    asyncRoute: (f) => f,
    can: () => false,
  });
}

test('closed findings are looked up once in Checkmarx One\'s AI records; AI run there counts', async () => {
  const journal = new FindingJournal({});
  const p = { projectId: 'p1', projectName: 'Payments' };
  journal.observe(p, ['a', 'b', 'c', 'x', 'd', 'e', 'o'].map((id) => risk(id)), { complete: true, now: at(0) });
  // a, b, c, x judged not exploitable; d and e no longer reported; o still open.
  journal.observe(p, [...['a', 'b', 'c', 'x'].map((id) => risk(id, { state: 'NOT_EXPLOITABLE' })), risk('o')], { complete: true, now: at(3) });
  const entry = (r) => journal.entries().find((e) => e.r === r);
  assert.equal(entry('b').gi, 'sim-b', 'the AI group id kept from the read');
  assert.equal(entry('d').l, 'scan-1', 'and the last scan it was seen in');

  // a went through MissionZero: never looked up.
  const { sweepAiRecords } = routes(journal, [{ kind: 'triage', projectId: 'p1', riskIds: ['a'], credits: 1, at: at(1).toISOString() }]);
  const client = standIn();
  await sweepAiRecords({ client });
  assert.ok(!client.asked.some((u) => u.endsWith('/sim-a')), 'through MissionZero: already counted');
  assert.ok(!client.asked.some((u) => u.endsWith('/sim-o')), 'open: nothing to look up');
  assert.equal(entry('b').t, entry('b').x, 'AI Triage in Checkmarx One: counted when it was closed');
  assert.ok(entry('c').tc && !entry('c').t, 'AI said vulnerable: a person cleared it, not AI');
  assert.ok(!entry('x').tc, 'still running: looked at again next time');
  assert.equal(entry('d').m, entry('d').g, 'AI Remediation in Checkmarx One: counted when the finding went');
  assert.ok(entry('e').mc && !entry('e').m, 'fixed by hand');

  // The next sweep asks only about what is still undecided.
  const again = standIn();
  await sweepAiRecords({ client: again });
  assert.deepEqual(again.asked, ['/api/ai-triage/triage/p1/sim-x']);
});

test('no permission for the AI records: nothing is marked, and the next sweep tries again', async () => {
  const journal = new FindingJournal({});
  const p = { projectId: 'p1', projectName: 'Payments' };
  journal.observe(p, [risk('b')], { complete: true, now: at(0) });
  journal.observe(p, [risk('b', { state: 'NOT_EXPLOITABLE' })], { complete: true, now: at(1) });
  const { sweepAiRecords } = routes(journal);
  await sweepAiRecords({ client: { request: async () => { throw Object.assign(new Error('Forbidden'), { status: 403 }); }, paginate: async function* () {} } });
  assert.equal(journal.entries()[0].tc, undefined);
});
