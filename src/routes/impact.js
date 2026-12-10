/**
 * The Impact page (src/impact.js, src/impact-summary.js): what the work has changed, from the finding journal and
 * the credit ledger. The routes under /api/impact (the figures, the summary as a page, the summary by email) and
 * the monthly summary that goes out by itself (monthlyImpact, run by the background jobs of src/server.js).
 */
import { computeImpact } from '../impact.js';
import { impactSummary } from '../impact-summary.js';
import { sendReminderMail } from '../mailer.js';
import { readTenantAi } from '../ai-activity.js';
import { resolveAiIds } from '../cxone/ai-assist.js';
import { mapWithConcurrency } from '../cxone/client.js';

/** The engines AI Triage and AI Remediation work on. */
const AI_ENGINES = new Set(['SAST', 'SCA']);
const STILL_RUNNING = new Set(['IN_PROGRESS', 'TO_VERIFY', 'PENDING', 'QUEUED', 'RUNNING']);
/** Findings looked up in Checkmarx One's AI records per sweep (each once; the rest on the next sweeps). */
const SWEEP_TRIAGE = Math.max(0, Number(process.env.IMPACT_SWEEP_TRIAGE ?? 200) || 0);
const SWEEP_REMEDIATION = Math.max(0, Number(process.env.IMPACT_SWEEP_REMEDIATION ?? 100) || 0);

/**
 * @param {import('express').Express} app
 * @param {object} d  what src/server.js hands over (listed where it calls this)
 */
export function registerImpactRoutes(app, d) {
  const {
    settingsStore, creditLedger, findingJournal, aiActivity, audit, terms, automationState, asyncRoute, brandingNow, can,
    requirePermission, sendingSettings, resolveReportServer, adminActor, readerLook, tenancy, productActive,
    resolveAutomationSession,
  } = d;

  // ---------------------------------------------------------------------------
  // Impact: what AI Triage and AI Remediation did for the backlog (src/impact.js)
  // ---------------------------------------------------------------------------

  const IMPACT_DAYS = ['30', '90', '365', 'all'];

  /** The Impact figures for the last `days` days ('all': since the first reading), or for [from, to). */
  function impactFor({ days = '90', from = null, to = null, month = null, settings = settingsStore.get().impact } = {}, now = new Date()) {
    const start = from ?? (days === 'all' ? '0000-01-01T00:00:00.000Z' : new Date(now.getTime() - Number(days) * 86_400_000).toISOString());
    return computeImpact({
      journal: findingJournal.entries(),
      ledger: creditLedger.entriesBetween('0000', '9999'),
      settings,
      from: start,
      to,
      now,
      // The whole tenant's AI actions in Checkmarx One for the same period (a calendar month for the monthly summary).
      tenant: month ? aiActivity.forMonth(month) : from ? null : aiActivity.forPeriod(days, now),
    });
  }

  // ---------------------------------------------------------------------------
  // AI run anywhere counts (from MZ-01.01.24): every hour, each tenant's AI actions are read from its own Checkmarx
  // One (src/ai-activity.js), then closed findings are looked up once in Checkmarx One's AI records, so a finding
  // cleared or fixed with AI outside MissionZero (in Checkmarx One, a pipeline, another tool) counts too.
  // ---------------------------------------------------------------------------

  const busy = new Set();

  /** Look closed findings up in Checkmarx One's AI Triage and AI Remediation records, each once. */
  async function sweepAiRecords(session) {
    const client = session.client;
    const mzTriaged = new Set();
    const mzRemediated = new Set();
    for (const e of creditLedger.entriesBetween('0000', '9999')) {
      for (const id of e.riskIds ?? []) (e.kind === 'remediation' ? mzRemediated : mzTriaged).add(`${e.projectId}|${id}`);
    }
    const entries = findingJournal.entries();
    const now = new Date().toISOString();
    let stopped = false;
    const refused = (error) => {
      // No permission for the AI APIs, or Checkmarx One not answering: the next sweep tries again.
      if (error.status !== 404) stopped = true;
      return error.status === 404;
    };
    const enc = encodeURIComponent;

    // Judged not exploitable, not through MissionZero: did AI Triage show it?
    const triage = entries.filter((e) => e.x && !e.g && !e.t && !e.tc && AI_ENGINES.has(e.k) && e.gi && !mzTriaged.has(`${e.p}|${e.r}`)).slice(0, SWEEP_TRIAGE);
    await mapWithConcurrency(triage, 3, async (e) => {
      if (stopped) return;
      let body;
      try {
        body = await client.request(`/api/ai-triage/triage/${enc(e.p)}/${enc(e.gi)}`, { retries: 1, background: true });
      } catch (error) {
        if (refused(error)) findingJournal.markAi(e.p, e.r, { tc: now });
        return;
      }
      const verdict = String(body?.triageStatus ?? '').toUpperCase();
      if (!verdict && STILL_RUNNING.has(String(body?.jobStatus ?? '').toUpperCase())) return; // looked at again next time
      // Counted at the time it was closed: AI showed it not exploitable before (or as) someone closed it.
      findingJournal.markAi(e.p, e.r, verdict.includes('NOT_EXPLOITABLE') ? { t: e.x, tc: now } : { tc: now });
    });
    if (stopped) return;

    // No longer reported, not remediated through MissionZero: did AI Remediation write the fix?
    const remediation = entries.filter((e) => e.g && !e.m && !e.mc && AI_ENGINES.has(e.k) && e.l && e.gi && !mzRemediated.has(`${e.p}|${e.r}`)).slice(0, SWEEP_REMEDIATION);
    const findings = remediation.map((e) => ({ entry: e, projectId: e.p, scanner: e.k, scanId: e.l, groupId: e.gi, similarityId: String(e.gi).split('#-#')[0], packageIdentifier: e.pk ?? '' }));
    await resolveAiIds(client, findings);
    await mapWithConcurrency(findings, 3, async (f) => {
      if (stopped) return;
      const e = f.entry;
      if (!f.alternateId) {
        // Its last scan could not be read now: tried again next time. Not in it: nothing to look up.
        if (!/Could not read scan results/.test(f.aiUnavailable ?? '')) findingJournal.markAi(e.p, e.r, { mc: now });
        return;
      }
      let body;
      try {
        body = await client.request(`/api/remediation/remediation-details/${enc(f.scanId)}/${enc(f.alternateId)}`, { retries: 1, background: true });
      } catch (error) {
        if (refused(error)) findingJournal.markAi(e.p, e.r, { mc: now });
        return;
      }
      const r = body?.results?.[0];
      const status = String(r?.jobStatus ?? '').toUpperCase();
      if (r && !r.finishedAt && !r.data?.summary && STILL_RUNNING.has(status)) return;
      const wrote = Boolean(r && (r.finishedAt || r.data?.summary) && status !== 'FAILED');
      // Counted at the time Checkmarx One stopped reporting it: proven, as every AI fix here.
      findingJournal.markAi(e.p, e.r, wrote ? { m: e.g, mc: now } : { mc: now });
    });
  }

  /** Once an hour per tenant: read its AI actions, then look closed findings up in its AI records. */
  async function aiTick() {
    const id = tenancy.current().id;
    if (busy.has(id) || !aiActivity.due()) return;
    const session = await resolveAutomationSession();
    if (!session) return;
    busy.add(id);
    try {
      aiActivity.record(await readTenantAi(session.client));
      await sweepAiRecords(session);
    } catch (error) {
      aiActivity.record({ error: String(error.message).slice(0, 300) });
    } finally {
      busy.delete(id);
    }
  }
  setInterval(() => {
    // Deactivated (the product licence): nothing reads Checkmarx One on its own.
    if (!productActive()) return;
    tenancy.each(() => aiTick().catch((error) => console.warn(`[impact] ${error.message}`)));
  }, 60_000).unref?.();

  const impactPeriodLabel = (days) => (days === 'all' ? 'since the first reading' : `last ${days} days`);

  /**
   * The Impact settings for this person: their own figures from Your profile → Your Impact figures,
   * the organisation's for any they left empty. With a currency of their own, the organisation's
   * hourly cost and credit price (in another currency) are not used: only theirs, or none.
   * `personal`: which figures are theirs (null: none).
   */
  function impactSettingsFor(user) {
    const org = settingsStore.get().impact;
    const p = user?.profile?.impact ?? {};
    const own = Boolean(p.currency) && p.currency !== org.currency;
    const settings = {
      ...org,
      currency: own ? p.currency : org.currency,
      hourlyRate: p.hourlyRate ?? (own ? 0 : org.hourlyRate),
      creditPrice: p.creditPrice ?? (own ? 0 : org.creditPrice),
      triageMinutes: p.triageMinutes ?? org.triageMinutes,
      fixMinutes: p.fixMinutes ?? org.fixMinutes,
    };
    const personal = [...(own ? ['currency'] : []), ...['hourlyRate', 'creditPrice', 'triageMinutes', 'fixMinutes'].filter((k) => p[k] !== null && p[k] !== undefined)];
    return { settings, personal: personal.length ? personal : null };
  }

  app.get('/api/impact', requirePermission('reports.view'), (req, res) => {
    const days = IMPACT_DAYS.includes(String(req.query.days)) ? String(req.query.days) : '90';
    const { monthlyTo, currency: organisationCurrency } = settingsStore.get().impact;
    const mine = impactSettingsFor(req.user);
    res.json({ ...impactFor({ days, settings: mine.settings }), aiRecord: aiActivity.status(), personal: mine.personal, organisationCurrency, days, monthlyTo: can(req, 'settings.ai') ? monthlyTo : undefined, monthlyOn: monthlyTo.length > 0, lastSent: automationState.impactSent || null });
  });

  /** One page for leadership: download it, then print or save it as PDF from the browser. */
  app.get('/api/impact/summary.html', requirePermission('reports.view'), (req, res) => {
    const days = IMPACT_DAYS.includes(String(req.query.days)) ? String(req.query.days) : '90';
    const settings = settingsStore.get();
    const mine = impactSettingsFor(req.user);
    const { html } = impactSummary(impactFor({ days, settings: mine.settings }), { appName: brandingNow(settings.branding)?.appName || 'CxMissionZero', periodLabel: impactPeriodLabel(days), personal: mine.personal, look: readerLook(req.user, settings) });
    res.set('Content-Disposition', `attachment; filename="impact-${new Date().toISOString().slice(0, 10)}.html"`);
    res.type('html').send(html);
  });

  /** The previous calendar month (UTC): its first day and the first day of this month. */
  function lastMonth(now = new Date()) {
    const to = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
    return { month: from.toISOString().slice(0, 7), from: from.toISOString(), to: to.toISOString() };
  }

  /** Email last month's summary to Settings → Impact's list (or `to`). Returns who it went to. */
  async function sendImpactSummary({ to = null, actor = { kind: 'system' } } = {}) {
    const settings = sendingSettings();
    const recipients = to ?? settings.impact.monthlyTo;
    if (!recipients.length) throw Object.assign(new Error('Add who gets the monthly summary first.'), { status: 400 });
    const period = lastMonth();
    const url = resolveReportServer(null, settings).url;
    const message = impactSummary(impactFor({ from: period.from, to: period.to, month: period.month }), {
      appName: settings.branding?.appName || 'CxMissionZero',
      periodLabel: period.month,
      email: true,
      // The organisation's look: the summary goes to a list, not to one reader.
      look: readerLook(null, settings),
      pageUrl: url ? `${url.replace(/\/$/, '')}/#/impact` : '',
    });
    await sendReminderMail(settings, message, { to: recipients, cc: [], bcc: [], exact: true });
    audit.record({ type: 'settings', outcome: 'changed', reason: `Impact summary for ${period.month} emailed to ${recipients.length} address${recipients.length === 1 ? '' : 'es'}.`, actor, details: { impact: { month: period.month, to: recipients.length } } });
    return { month: period.month, to: recipients };
  }

  app.post('/api/impact/email', requirePermission('settings.ai'), asyncRoute(async (req, res) => {
    const result = await sendImpactSummary({ actor: await adminActor(req) });
    res.json({ sent: true, ...result });
  }));

  /** Once a month, after the 1st's early hours (UTC): last month's summary, when someone is on the list. */
  async function monthlyImpact(now = new Date()) {
    const settings = settingsStore.get();
    if (!settings.impact.monthlyTo.length || !terms.organisation()) return;
    const { month } = lastMonth(now);
    if (automationState.impactSent >= month || now.getUTCHours() < 6) return;
    automationState.impactSent = month; // once, even if the mail server refuses (the audit log says so)
    await sendImpactSummary().catch((error) => {
      console.warn(`[impact] Monthly summary for ${month} not sent: ${error.message}`);
      audit.record({ type: 'settings', outcome: 'failed', reason: `Impact summary for ${month} could not be emailed: ${error.message}`, actor: { kind: 'system' }, details: { impact: { month } } });
    });
  }

  return { impactFor, monthlyImpact, aiTick, sweepAiRecords };
}
