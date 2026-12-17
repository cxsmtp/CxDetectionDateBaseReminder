// Govern and Checkmarx One's AI access control (CX-3066, from MZ-01.01.35): where a tenant has it, Enforce takes away
// the permission to start AI Triage and/or AI Remediation (triage-with-ai, remediate-with-ai), not the AI views. Each
// budget on a person says what it takes away; a role Govern does not take (ast-admin) is named; all is put back.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { CxOps, HoldStore, enforce, reconcileRefs, refKeyOf, rolesToTake } from '../src/govern/enforce.js';
import { DEFAULT_SETTINGS, cleanBudget, cleanSettings } from '../src/govern/store.js';

const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'govern-ai-'));
const IAM = 'https://iam.acme.io/auth/admin/realms/acme';
const settings = (o = {}) => ({ ...DEFAULT_SETTINGS, driftEveryCycles: 0, aiControlOn: true, ...o });

/** A tenant with the new roles: each role and what it includes; users' direct roles and groups. */
function tenant({ accessControl = true } = {}) {
  const includes = new Map([
    ['triage-with-ai', ['create-ai-triage']],
    ['remediate-with-ai', ['create-ai-remediation']],
    ['ast-admin', ['create-ai-triage', 'create-ai-remediation', 'view-risk-management', 'manage-ai-triage-and-remediation']],
  ]);
  const direct = new Map([
    ['dev', new Set(['triage-with-ai', 'remediate-with-ai', 'view-risk-management'])],
    ['boss', new Set(['ast-admin'])],
    ['lead', new Set(['triage-with-ai'])],
  ]);
  const members = new Map([['lead', new Set(['leads'])]]);
  const groupRoles = new Map([['leads', ['remediate-with-ai']]]);
  const expand = (names) => new Set([...names].flatMap((n) => [n, ...(includes.get(n) ?? [])]));
  const effective = (u) => expand([...(direct.get(u) ?? []), ...[...(members.get(u) ?? [])].flatMap((g) => groupRoles.get(g) ?? [])]);
  const calls = [];
  const ref = (n) => ({ id: `r-${n}`, name: n });
  const request = async (p, { method = 'GET', body } = {}) => {
    calls.push(`${method} ${p.replace(IAM, '')}`);
    let m;
    if (p === `${IAM}/clients`) return [{ id: 'uuid', clientId: 'ast-app' }];
    if ((m = p.match(/\/clients\/uuid\/roles\/([\w-]+)\/composites$/))) return (includes.get(m[1]) ?? []).map(ref);
    if ((m = p.match(/\/clients\/uuid\/roles\/([\w-]+)$/))) {
      if (m[1].startsWith('create-ai-') && !accessControl) throw Object.assign(new Error('Could not find role'), { status: 404 });
      return ref(m[1]);
    }
    if ((m = p.match(/\/users\/(\w+)\/role-mappings\/clients\/uuid(\/composite)?$/))) {
      const set = direct.get(m[1]) ?? new Set();
      if (method === 'GET') return [...(m[2] ? effective(m[1]) : set)].map(ref);
      if (method === 'DELETE') body.forEach((r) => set.delete(r.name));
      if (method === 'POST') body.forEach((r) => set.add(r.name));
      direct.set(m[1], set);
      return null;
    }
    if ((m = p.match(/\/users\/(\w+)\/groups$/))) return [...(members.get(m[1]) ?? [])].map((id) => ({ id, path: `/${id}` }));
    if ((m = p.match(/\/groups\/(\w+)\/role-mappings\/clients\/uuid\/composite$/))) return [...expand(groupRoles.get(m[1]) ?? [])].map(ref);
    throw Object.assign(new Error(`unexpected ${method} ${p}`), { status: 404 });
  };
  return { cx: { request }, direct, effective, calls };
}
const ops = (t) => new CxOps(t.cx, { iamUrl: 'https://iam.acme.io', tenant: 'acme' });
const hold = (budgetId, user, takesAway) => [refKeyOf(budgetId, '2026-12', 1, 'user_roles', user), { budgetId, periodKey: '2026-12', seq: 1, kind: 'user_roles', targetId: user, type: 'user', label: user, takesAway }];

test('what a person loses: the AI views, or the AI permissions of what the budgets take away', () => {
  const r = (...takes) => ({ refs: Object.fromEntries(takes.map((t, i) => [`k${i}`, { takesAway: t }])) });
  assert.deepEqual(rolesToTake(r('both'), settings({ aiControlOn: false })), DEFAULT_SETTINGS.aiRoles, 'follow, a tenant without it: the views');
  assert.deepEqual(rolesToTake(r('both'), settings()), ['triage-with-ai', 'create-ai-triage', 'remediate-with-ai', 'create-ai-remediation']);
  assert.deepEqual(rolesToTake(r('triage'), settings()), ['triage-with-ai', 'create-ai-triage']);
  assert.deepEqual(rolesToTake(r('remediation'), settings()), ['remediate-with-ai', 'create-ai-remediation']);
  assert.deepEqual(rolesToTake(r('triage', 'remediation'), settings()).length, 4, 'two budgets: what both take away');
  assert.deepEqual(rolesToTake(r(), settings()).length, 4, 'a reference from before (no takesAway): both');
  assert.deepEqual(rolesToTake(r('triage'), settings({ aiControl: 'views' })), DEFAULT_SETTINGS.aiRoles, 'views: always the views');
  assert.deepEqual(rolesToTake(r('triage'), settings({ aiControl: 'permissions', aiControlOn: false })), ['triage-with-ai', 'create-ai-triage'], 'permissions: always');
  assert.deepEqual(rolesToTake(r('triage'), settings({ aiControlOn: null })), DEFAULT_SETTINGS.aiRoles, 'not known yet: the views');
});

test('the tenant has it or not: read-only, by its create-ai-triage role', async () => {
  assert.equal(await ops(tenant()).aiAccessControl(), true);
  assert.equal(await ops(tenant({ accessControl: false })).aiAccessControl(), false);
  assert.equal(await new CxOps(tenant().cx, {}).aiAccessControl(), null, 'no IAM address: not known');
  const t = tenant();
  await ops(t).aiAccessControl();
  assert.ok(t.calls.every((c) => c.startsWith('GET ')), 'only reads');
});

test('a budget that takes away AI Triage only: triage-with-ai goes, remediation and the views stay; put back exactly', async () => {
  const t = tenant();
  const store = new HoldStore({ dir: dir() });
  reconcileRefs(store, new Map([hold('b1', 'dev', 'triage')]));
  const [ev] = await enforce(store, ops(t), settings());
  assert.equal(ev.event, 'applied');
  assert.deepEqual([...t.direct.get('dev')].sort(), ['remediate-with-ai', 'view-risk-management'], 'can still remediate and see Risk Orchestration');
  assert.ok(!t.effective('dev').has('create-ai-triage'));
  // A second budget now takes away remediation too: added at the next pass, nothing put back in between.
  reconcileRefs(store, new Map([hold('b1', 'dev', 'triage'), hold('b2', 'dev', 'both')]));
  const [again] = await enforce(store, ops(t), settings());
  assert.equal(again.event, 'applied');
  assert.deepEqual([...t.direct.get('dev')], ['view-risk-management']);
  // Both budgets released: both roles back, the views never touched.
  reconcileRefs(store, new Map());
  const [back] = await enforce(store, ops(t), settings());
  assert.equal(back.event, 'released');
  assert.deepEqual([...t.direct.get('dev')].sort(), ['remediate-with-ai', 'triage-with-ai', 'view-risk-management']);
});

test('ast-admin includes both permissions: named, never taken away, the restriction partial', async () => {
  const t = tenant();
  const store = new HoldStore({ dir: dir() });
  reconcileRefs(store, new Map([hold('b1', 'boss', 'both')]));
  const [ev] = await enforce(store, ops(t), settings());
  assert.equal(ev.event, 'partial');
  assert.ok(t.direct.get('boss').has('ast-admin'), 'ast-admin is not taken away');
  assert.ok(ev.record.partial.some((p) => p === 'ast-admin includes create-ai-triage, create-ai-remediation: Govern does not take ast-admin away'), ev.record.partial.join(' | '));
  assert.ok(!t.calls.some((c) => c.startsWith('DELETE')), 'nothing removed');
});

test('a group that grants remediate-with-ai is named; the role the person holds directly is taken', async () => {
  const t = tenant();
  const store = new HoldStore({ dir: dir() });
  reconcileRefs(store, new Map([hold('b1', 'lead', 'both')]));
  const [ev] = await enforce(store, ops(t), settings());
  assert.equal(ev.event, 'partial');
  assert.ok(!t.direct.get('lead').has('triage-with-ai'));
  assert.ok(ev.record.partial.some((p) => /^Group \/leads grants .*remediate-with-ai/.test(p)), ev.record.partial.join(' | '));
});

test('a tenant without it: Follow Checkmarx One takes away the views, as before', async () => {
  const t = tenant({ accessControl: false });
  const store = new HoldStore({ dir: dir() });
  reconcileRefs(store, new Map([hold('b1', 'dev', 'triage')]));
  await enforce(store, ops(t), settings({ aiControlOn: false }));
  assert.deepEqual([...t.direct.get('dev')].sort(), ['remediate-with-ai', 'triage-with-ai'], 'the view taken, the AI roles left as they are');
});

test('settings and budgets: the mode, the two lists and what a budget takes away, checked', () => {
  const s = cleanSettings({ aiControl: 'permissions', triageRoles: ['triage-with-ai'], remediationRoles: ['remediate-with-ai', 'custom-remediate'] }, DEFAULT_SETTINGS);
  assert.deepEqual([s.aiControl, s.triageRoles, s.remediationRoles], ['permissions', ['triage-with-ai'], ['remediate-with-ai', 'custom-remediate']]);
  assert.equal(DEFAULT_SETTINGS.aiControl, 'follow');
  assert.throws(() => cleanSettings({ aiControl: 'everything' }, DEFAULT_SETTINGS), /follow, permissions or views/);
  assert.throws(() => cleanSettings({ triageRoles: [] }, DEFAULT_SETTINGS), /1 to 20 Checkmarx One roles for AI Triage/);
  assert.throws(() => cleanSettings({ remediationRoles: ['bad/role'] }, DEFAULT_SETTINGS), /for AI Remediation/);
  // Settings saved before MZ-01.01.35: the new ones come with their defaults.
  const old = cleanSettings({ aiRoles: ['view-risk-management', 'create-ai-triage'] }, DEFAULT_SETTINGS);
  assert.deepEqual([old.aiControl, old.triageRoles.length, old.remediationRoles.length], ['follow', 2, 2]);
  const b = cleanBudget({ entityType: 'user', entityId: 'dev', amount: 100, takesAway: 'remediation' });
  assert.equal(b.takesAway, 'remediation');
  assert.equal(cleanBudget({ entityType: 'user', entityId: 'dev', amount: 100 }).takesAway, 'both');
  assert.throws(() => cleanBudget({ entityType: 'user', entityId: 'dev', amount: 100, takesAway: 'all' }), /AI Triage only/);
});

test('Checkmarx One refusing AI Triage or Remediation is said in words: plainly in a report, with names for an Admin', async () => {
  const { aiRefusal } = await import('../src/ai-refusal.js');
  const err = (status, body = '') => Object.assign(new Error(`failed: ${status}`), { status, body });
  const report = aiRefusal(err(403), 'triage', { audience: 'report' });
  assert.match(report, /^Checkmarx One did not allow AI Triage for this finding: its AI settings may not cover it \(by default, the main branch only, and Critical, High and Medium\)/);
  assert.doesNotMatch(report, /create-ai|triage-with-ai/, 'no permission names for a report reader');
  assert.match(aiRefusal(err(422), 'remediation', { audience: 'report' }), /Confirmed findings only/);
  const admin = aiRefusal(err(403, JSON.stringify({ message: 'User lacks create-ai-triage' })), 'triage');
  assert.match(admin, /needs create-ai-triage \(the role triage-with-ai\)/);
  assert.match(admin, /Checkmarx One said: "User lacks create-ai-triage"$/);
  assert.match(aiRefusal(err(403, 'x'.repeat(900)), 'remediation'), /create-ai-remediation \(the role remediate-with-ai\).*said: "x{200}"$/);
  for (const s of [400, 402, 404, 429, 500, 0]) assert.equal(aiRefusal(err(s), 'triage'), null, `${s}: said elsewhere`);
});
