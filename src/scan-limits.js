/**
 * Labs → Scan limits (Beta): how many Checkmarx One scans each person may have running and queued at once.
 *
 * Checkmarx One has no limit per person. Here the tenant's running and queued scans are read
 * (GET /api/scans?statuses=Running&statuses=Queued) through the server's own integration key, each scan's initiator
 * is resolved to the person's email address, and every person is held to their limit:
 *
 *   - a limit for all users, a limit of their own for named people (it replaces the one for all users), and an
 *     optional limit for the whole tenant; each limit caps running scans, queued scans and/or the two together,
 *     or is Blocked (no scans at all) or Unlimited (bots, release accounts);
 *   - in Report only, the scans past a limit are shown and listed (nothing changes in Checkmarx One);
 *   - in Enforce, they are cancelled (PATCH /api/scans/{id} {"status":"Canceled"}): past a running limit the newest
 *     running ones, past a queued limit the newest queued ones, past a total queued ones first, then running ones.
 *     A scan queued less than the grace period ago is left alone (every new scan is queued for a moment), and with
 *     "never cancel a running scan" only queued ones are.
 *
 * Who a scan is: the initiator Checkmarx One records, resolved the way the Workbench resolves initiators
 * (src/cxone/initiators.js): an address given by hand (Settings → Initiator addresses), a username that is an
 * address, the tenant's own users (its IAM directory, already read for the Workbench and cached), the address it
 * resolved to before, then the default domain. A verification rescan this server started counts for the developer
 * it verifies (src/scan-attribution.js). So "alice" and "alice@corp.com" are one person, with one limit.
 *
 * The policy, the switch and the last decisions are kept per tenant (DATA_DIR/<tenant>/scan-limits.json).
 */
import { readState, writeState } from './state-file.js';
import { indexDirectory, suggestEmail } from './cxone/directory.js';
import { applyDefaultDomain } from './cxone/initiators.js';
import { checkServiceUrl } from './cxone/endpoints.js';
import { extractItems } from './cxone/client.js';

const EMAIL_RE = /^(?=[^]{3,254}$)[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UNSAFE = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_USERS = 2000;
const MAX_ACTIVITY = 500;
const MAX_LIMIT = 100_000;
/** Pages of 100 live scans read at most per check. */
const MAX_PAGES = 50;
const KINDS = ['running', 'queued', 'total'];

export const DEFAULT_OPTIONS = Object.freeze({ keepRunning: false, graceSeconds: 60, intervalSeconds: 60, notifyOwner: false });
const emptyPolicy = () => ({ all: null, users: [], tenant: null });

const text = (value, max = 300) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
const wholeIn = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;

/** Bots and other accounts that are not a person: never an address, never "unresolved". */
export const isBot = (name) => /\[bot\]$|^(dependabot|renovate|github-actions|snyk-bot)\b|(^|[-_.])bot$/i.test(String(name ?? '').trim());

/**
 * A limit, cleaned: null (no limit), { blocked: true }, { unlimited: true }, or any of { running, queued, total }
 * as whole numbers. Throws with a sentence for the page when a number is not one.
 */
export function cleanLimit(raw, where, { numbersOnly = false } = {}) {
  if (!raw || typeof raw !== 'object') return null;
  if (!numbersOnly && raw.blocked === true) return { blocked: true };
  if (!numbersOnly && raw.unlimited === true) return { unlimited: true };
  const out = {};
  for (const kind of KINDS) {
    const value = raw[kind];
    if (value === undefined || value === null || value === '') continue;
    const n = Number(value);
    if (!wholeIn(n, 0, MAX_LIMIT)) throw Object.assign(new Error(`${where}: the ${kind} limit must be a whole number, 0 or more.`), { status: 400 });
    out[kind] = n;
  }
  return Object.keys(out).length ? out : null;
}

/** The policy as the page sends it, cleaned (throws a 400 with a sentence when something is wrong). */
export function cleanPolicy(raw = {}) {
  const users = [];
  const seen = new Set();
  for (const entry of Array.isArray(raw.users) ? raw.users.slice(0, MAX_USERS) : []) {
    const id = text(entry?.id ?? entry?.email, 254).toLowerCase();
    if (!id || UNSAFE.has(id)) continue;
    if (seen.has(id)) throw Object.assign(new Error(`${id} is listed twice.`), { status: 400 });
    const limit = cleanLimit(entry?.limit, id);
    if (!limit) continue;
    seen.add(id);
    users.push({ id, limit });
  }
  return { all: cleanLimit(raw.all, 'All users'), users, tenant: cleanLimit(raw.tenant, 'Whole tenant', { numbersOnly: true }) };
}

/** Options, cleaned. */
export function cleanOptions(raw = {}, current = DEFAULT_OPTIONS) {
  const out = { ...DEFAULT_OPTIONS, ...current };
  if (raw.keepRunning !== undefined) out.keepRunning = Boolean(raw.keepRunning);
  if (raw.notifyOwner !== undefined) out.notifyOwner = Boolean(raw.notifyOwner);
  if (raw.graceSeconds !== undefined) {
    const n = Number(raw.graceSeconds);
    if (!wholeIn(n, 0, 86_400)) throw Object.assign(new Error('Leave a new scan alone for 0 to 86400 seconds.'), { status: 400 });
    out.graceSeconds = n;
  }
  if (raw.intervalSeconds !== undefined) {
    const n = Number(raw.intervalSeconds);
    if (!wholeIn(n, 30, 3600)) throw Object.assign(new Error('Check every 30 to 3600 seconds.'), { status: 400 });
    out.intervalSeconds = n;
  }
  return out;
}

export const policyEmpty = (policy) => !policy?.all && !policy?.tenant && !(policy?.users?.length);

/** "running 2, queued 3" | "blocked" | "unlimited" | "no limit". */
export function describeLimit(limit) {
  if (!limit) return 'no limit';
  if (limit.blocked) return 'blocked';
  if (limit.unlimited) return 'unlimited';
  return KINDS.filter((k) => limit[k] !== undefined).map((k) => `${k} ${limit[k]}`).join(', ');
}

export function describePolicy(policy) {
  return [
    `all users: ${describeLimit(policy.all)}`,
    ...policy.users.map((u) => `${u.id}: ${describeLimit(u.limit)}`),
    ...(policy.tenant ? [`tenant: ${describeLimit(policy.tenant)}`] : []),
  ].join('; ');
}

// ---- Who a scan is ---------------------------------------------------------------------------------------------

/**
 * A resolver from initiator to person, from what the server already has: the tenant's users (its IAM directory),
 * the initiator rules (addresses given by hand, the default domain) and the addresses initiators resolved to before.
 * Returns (initiator) => { key, email, name, via, bot }, where `key` is what limits and groups go by: the address
 * when there is one, otherwise the name as recorded.
 */
export function makeResolver({ users = [], rules = {}, memory = null } = {}) {
  const index = users.length ? indexDirectory(users) : null;
  const byEmail = new Map(users.filter((u) => u.email).map((u) => [u.email, u]));
  const overrides = rules.overrides ?? {};
  const cache = new Map();
  const nameOf = (email) => {
    const u = byEmail.get(email);
    return u ? [u.firstName, u.lastName].filter(Boolean).join(' ') : '';
  };
  return (initiator) => {
    const raw = text(initiator, 254);
    if (cache.has(raw)) return cache.get(raw);
    let out;
    if (!raw) out = { key: '(unknown)', email: '', name: '', via: 'none', bot: false };
    else if (isBot(raw)) out = { key: raw.toLowerCase(), email: '', name: raw, via: 'bot', bot: true };
    else {
      const hit = suggestEmail(raw, { index, overrides });
      let email = hit.confidence === 'exact' ? hit.email : '';
      let via = email ? hit.via : '';
      if (!email && memory?.get) {
        const known = String(memory.get(raw) ?? '').toLowerCase();
        if (EMAIL_RE.test(known)) [email, via] = [known, 'remembered'];
      }
      if (!email) {
        const guess = applyDefaultDomain(raw, rules);
        if (guess) [email, via] = [guess.toLowerCase(), 'default-domain'];
      }
      out = email ? { key: email, email, name: nameOf(email) || raw, via, bot: false } : { key: raw.toLowerCase(), email: '', name: raw, via: 'unresolved', bot: false };
    }
    cache.set(raw, out);
    return out;
  };
}

/** The limit that applies to a person: their own, else the one for all users. With which rule it is. */
export function limitFor(person, policy) {
  const own = policy.users.find((u) => u.id === person.key || (person.email && u.id === person.email) || u.id === String(person.name ?? '').toLowerCase());
  if (own) return { limit: own.limit, rule: 'own' };
  return policy.all ? { limit: policy.all, rule: 'all' } : { limit: null, rule: 'none' };
}

// ---- Which scans are past a limit --------------------------------------------------------------------------------

const isRunning = (scan) => /^running$/i.test(String(scan.status ?? ''));
const createdAt = (scan) => Date.parse(scan.createdAt ?? '') || 0;

/**
 * Of live scans (oldest first) under one limit: the ones past it, newest first, each with why.
 * A queued scan younger than the grace period is counted but never picked; with keepRunning, running ones are
 * never picked either.
 */
export function pastLimit(list, limit, label, { keepRunning = false, graceMs = 60_000, now = Date.now() } = {}) {
  if (!limit || limit.unlimited) return [];
  const young = (s) => !isRunning(s) && now - createdAt(s) < graceMs;
  const out = [];
  const chosen = new Set();
  const pick = (scan, why) => {
    if (chosen.has(scan.id) || young(scan) || (keepRunning && isRunning(scan))) return;
    chosen.add(scan.id);
    out.push({ scan, why });
  };
  if (limit.blocked) {
    for (const scan of [...list].reverse()) pick(scan, `${label} may not scan (blocked)`);
    return out;
  }
  const running = list.filter(isRunning);
  const queued = list.filter((s) => !isRunning(s));
  if (limit.running !== undefined && running.length > limit.running) {
    for (const scan of running.slice(limit.running).reverse()) pick(scan, `${label} has ${running.length} running, limit ${limit.running}`);
  }
  if (limit.queued !== undefined && queued.length > limit.queued) {
    for (const scan of queued.slice(limit.queued).reverse()) pick(scan, `${label} has ${queued.length} queued, limit ${limit.queued}`);
  }
  if (limit.total !== undefined) {
    const left = list.filter((s) => !chosen.has(s.id));
    let excess = left.length - limit.total;
    const order = [...left.filter((s) => !isRunning(s)).reverse(), ...left.filter(isRunning).reverse()];
    for (const scan of order) {
      if (excess <= 0) break;
      const before = out.length;
      pick(scan, `${label} has ${left.length} running and queued, limit ${limit.total} in total`);
      if (out.length > before) excess -= 1;
    }
  }
  return out;
}

/**
 * The whole picture for live scans: every person (with their scans, limit and what is past it) and the scans to
 * cancel. `scans` are Checkmarx One scan records; `resolve` is makeResolver()'s; `attributed(scanId)` names the
 * developer a verification rescan counts for.
 */
export function evaluate(scans, { policy, options = DEFAULT_OPTIONS, resolve, attributed = () => null, now = Date.now() }) {
  const live = [...scans].filter((s) => s?.id).sort((a, b) => createdAt(a) - createdAt(b));
  const people = new Map();
  const personOf = new Map();
  for (const scan of live) {
    const credit = attributed(scan.id);
    const person = resolve(credit?.email || credit?.initiator || scan.initiator);
    let entry = people.get(person.key);
    if (!entry) people.set(person.key, (entry = { ...person, initiators: new Set(), scans: [] }));
    entry.initiators.add(text(scan.initiator, 254));
    entry.scans.push(scan);
    personOf.set(scan.id, entry);
  }
  const opts = { keepRunning: options.keepRunning, graceMs: options.graceSeconds * 1000, now };
  const todo = [];
  const chosen = new Set();
  for (const entry of people.values()) {
    const { limit, rule } = limitFor(entry, policy);
    entry.limit = limit;
    entry.rule = rule;
    if (entry.key === '(unknown)') continue;
    const label = `${entry.email || entry.name} (${rule === 'own' ? 'own limit' : 'limit for all users'})`;
    for (const hit of pastLimit(entry.scans, limit, label, opts)) {
      chosen.add(hit.scan.id);
      todo.push({ ...hit, person: entry });
    }
  }
  if (policy.tenant) {
    // Unlimited people (bots, release accounts) do not count towards the tenant's limit either.
    const counted = live.filter((s) => !chosen.has(s.id) && !personOf.get(s.id)?.limit?.unlimited);
    for (const hit of pastLimit(counted, policy.tenant, 'the tenant', opts)) todo.push({ ...hit, person: personOf.get(hit.scan.id) });
  }
  return { live, people: [...people.values()], todo };
}

// ---- Checkmarx One -----------------------------------------------------------------------------------------------

/** Every running and queued scan in the tenant (oldest first). */
export async function liveScans(client) {
  const out = new Map();
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const answer = await client.request('/api/scans', { query: { statuses: ['Running', 'Queued'], limit: 100, offset: page * 100 }, retries: 1, background: true });
    const scans = Array.isArray(answer?.scans) ? answer.scans : [];
    for (const scan of scans) {
      // Some tenants ignore the filter: only running and queued scans count.
      if (scan?.id && /^(running|queued)$/i.test(String(scan.status ?? ''))) out.set(String(scan.id), scan);
    }
    if (scans.length < 100) break;
  }
  return [...out.values()].sort((a, b) => createdAt(a) - createdAt(b));
}

const V2_FRESH_MS = 15 * 60_000;
let v2Cache = new WeakMap();
/**
 * The tenant's users from IAM's users/v2 list, which an API key may read when the admin directory
 * (src/cxone/directory.js) is refused: the same { username, email, firstName, lastName }. Cached 15 minutes per key.
 */
export async function tenantUsersV2(client, connection, { now = Date.now(), max = 20_000 } = {}) {
  if (!connection?.iamUrl || !connection?.tenant) return [];
  const iam = checkServiceUrl(connection.iamUrl, 'IAM URL');
  const cached = v2Cache.get(client);
  if (cached && now - cached.at < V2_FRESH_MS) return cached.users;
  const users = [];
  for (let first = 0; first < max; first += 100) {
    const page = await client.request(`${iam}/auth/realms/${encodeURIComponent(connection.tenant)}/users/v2`, { query: { first, max: 100 }, retries: 1, background: true });
    const batch = Array.isArray(page) ? page : extractItems(page, 'users');
    for (const u of batch) {
      const email = String(u?.email ?? '').trim().toLowerCase();
      users.push({ username: String(u?.username ?? '').trim().toLowerCase(), email: EMAIL_RE.test(email) ? email : '', firstName: text(u?.firstName, 100), lastName: text(u?.lastName, 100) });
    }
    if (batch.length < 100) break;
  }
  v2Cache.set(client, { at: now, users });
  return users;
}
export const clearUsersV2Cache = () => (v2Cache = new WeakMap());

/** Cancel one scan. */
export const cancelScan = (client, id) => client.request(`/api/scans/${encodeURIComponent(id)}`, { method: 'PATCH', body: { status: 'Canceled' }, retries: 1 });

// ---- Per tenant: the policy, the switch, and the checks --------------------------------------------------------------

export class ScanLimits {
  #file;
  #deps;
  data;
  snapshot = null;
  lastError = '';
  lastRun = 0;
  #checking = null;
  /** Scans already listed as "would cancel" (Report only lists each once). */
  #listed = new Set();

  /**
   * @param {object} p
   * @param {string} p.file                       DATA_DIR/<tenant>/scan-limits.json
   * @param {() => object|null} p.clientOf          the tenant's integration client (null: not connected)
   * @param {() => Promise<object[]>} p.usersOf     the tenant's users ({ username, email, firstName, lastName })
   * @param {() => object} p.rulesOf                Settings → Initiator addresses ({ overrides, defaultDomain })
   * @param {object} [p.memory]                    addresses initiators resolved to before ({ get })
   * @param {(id: string) => object|null} [p.attributed]  the developer a verification rescan counts for
   * @param {(entry: object) => void} [p.audit]   the tenant's audit log
   * @param {(message: object, to: string[]) => Promise} [p.sendMail]
   */
  constructor({ file, clientOf, usersOf, rulesOf, memory = null, attributed = () => null, audit = () => {}, sendMail = null, now = () => Date.now() }) {
    this.#file = file;
    this.#deps = { clientOf, usersOf, rulesOf, memory, attributed, audit, sendMail, now };
    const raw = readState(file, { fallback: {}, holds: 'the scan limits (Labs), whether they are enforced, and their last decisions' });
    let policy = emptyPolicy();
    try { policy = cleanPolicy(raw.policy ?? {}); } catch { /* a hand-edited file: start from no limits */ }
    let options = { ...DEFAULT_OPTIONS };
    try { options = cleanOptions(raw.options ?? {}); } catch { /* idem */ }
    this.data = {
      policy,
      options,
      enforce: { on: raw.enforce?.on === true, by: text(raw.enforce?.by, 254), at: text(raw.enforce?.at, 40) },
      saved: { by: text(raw.saved?.by, 254), at: text(raw.saved?.at, 40) },
      activity: Array.isArray(raw.activity) ? raw.activity.slice(0, MAX_ACTIVITY) : [],
    };
  }

  save() {
    writeState(this.#file, this.data, { space: 2 });
  }

  #note(entry, { save = true } = {}) {
    this.data.activity.unshift({ at: new Date(this.#deps.now()).toISOString(), ...entry });
    if (this.data.activity.length > MAX_ACTIVITY) this.data.activity.length = MAX_ACTIVITY;
    if (save) this.save();
  }

  /** Is there anything to hold anyone to? */
  get active() {
    return !policyEmpty(this.data.policy);
  }

  /** Save a new policy and options (from the page). */
  setPolicy({ policy, options }, by) {
    this.data.policy = cleanPolicy(policy ?? {});
    this.data.options = cleanOptions(options ?? {}, this.data.options);
    this.data.saved = { by: text(by, 254), at: new Date(this.#deps.now()).toISOString() };
    this.#listed.clear();
    const summary = describePolicy(this.data.policy);
    this.#note({ action: 'policy-saved', by: text(by, 254), policy: summary });
    this.#deps.audit({ type: 'settings', outcome: 'changed', reason: `Scan limits (Labs) saved by ${by}: ${summary}.`, actor: { kind: 'user', user: by }, details: { scanLimits: { event: 'policy', policy: this.data.policy, options: this.data.options } } });
  }

  /** Switch Enforce on or off (from the page). */
  setEnforce(on, by) {
    if (this.data.enforce.on === Boolean(on)) return;
    this.data.enforce = { on: Boolean(on), by: text(by, 254), at: new Date(this.#deps.now()).toISOString() };
    this.#note({ action: on ? 'enforcing-on' : 'enforcing-off', by: text(by, 254) });
    this.#deps.audit({ type: 'settings', outcome: 'changed', reason: on ? `Scan limits (Labs) switched to Enforce by ${by}: scans past a limit are cancelled in Checkmarx One.` : `Scan limits (Labs) switched to Report only by ${by}.`, actor: { kind: 'user', user: by }, details: { scanLimits: { event: on ? 'enforce-on' : 'enforce-off' } } });
  }

  /** Due for a check on the tick? */
  due() {
    return this.active && !this.#checking && this.#deps.now() - this.lastRun >= this.data.options.intervalSeconds * 1000;
  }

  /** One check (never two at once): read the live scans, resolve who each is, and in Enforce cancel those past a limit. */
  check() {
    if (this.#checking) return this.#checking;
    this.lastRun = this.#deps.now();
    this.#checking = this.#check().finally(() => (this.#checking = null));
    return this.#checking;
  }

  get checking() {
    return Boolean(this.#checking);
  }

  async #check() {
    const client = this.#deps.clientOf();
    if (!client) {
      this.lastError = 'The server is not connected to Checkmarx One (Settings → Checkmarx One).';
      return this.snapshot;
    }
    try {
      const [scans, users] = await Promise.all([liveScans(client), this.#deps.usersOf().catch(() => [])]);
      const resolve = makeResolver({ users, rules: this.#deps.rulesOf() ?? {}, memory: this.#deps.memory });
      const now = this.#deps.now();
      let result = evaluate(scans, { policy: this.data.policy, options: this.data.options, resolve, attributed: this.#deps.attributed, now });
      const enforcing = this.data.enforce.on && this.active;
      // Only scans still live stay remembered as listed.
      const liveIds = new Set(result.live.map((x) => x.id));
      for (const id of this.#listed) if (!liveIds.has(id)) this.#listed.delete(id);
      let changed = false;
      for (const { scan, why, person } of result.todo) {
        const entry = { scanId: text(scan.id, 80), person: person?.email || person?.name || '', reason: why, status: text(scan.status, 20), project: text(scan.projectName || scan.projectId, 200), branch: text(scan.branch, 200) };
        if (!enforcing) {
          if (this.#listed.has(scan.id)) continue;
          this.#listed.add(scan.id);
          this.#note({ action: 'would-cancel', ...entry }, { save: false });
          changed = true;
          continue;
        }
        try {
          await cancelScan(client, scan.id);
          this.#note({ action: 'cancelled', ...entry }, { save: false });
          this.#deps.audit({ type: 'system', outcome: 'changed', reason: `Scan limits (Labs) cancelled the ${entry.status.toLowerCase()} scan ${entry.scanId} of ${entry.project}${entry.branch ? ` (${entry.branch})` : ''}: ${why}.`, actor: { kind: 'system', user: this.data.enforce.by || 'scan limits' }, details: { scanLimits: { event: 'cancelled', ...entry } } });
          if (this.data.options.notifyOwner && person?.email && this.#deps.sendMail) await this.#tellOwner(person, entry).catch(() => {});
        } catch (error) {
          this.#note({ action: 'cancel-failed', ...entry, error: text(error.message, 300) }, { save: false });
        }
        changed = true;
      }
      if (enforcing && result.todo.length) result = evaluate(await liveScans(client), { policy: this.data.policy, options: this.data.options, resolve, attributed: this.#deps.attributed, now: this.#deps.now() });
      if (changed) this.save();
      this.snapshot = this.#view(result, users);
      this.lastError = '';
    } catch (error) {
      this.lastError = text(error.message, 300);
      this.#note({ action: 'check-failed', error: this.lastError });
    }
    return this.snapshot;
  }

  async #tellOwner(person, entry) {
    const where = `${entry.project}${entry.branch ? ` (${entry.branch})` : ''}`;
    const lines = [
      `Your ${entry.status.toLowerCase()} Checkmarx One scan of ${where} was cancelled: ${entry.reason}.`,
      '',
      'Your organisation limits how many scans each person may have running and queued at once. Start it again when one of your scans has finished.',
      '',
      `Scan: ${entry.scanId}`,
    ];
    const escape = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    await this.#deps.sendMail({ subject: `Your Checkmarx One scan of ${where} was cancelled`.slice(0, 200), text: lines.join('\n'), html: `<pre style="font-family:inherit;white-space:pre-wrap">${lines.map(escape).join('\n')}</pre>` }, [person.email]);
  }

  /** What the page shows. */
  #view(result, users) {
    const past = new Map(result.todo.map((t) => [t.scan.id, t.why]));
    // People with a limit of their own and nothing running or queued are listed too, so every limit shows.
    const listed = new Set(result.people.flatMap((p) => [p.key, p.email, String(p.name ?? '').toLowerCase()].filter(Boolean)));
    const byEmail = new Map(users.filter((u) => u.email).map((u) => [u.email, u]));
    const idle = this.data.policy.users.filter((u) => !listed.has(u.id)).map((u) => {
      const known = byEmail.get(u.id);
      return { key: u.id, email: EMAIL_RE.test(u.id) ? u.id : '', name: known ? [known.firstName, known.lastName].filter(Boolean).join(' ') || u.id : u.id, via: EMAIL_RE.test(u.id) ? 'policy' : isBot(u.id) ? 'bot' : 'unresolved', bot: isBot(u.id), initiators: new Set(), scans: [], limit: u.limit, rule: 'own' };
    });
    const running = result.live.filter(isRunning).length;
    const people = [...result.people, ...idle].map((p) => {
      const mine = p.scans;
      const r = mine.filter(isRunning).length;
      return {
        key: p.key, email: p.email, name: p.name, via: p.via, bot: p.bot,
        initiators: [...p.initiators].filter((i) => i && i.toLowerCase() !== p.key),
        running: r, queued: mine.length - r, limit: p.limit, limitText: describeLimit(p.limit), rule: p.rule,
        past: mine.filter((s) => past.has(s.id)).length,
        scans: mine.map((s) => ({ id: text(s.id, 80), status: text(s.status, 20), createdAt: text(s.createdAt, 40), project: text(s.projectName || s.projectId, 200), branch: text(s.branch, 200), origin: text(s.sourceOrigin || s.sourceType, 80), initiator: text(s.initiator, 254), why: past.get(s.id) ?? null })),
      };
    });
    return {
      at: new Date(this.#deps.now()).toISOString(),
      running,
      queued: result.live.length - running,
      pastLimit: result.todo.length,
      unresolved: people.filter((p) => p.via === 'unresolved').length,
      directorySize: users.length,
      tenantLimit: this.data.policy.tenant,
      tenantLimitText: describeLimit(this.data.policy.tenant),
      people,
    };
  }

  /** The page's state (without the snapshot). */
  state() {
    return {
      policy: this.data.policy,
      options: this.data.options,
      enforce: this.data.enforce,
      saved: this.data.saved,
      active: this.active,
      lastCheck: this.snapshot?.at ?? null,
      lastError: this.lastError,
      checking: this.checking,
    };
  }
}
