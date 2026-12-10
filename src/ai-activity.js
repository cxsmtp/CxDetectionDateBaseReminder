/**
 * Every AI Triage, Auto Triage and AI Remediation in the tenant's own Checkmarx One, whoever ran it and from where:
 * through MissionZero, in Checkmarx One itself, from a pipeline or another tool (from MZ-01.01.24). The Impact page
 * (src/impact.js) counts the whole tenant from it, with MissionZero's share.
 *
 * Read from Checkmarx One's record of credit consumption (GET /api/credits/consumption, by action and by project),
 * which counts every AI action the tenant was charged for. Checkmarx One keeps 12 months: each calendar month is
 * kept here as it is read (its "last month"), so "since the first reading" grows past 12 months over time.
 *
 * Kept in ai-activity.json in the tenant's folder, written when a read completes.
 */
import { readDimension } from './govern/ingest.js';
import { readState, writeState } from './state-file.js';

/** The Impact page's periods and Checkmarx One's windows for them. */
export const WINDOWS = { 30: 'last_30_days', 90: 'last_90_days', 365: 'last_year' };
const READ_WINDOWS = ['last_30_days', 'last_90_days', 'last_year', 'last_month'];
/** The AI actions the Impact page counts (Fusion scans are credits too, but not triage or remediation). */
export const AI_ACTIONS = ['triage', 'auto_triage', 'remediation'];
const READ_EVERY_MS = 60 * 60_000;
const RETRY_AFTER_MS = 10 * 60_000;
const SAFE_KEY = (k) => typeof k === 'string' && k && !['__proto__', 'constructor', 'prototype'].includes(k);

const round = (n) => Math.round(n * 10000) / 10000;
const emptyFigures = () => ({ actions: Object.fromEntries(AI_ACTIONS.map((a) => [a, { count: 0, credits: 0 }])), credits: 0, projects: {} });

/** One window's figures from the action and project views. */
export function figuresOf(actionView, projectView) {
  const out = emptyFigures();
  for (const row of actionView.rows.values()) {
    if (!AI_ACTIONS.includes(row.key)) continue;
    out.actions[row.key].count += row.transactions;
    out.actions[row.key].credits = round(out.actions[row.key].credits + row.credits);
    out.credits = round(out.credits + row.credits);
  }
  for (const row of projectView?.rows?.values() ?? []) {
    if (!SAFE_KEY(row.id || row.key)) continue;
    const a = row.actions ?? {};
    out.projects[row.id || row.key] = { name: row.name, credits: row.credits, triage: (a.triage ?? 0) + (a.auto_triage ?? 0), remediation: a.remediation ?? 0 };
  }
  return out;
}

/** Two periods' figures added up (the months kept here, before Checkmarx One's 12). */
function add(a, b) {
  const out = emptyFigures();
  for (const f of [a, b]) {
    if (!f) continue;
    for (const k of AI_ACTIONS) {
      out.actions[k].count += f.actions?.[k]?.count ?? 0;
      out.actions[k].credits = round(out.actions[k].credits + (f.actions?.[k]?.credits ?? 0));
    }
    out.credits = round(out.credits + (f.credits ?? 0));
    for (const [id, p] of Object.entries(f.projects ?? {})) {
      if (!SAFE_KEY(id)) continue;
      const q = (out.projects[id] ??= { name: p.name, credits: 0, triage: 0, remediation: 0 });
      q.name = p.name || q.name;
      q.credits = round(q.credits + (p.credits ?? 0));
      q.triage += p.triage ?? 0;
      q.remediation += p.remediation ?? 0;
    }
  }
  return out;
}

/** The calendar month before `now` (UTC), as YYYY-MM: what Checkmarx One's "last_month" covers. */
export const previousMonth = (now = new Date()) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)).toISOString().slice(0, 7);

export class AiActivity {
  #file;
  #data;

  constructor({ file = null } = {}) {
    this.#file = file;
    const raw = file ? readState(file, { fallback: {}, holds: "the tenant's AI actions in Checkmarx One, month by month (the Impact page)" }) : {};
    this.#data = {
      windows: raw.windows && typeof raw.windows === 'object' ? raw.windows : {},
      months: raw.months && typeof raw.months === 'object' ? raw.months : {},
      readAt: raw.readAt ?? null,
      error: raw.error ?? '',
      triedAt: raw.triedAt ?? null,
    };
  }

  /** When the last complete read was, and why the last try failed (when it did). */
  status() {
    return { readAt: this.#data.readAt, error: this.#data.error, triedAt: this.#data.triedAt };
  }

  /** Is a read due: none yet, older than an hour, or a failure more than ten minutes ago? */
  due(now = Date.now()) {
    const tried = Date.parse(this.#data.triedAt ?? '') || 0;
    const read = Date.parse(this.#data.readAt ?? '') || 0;
    if (this.#data.error) return now - tried > RETRY_AFTER_MS;
    return now - read > READ_EVERY_MS;
  }

  /** What one read of the tenant found: every window's figures, the previous month's kept under its name. */
  record({ windows, error = '' }, now = new Date()) {
    const at = now.toISOString();
    this.#data.triedAt = at;
    this.#data.error = error;
    if (windows) {
      for (const [w, figures] of Object.entries(windows)) {
        if (!READ_WINDOWS.includes(w)) continue;
        this.#data.windows[w] = { ...figures, readAt: at };
        if (w === 'last_month') this.#data.months[previousMonth(now)] = { ...figures, readAt: at };
      }
      if (!error) this.#data.readAt = at;
    }
    this.#save();
  }

  /**
   * The tenant's figures for one of the Impact page's periods ('30', '90', '365', 'all'), or null before the first
   * read. 'all': Checkmarx One's 12 months, plus every month kept here from before them.
   */
  forPeriod(days, now = new Date()) {
    if (days === 'all') {
      const year = this.#data.windows.last_year;
      if (!year) return null;
      const startMonth = new Date(now.getTime() - 365 * 86_400_000).toISOString().slice(0, 7);
      const older = Object.keys(this.#data.months).filter((m) => m < startMonth).sort();
      const sum = older.reduce((acc, m) => add(acc, this.#data.months[m]), year);
      return { ...sum, readAt: year.readAt, window: 'last_year', monthsBefore: older.length, firstMonth: older[0] ?? null };
    }
    const w = WINDOWS[days];
    const figures = w ? this.#data.windows[w] : null;
    return figures ? { ...figures, window: w } : null;
  }

  /** One calendar month's figures (YYYY-MM), when they were read (the monthly summary). */
  forMonth(month) {
    const figures = this.#data.months[month];
    return figures ? { ...figures, window: 'last_month', month } : null;
  }

  #save() {
    if (!this.#file) return;
    try {
      writeState(this.#file, this.#data);
    } catch (error) {
      console.warn(`[impact] could not save ${this.#file}: ${error.message}`);
    }
  }
}

/**
 * Read the tenant's AI actions from Checkmarx One: each window by action and by project. Resolves
 * { windows, error }: a window whose action view did not answer in full is left out, with the reason.
 */
export async function readTenantAi(client) {
  const windows = {};
  const errors = [];
  for (const window of READ_WINDOWS) {
    const actions = await readDimension(client, 'action', { window, sort: false });
    if (!actions.complete) {
      errors.push(`${window}: ${actions.error || `Checkmarx One answered ${actions.status}`}`);
      // Refused outright (no permission, an older Checkmarx One): the other windows would be refused too.
      if (actions.status === 401 || actions.status === 403 || actions.status === 404) break;
      continue;
    }
    const projects = await readDimension(client, 'project', { window });
    windows[window] = figuresOf(actions, projects.complete ? projects : null);
    if (!projects.complete) windows[window].projectsMissing = true;
  }
  return { windows, error: errors.join('; ').slice(0, 500) };
}
