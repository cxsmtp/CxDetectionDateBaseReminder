/**
 * Labs → Value Map (from MZ-01.01.24): what the tenant's Checkmarx One has been used for since its first scan, and the
 * value it brought. Read from the tenant itself: every project, every scan on every branch, and every scan's results,
 * oldest first, so each result can be followed from scan to scan:
 *
 * - **reported**: a result seen for the first time (one issue counts once in a project, whatever branches report it);
 * - **fixed in code**: no longer reported by the next scan of the same branch that ran its engine, with nothing like
 *   it (the same rule in the same file, the same vulnerability in the same package) reported in its place;
 * - **changed away**: no longer reported, but something like it is newly reported in that scan: the code moved or
 *   changed, so Checkmarx One could not match the two, and the "fix" is the same issue under a new identity;
 * - **reoccurred**: reported again after it was fixed in code on that branch.
 *
 * And around it: scans by month, status, engine and integration (where scans came from), branches, active and dormant
 * projects, people onboarded (one person however many usernames and addresses they have) and the bots and service
 * accounts that scan.
 *
 * The history is read in the background (src/routes/value-map.js): every project's primary branch first, then its
 * other branches, a few scans at a time, after anything people are waiting for. Each scan is read once; then only new
 * scans. Kept in value-map/ in the tenant's folder: index.json (what the page shows) and one file per project (its
 * scans, and the results of each branch's last scan walked, as short hashes).
 */
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

import { readState, writeState } from './state-file.js';

const DAY = 86_400_000;
const SAFE = (k) => typeof k === 'string' && k !== '' && !['__proto__', 'constructor', 'prototype'].includes(k);
const text = (v, max = 300) => (v === null || v === undefined ? '' : String(v).trim().slice(0, max));
const hash = (s) => createHash('sha1').update(s).digest('base64url').slice(0, 12);
const monthOf = (iso) => String(iso ?? '').slice(0, 7);
const SEV = { CRITICAL: 'c', HIGH: 'h', MEDIUM: 'm', LOW: 'l', INFO: 'i' };
export const SEVERITY_OF = { c: 'CRITICAL', h: 'HIGH', m: 'MEDIUM', l: 'LOW', i: 'INFO' };

// ---------------------------------------------------------------------------
// Results: who a result is, and what it is like
// ---------------------------------------------------------------------------

/** The engine a result row comes from, as a scan names its engines. */
export function engineOfRow(row) {
  const t = text(row?.type, 60).toLowerCase();
  if (t === 'sast') return 'sast';
  if (t === 'sca' || t === 'sca-container' || t === 'sca-packages') return 'sca';
  if (t === 'kics' || t === 'iac') return 'kics';
  if (t.startsWith('container')) return 'containers';
  if (t.includes('secret')) return 'microengines';
  if (t.includes('scorecard')) return 'microengines';
  if (t.includes('api')) return 'apisec';
  return t || 'other';
}

const packageName = (id) => text(id, 300).replace(/[-@:/ ]v?\d[\w.+-]*$/, '');
const sinkFile = (row) => {
  const nodes = Array.isArray(row?.data?.nodes) ? row.data.nodes : [];
  return text(nodes.at(-1)?.fileName ?? row?.data?.filename ?? row?.data?.fileName ?? row?.data?.file, 300);
};

/** Who a result is: its engine and similarity id (with its package, for SCA): Checkmarx One's own identity for it. */
export function resultKey(row) {
  const engine = engineOfRow(row);
  const similarity = text(row?.similarityId ?? row?.similarityID, 200);
  if (!similarity) return '';
  const pkg = engine === 'sca' ? `|${text(row?.data?.packageIdentifier, 200)}` : '';
  return hash(`${engine}|${similarity}${pkg}`);
}

/**
 * What a result is like, for telling a fix from a change: the same rule in the same file (SAST: its sink's file;
 * KICS and the rest: the file it names), or the same vulnerability in the same package whatever its version (SCA).
 */
export function resultShape(row) {
  const engine = engineOfRow(row);
  const d = row?.data ?? {};
  if (engine === 'sca') return hash(`sca|${text(row?.vulnerabilityDetails?.cveName ?? row?.id ?? d.cveName, 120)}|${packageName(d.packageIdentifier ?? d.packageName)}`);
  if (engine === 'containers') return hash(`containers|${text(row?.vulnerabilityDetails?.cveName ?? row?.id, 120)}|${packageName(d.packageName ?? d.packageIdentifier)}|${text(d.imageName, 200)}`);
  return hash(`${engine}|${text(d.queryName ?? d.queryId ?? d.ruleName ?? d.ruleID ?? row?.id, 200)}|${sinkFile(row)}`);
}

/**
 * One scan's results, short: Map(key → { s: shape, e: engine, v: severity letter }). Rows that share one key (SAST
 * rows of one similarity group) are one result.
 */
export function resultsOfScan(rows) {
  const out = new Map();
  for (const row of rows ?? []) {
    const key = resultKey(row);
    if (!key || out.has(key)) continue;
    out.set(key, { s: resultShape(row), e: engineOfRow(row), v: SEV[text(row?.severity, 20).toUpperCase()] ?? 'i' });
  }
  return out;
}

/**
 * What changed from one scan of a branch to the next. `prev` and `cur`: Map(key → {s, e, v, d?}); `engines`: the
 * engines the newer scan ran (a result of an engine it did not run is carried over, never "fixed"); `everFixed`: the
 * keys fixed in code on this branch before. Returns the keys of each kind, and `next`: the branch's results now.
 */
export function compareScans(prev, cur, { engines = null, everFixed = new Set(), at = '' } = {}) {
  const ran = (engine) => !engines?.length || engines.includes(engine) || [...cur.values()].some((r) => r.e === engine);
  const next = new Map();
  for (const [key, r] of cur) next.set(key, { ...r, d: prev.get(key)?.d ?? at });
  const gone = [];
  for (const [key, r] of prev) {
    if (cur.has(key)) continue;
    if (!ran(r.e)) {
      next.set(key, r); // its engine did not run this time: still there, as far as anyone knows
      continue;
    }
    gone.push([key, r]);
  }
  const added = [...cur.keys()].filter((key) => !prev.has(key));
  const reoccurred = added.filter((key) => everFixed.has(key));
  // What is newly reported and like something gone: the same issue under a new identity.
  const likeNew = new Map();
  for (const key of added) {
    if (everFixed.has(key)) continue;
    const s = cur.get(key).s;
    if (!likeNew.has(s)) likeNew.set(s, []);
    likeNew.get(s).push(key);
  }
  const fixed = [];
  const changedAway = [];
  const replacements = new Set();
  for (const [key, r] of gone) {
    const twin = likeNew.get(r.s)?.shift();
    if (twin) {
      changedAway.push(key);
      replacements.add(twin);
      // The new identity keeps the age of the old one.
      next.get(twin).d = r.d ?? next.get(twin).d;
    } else {
      fixed.push(key);
    }
  }
  const reported = added.filter((key) => !everFixed.has(key) && !replacements.has(key));
  return { reported, fixed, changedAway, reoccurred, replaced: [...replacements], next, gone: new Map(gone) };
}

// ---------------------------------------------------------------------------
// People, bots and service accounts
// ---------------------------------------------------------------------------

const BOT_WORDS = /(\[bot\]|(^|[^a-z0-9])(bot|bots|robot|ci|cd|svc|build|builder|deploy|deployer|pipeline|pipelines|automation|automated|integration|scanner|system|service)([^a-z0-9]|$)|dependabot|renovate|github-actions|gitlab-ci|jenkins|azure-?pipelines|azure-?devops|teamcity|bamboo|circleci|travis|buildkite|codefresh|tekton|argocd|harness|octopus|spinnaker|service-?account|serviceaccount|no-?reply|donotreply|api-?(key|client|user|token)|checkmarx|cxone|ast-cli|cx-?flow)/i;

/**
 * Is this identity a bot, a pipeline or a service account rather than a person? From its username, email and
 * display name: [bot] suffixes, CI and build systems, service accounts (Checkmarx One's own "service-account-…" for an
 * API key's client), no-reply addresses, and names that are only an id (a client id or a UUID).
 */
export function isBot({ username = '', email = '', name = '' } = {}) {
  // An address by its name part only: a word in a domain (ci@… is a bot; jane@build.acme.com is not).
  const local = (v) => (v.includes('@') ? v.slice(0, v.lastIndexOf('@')).replace(/\+.*$/, '') : v);
  const all = [username, email, name].map((v) => local(text(v, 300))).filter(Boolean);
  if (!all.length) return false;
  if (all.some((v) => BOT_WORDS.test(v))) return true;
  const u = text(username, 300);
  // Only an id: a UUID or a long hex or digit string, with no email and no name.
  return !email && !name && /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{20,}|\d{6,})$/i.test(u);
}

/** An email address, as one person: lower case, without a "+tag" ("john+ci@acme.com" is john@acme.com). */
export function normalEmail(email) {
  const e = text(email, 300).toLowerCase();
  const at = e.lastIndexOf('@');
  if (at < 1 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return '';
  return `${e.slice(0, at).replace(/\+.*$/, '')}${e.slice(at)}`;
}

/**
 * People, one each: Checkmarx One users, scan initiators and the addresses CxMissionZero learned for usernames,
 * merged when they share an email (any case, without "+tags"), or a username is an email's name part or names an
 * address known for it. Bots and service accounts are kept apart.
 *
 * @param {object} o
 * @param {Array<{username, email, firstName, lastName, createdAt?}>} o.users  the tenant's Checkmarx One users
 * @param {Object<string, {first, last, scans, origins}>} o.initiators  scan initiators as scans name them
 * @param {(username: string) => string} [o.addressOf]  the email learned for a username (Settings → initiators)
 * @returns {{ people: Array, bots: Array }}
 */
export function mergePeople({ users = [], initiators = {}, addressOf = () => '' }) {
  const parent = new Map();
  const find = (x) => {
    while (parent.get(x) !== x) {
      parent.set(x, parent.get(parent.get(x)));
      x = parent.get(x);
    }
    return x;
  };
  const node = (x) => {
    if (!parent.has(x)) parent.set(x, x);
    return x;
  };
  const join = (a, b) => {
    const ra = find(node(a));
    const rb = find(node(b));
    if (ra !== rb) parent.set(rb, ra);
  };
  const facts = new Map(); // node → { names, emails, usernames, sources, first, last, scans, origins }
  const fact = (id) => {
    node(id);
    if (!facts.has(id)) facts.set(id, { names: new Set(), emails: new Set(), usernames: new Set(), sources: new Set(), first: null, last: null, scans: 0, origins: {} });
    return facts.get(id);
  };
  const earlier = (a, b) => (!a ? b : !b ? a : a < b ? a : b);
  const later = (a, b) => (!a ? b : !b ? a : a > b ? a : b);
  const localParts = new Map(); // email name part → email node

  const addIdentity = ({ username = '', email = '', name = '', source, first = null, last = null, scans = 0, origins = {} }) => {
    const mail = normalEmail(email) || normalEmail(username);
    const user = mail && normalEmail(username) ? '' : text(username, 200).toLowerCase();
    const id = mail ? `e:${mail}` : user ? `u:${user}` : '';
    if (!id) return;
    const f = fact(id);
    if (mail) {
      f.emails.add(mail);
      localParts.set(mail.split('@')[0], id);
    }
    if (user) f.usernames.add(user);
    if (name) f.names.add(text(name, 200));
    f.sources.add(source);
    f.first = earlier(f.first, first);
    f.last = later(f.last, last);
    f.scans += scans;
    for (const [o, n] of Object.entries(origins ?? {})) if (SAFE(o)) f.origins[o] = (f.origins[o] ?? 0) + n;
    if (mail && user) join(`e:${mail}`, fact(`u:${user}`) && `u:${user}`);
  };

  for (const u of users) {
    const name = [u.firstName, u.lastName].filter(Boolean).join(' ');
    addIdentity({ username: u.username, email: u.email, name, source: 'Checkmarx One user', first: u.createdAt ?? null });
    if (u.username && u.email) {
      const mail = normalEmail(u.email);
      const user = text(u.username, 200).toLowerCase();
      if (mail && user && !normalEmail(user)) join(`e:${mail}`, (fact(`u:${user}`), `u:${user}`));
    }
  }
  for (const [raw, i] of Object.entries(initiators)) {
    if (!SAFE(raw)) continue;
    const known = normalEmail(addressOf(raw));
    addIdentity({ username: raw, email: known, source: 'Scan initiator', first: i.first, last: i.last, scans: i.scans ?? 0, origins: i.origins });
  }
  // A username that is an email's name part is that person (jdoe and jdoe@acme.com).
  for (const id of [...parent.keys()]) {
    if (!id.startsWith('u:')) continue;
    const mailNode = localParts.get(id.slice(2));
    if (mailNode) join(mailNode, id);
  }

  const groups = new Map();
  for (const id of parent.keys()) {
    const root = find(id);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root).push(id);
  }
  const people = [];
  const bots = [];
  for (const ids of groups.values()) {
    const p = { names: new Set(), emails: new Set(), usernames: new Set(), sources: new Set(), first: null, last: null, scans: 0, origins: {} };
    for (const id of ids) {
      const f = facts.get(id);
      if (!f) continue;
      for (const k of ['names', 'emails', 'usernames', 'sources']) for (const v of f[k]) p[k].add(v);
      p.first = earlier(p.first, f.first);
      p.last = later(p.last, f.last);
      p.scans += f.scans;
      for (const [o, n] of Object.entries(f.origins)) p.origins[o] = (p.origins[o] ?? 0) + n;
    }
    const out = {
      name: [...p.names][0] ?? [...p.usernames][0] ?? [...p.emails][0] ?? '',
      emails: [...p.emails].sort(),
      usernames: [...p.usernames].sort(),
      sources: [...p.sources].sort(),
      first: p.first,
      last: p.last,
      scans: p.scans,
      origins: p.origins,
    };
    const bot = [...p.usernames, ...p.emails, ...p.names].some((v) => isBot({ username: v })) || isBot({ username: out.usernames[0], email: out.emails[0], name: out.name });
    (bot ? bots : people).push(out);
  }
  const order = (a, b) => (a.first ?? '9') < (b.first ?? '9') ? -1 : (a.first ?? '9') > (b.first ?? '9') ? 1 : a.name.localeCompare(b.name);
  return { people: people.sort(order), bots: bots.sort((a, b) => b.scans - a.scans || a.name.localeCompare(b.name)) };
}

/** Where a scan came from, as a short name: Checkmarx One's sourceOrigin, else its user agent, else how it was sent. */
export function originOfScan(scan) {
  const o = text(scan?.sourceOrigin, 80);
  if (o) return o;
  const ua = text(scan?.userAgent, 200).toLowerCase();
  const known = [['jenkins', 'Jenkins'], ['github', 'GitHub'], ['gitlab', 'GitLab'], ['azure', 'Azure DevOps'], ['bitbucket', 'Bitbucket'], ['teamcity', 'TeamCity'], ['bamboo', 'Bamboo'], ['circleci', 'CircleCI'], ['ast-cli', 'CLI'], ['cli', 'CLI'], ['vscode', 'IDE'], ['jetbrains', 'IDE'], ['intellij', 'IDE'], ['eclipse', 'IDE'], ['visual studio', 'IDE'], ['mozilla', 'Webapp']];
  for (const [needle, name] of known) if (ua.includes(needle)) return name;
  const type = text(scan?.sourceType ?? scan?.metadata?.type, 40);
  return type ? `${type[0].toUpperCase()}${type.slice(1)}` : 'Unknown';
}

const engineList = (scan) => (Array.isArray(scan?.engines) ? scan.engines.map((e) => text(e, 40).toLowerCase()).filter(Boolean) : []);
const statusOf = (scan) => {
  const s = text(scan?.status, 30).toLowerCase();
  return s === 'completed' ? 'Completed' : s === 'partial' ? 'Partial' : s === 'failed' ? 'Failed' : s === 'canceled' || s === 'cancelled' ? 'Canceled' : s ? 'Other' : 'Other';
};

// ---------------------------------------------------------------------------
// The store: the tenant's history, as far as it has been read
// ---------------------------------------------------------------------------

/** How fast Value Map reads: full (many at once, back to back) or gentle (two at once, a short round a minute). */
export const READING_SPEEDS = ['full', 'gentle'];
/** Value Map's requests to Checkmarx One in any 5 minutes, at most, unless an Admin sets another cap (0: none). */
export const REQUEST_CAP_DEFAULT = 5_000;
/** A cap an Admin may set: 0 (none), or 100 to 100,000 requests per 5 minutes. */
export const REQUEST_CAP_MIN = 100;
export const REQUEST_CAP_MAX = 100_000;
/** The cap given, if it is one an Admin may set; otherwise null. */
export function validCap(value) {
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
  if (!Number.isInteger(n)) return null;
  return n === 0 || (n >= REQUEST_CAP_MIN && n <= REQUEST_CAP_MAX) ? n : null;
}
const READING_LOG = 'reading.log';
const READING_LOG_OLD = 'reading.1.log';
const LOG_BYTES = 5 * 1024 * 1024;
/** Snapshots kept: about six weeks at one an hour (each is a few hundred bytes). */
const SNAPSHOTS_KEPT = 1000;
const SNAPSHOT_EVERY_MS = 3_600_000;
/**
 * How issues are counted. 2 (from MZ-01.01.34): each issue once, in its latest state. An issue is reported once, the
 * first time it is seen; fixed in code while it is gone (it leaves "fixed" if it comes back); reoccurred once, the
 * first time it comes back after a fix. So reported = open + fixed in code, on a branch and in a project. Every time an
 * issue comes back is still counted, apart ("returns"): many returns mean the scans do not report the same results.
 * A history read under 1 (every disappearance a fix, every return a reoccurrence) is read again from Checkmarx One.
 */
export const COUNTING = 2;
const newBranchState = () => ({ prev: {}, fixed: {}, away: {}, back: {}, walkedIds: [] });
/** The dashboard's figures a snapshot keeps (src/value-map.js valueMapView's `dashboard`). */
export const SNAPSHOT_FIGURES = ['reported', 'fixed', 'changedAway', 'reoccurred', 'open', 'avgFixDays', 'scans', 'failedScans', 'projects', 'activeProjects', 'dormantProjects', 'branches', 'integrations', 'people', 'bots'];
/** One dashboard's figures, for a snapshot. */
export const snapshotOf = (dashboard) => Object.fromEntries(SNAPSHOT_FIGURES.map((k) => [k, dashboard?.[k] ?? null]));

const emptyCounts = () => ({ reported: 0, fixed: 0, changedAway: 0, reoccurred: 0, fixDays: 0, fixCount: 0, returns: 0 });
const addCounts = (into, kind, n = 1) => {
  into[kind] = (into[kind] ?? 0) + n;
};

export class ValueMapStore {
  #dir;
  #index;
  #projects = new Map(); // id → loaded project file
  #dirtyIndex = false;
  #dirtyProjects = new Set();

  constructor({ dir = null } = {}) {
    this.#dir = dir;
    const raw = dir ? readState(path.join(dir, 'index.json'), { fallback: {}, holds: "Value Map's reading of the tenant's history (Labs)" }) : {};
    this.#index = {
      startedAt: raw.startedAt ?? null,
      projectsReadAt: raw.projectsReadAt ?? null,
      usersReadAt: raw.usersReadAt ?? null,
      users: Array.isArray(raw.users) ? raw.users : [],
      projects: raw.projects && typeof raw.projects === 'object' ? raw.projects : {},
      initiators: raw.initiators && typeof raw.initiators === 'object' ? raw.initiators : {},
      error: raw.error ?? '',
      lastWalkAt: raw.lastWalkAt ?? null,
      // How far the reading had got, about once a minute (its pace, and the time left).
      samples: Array.isArray(raw.samples) ? raw.samples.slice(-200) : [],
      // The figures, timestamped, each time the whole history had been read: { at, walked, scans, primary, all, usage }.
      snapshots: Array.isArray(raw.snapshots) ? raw.snapshots.slice(-SNAPSHOTS_KEPT) : [],
      // Scans whose results Checkmarx One would not give after three tries: counted as read, kept apart, the last few named.
      setAside: raw.setAside && typeof raw.setAside === 'object' ? raw.setAside : { count: 0, last: [] },
      // An Admin's hand on the reading: paused (nothing read from Checkmarx One), and how fast (full or gentle).
      control: raw.control && typeof raw.control === 'object' ? { paused: raw.control.paused === true, speed: READING_SPEEDS.includes(raw.control.speed) ? raw.control.speed : 'full', cap: validCap(raw.control.cap) ?? REQUEST_CAP_DEFAULT, by: String(raw.control.by ?? ''), at: raw.control.at ?? null } : { paused: false, speed: 'full', cap: REQUEST_CAP_DEFAULT, by: '', at: null },
      // Lines of code of each project's last primary-branch scan: { [projectId]: { scanId, loc, at } }.
      loc: raw.loc && typeof raw.loc === 'object' ? raw.loc : {},
      locReadAt: raw.locReadAt ?? null,
      // Commit authors of the repositories scanned (src/contributors.js): one per author and repository.
      contributors: raw.contributors && typeof raw.contributors === 'object' ? raw.contributors : null,
      // What the licence allows (an Admin's figures): contributing developers, lines of code per developer.
      licence: raw.licence && typeof raw.licence === 'object' ? raw.licence : { licensed: 0, locPerDeveloper: 15_000_000, by: '', at: null },
      counting: raw.counting ?? null,
      recountedAt: raw.recountedAt ?? null,
    };
    if (this.#index.counting !== COUNTING) this.#recount();
  }

  /**
   * Counted the old way (or never counted): every scan's results are read again from Checkmarx One and counted each
   * issue once. The lists of projects and scans, the users, lines of code and contributors are kept; each project's
   * own file drops its old counts when it is next opened.
   */
  #recount(now = new Date()) {
    const idx = this.#index;
    const read = Object.values(idx.projects).some((m) => Object.values(m.branches ?? {}).some((b) => b.walked > 0));
    for (const meta of Object.values(idx.projects)) {
      meta.months = {};
      meta.totals = emptyCounts();
      for (const b of Object.values(meta.branches ?? {})) Object.assign(b, { walked: 0, walkedTo: null, open: 0, openBy: {}, totals: emptyCounts(), months: {} });
    }
    idx.setAside = { count: 0, last: [] };
    idx.samples = [];
    idx.counting = COUNTING;
    if (read) {
      idx.recountedAt = now.toISOString();
      this.log('counting again', { counting: COUNTING, why: 'each issue counted once: the history is read again from Checkmarx One' });
    }
    this.#dirtyIndex = true;
  }

  /** When the history began to be read again to count each issue once (null: it never had to be). */
  get recountedAt() {
    return this.#index.recountedAt;
  }

  /** Lines of code read for projects' last primary-branch scans. */
  setLoc(entries, now = new Date()) {
    for (const [projectId, v] of Object.entries(entries)) if (SAFE(projectId)) this.#index.loc[projectId] = v;
    this.#index.locReadAt = now.toISOString();
    this.#dirtyIndex = true;
  }

  /** Commit authors read from the git hosts: [{ email, name, login, at, repo, commits }], and what could not be read. */
  setContributors({ authors, repos, unread, errors }, now = new Date()) {
    this.#index.contributors = { readAt: now.toISOString(), authors, repos, unread, errors: errors.slice(0, 20) };
    this.#dirtyIndex = true;
  }

  setLicence({ licensed, locPerDeveloper, bots = [] }, by = '', now = new Date()) {
    // More bots, by name patterns ("svc-*", "*jenkins*"): an Admin's, as cloc-fusion's configuration has them.
    const patterns = (Array.isArray(bots) ? bots : String(bots ?? '').split(/[\n,]+/)).map((b) => text(b, 80)).filter((b) => b && /^[\w.@+*?[\]-]+$/.test(b)).slice(0, 50);
    this.#index.licence = { licensed: Math.max(0, Math.round(Number(licensed) || 0)), locPerDeveloper: Math.max(1, Math.round(Number(locPerDeveloper) || 15_000_000)), bots: [...new Set(patterns)], by, at: now.toISOString() };
    this.#dirtyIndex = true;
  }

  get started() {
    return Boolean(this.#index.startedAt);
  }

  /** Paused or not, and how fast: an Admin's choice, kept across restarts. */
  get control() {
    const c = this.#index.control ?? { paused: false, speed: 'full', by: '', at: null };
    return { ...c, cap: validCap(c.cap) ?? REQUEST_CAP_DEFAULT };
  }

  /**
   * Pause or resume the reading, change its speed ('full' or 'gentle'), or the cap on requests to Checkmarx One per 5
   * minutes (0: none). Returns the control as it is now.
   */
  setControl({ paused, speed, cap } = {}, by = '', now = new Date()) {
    const c = this.control;
    const next = {
      paused: typeof paused === 'boolean' ? paused : c.paused,
      speed: READING_SPEEDS.includes(speed) ? speed : c.speed,
      cap: validCap(cap) ?? c.cap,
      by,
      at: now.toISOString(),
    };
    this.#index.control = next;
    this.#dirtyIndex = true;
    const event = next.paused !== c.paused ? (next.paused ? 'reading paused' : 'reading resumed') : next.cap !== c.cap ? 'request cap' : 'reading speed';
    this.log(event, { speed: next.speed, cap: next.cap, by });
    return next;
  }

  /** Start reading the tenant's history (the first time someone opens Value Map). */
  start(now = new Date()) {
    if (this.#index.startedAt) return;
    this.#index.startedAt = now.toISOString();
    this.#dirtyIndex = true;
    this.flush();
  }

  get index() {
    return this.#index;
  }

  setError(message) {
    if (this.#index.error === message) return;
    this.#index.error = message;
    this.#dirtyIndex = true;
  }

  /** The tenant's projects, as Checkmarx One lists them now (removed ones are kept, marked). */
  setProjects(list, now = new Date()) {
    const seen = new Set();
    for (const p of list) {
      if (!SAFE(p.id)) continue;
      seen.add(p.id);
      const known = (this.#index.projects[p.id] ??= { branches: {}, scansReadAt: null, scansReadTo: null, scanCount: 0, months: {}, totals: emptyCounts() });
      Object.assign(known, { name: text(p.name, 300) || p.id, createdAt: p.createdAt ?? known.createdAt ?? null, repoUrl: text(p.repoUrl, 500), mainBranch: text(p.mainBranch, 200), removed: false });
    }
    for (const [id, p] of Object.entries(this.#index.projects)) if (!seen.has(id)) p.removed = true;
    this.#index.projectsReadAt = now.toISOString();
    this.#dirtyIndex = true;
  }

  setUsers(users, now = new Date()) {
    this.#index.users = users.map((u) => ({ username: text(u.username, 200), email: text(u.email, 300), firstName: text(u.firstName, 120), lastName: text(u.lastName, 120), createdAt: u.createdAt ?? null }));
    this.#index.usersReadAt = now.toISOString();
    this.#dirtyIndex = true;
  }

  #file(id) {
    return path.join(this.#dir, 'projects', `${hash(id)}.json`);
  }

  /** A project's own file: its scans, and each branch's results as of the last scan walked. */
  project(id) {
    let p = this.#projects.get(id);
    if (!p) {
      const raw = this.#dir ? readState(this.#file(id), { fallback: {} }) : {};
      // Counted the old way: its scans are kept, its counts are dropped (the history is read again).
      const current = raw.counting === COUNTING;
      p = {
        scans: Array.isArray(raw.scans) ? raw.scans : [],
        branches: current && raw.branches && typeof raw.branches === 'object' ? raw.branches : {},
        // Each issue of the project, once: [state, month, days] (o open, f fixed in code, a changed away).
        issues: current && raw.issues && typeof raw.issues === 'object' ? raw.issues : {},
        back: current && raw.back && typeof raw.back === 'object' ? raw.back : {},
      };
      if (!current && raw.scans) this.#dirtyProjects.add(id);
      this.#projects.set(id, p);
    }
    return p;
  }

  /** New scans of a project (any status, any branch), as Checkmarx One lists them; those known already are skipped. */
  addScans(projectId, scans, now = new Date()) {
    const meta = this.#index.projects[projectId];
    if (!meta) return 0;
    const p = this.project(projectId);
    const known = new Set(p.scans.map((s) => s.id));
    let added = 0;
    for (const scan of scans) {
      const id = text(scan?.id, 120);
      if (!id || known.has(id)) continue;
      known.add(id);
      const s = {
        id,
        b: text(scan.branch, 200),
        at: scan.createdAt ?? scan.updatedAt ?? null,
        st: statusOf(scan),
        en: engineList(scan),
        o: originOfScan(scan),
        by: text(scan.initiator, 200),
      };
      p.scans.push(s);
      added += 1;
      const b = (meta.branches[s.b] ??= { scans: 0, completed: 0, first: null, last: null, walked: 0, walkedTo: null, open: 0, openBy: {}, totals: emptyCounts(), months: {} });
      b.scans += 1;
      if (s.st === 'Completed' || s.st === 'Partial') b.completed += 1;
      if (s.at && (!b.first || s.at < b.first)) b.first = s.at;
      if (s.at && (!b.last || s.at > b.last)) b.last = s.at;
      meta.scanCount = (meta.scanCount ?? 0) + 1;
      if (s.at && (!meta.scansReadTo || s.at > meta.scansReadTo)) meta.scansReadTo = s.at;
      if (s.by && SAFE(s.by)) {
        const i = (this.#index.initiators[s.by] ??= { first: null, last: null, scans: 0, origins: {} });
        i.scans += 1;
        if (s.at && (!i.first || s.at < i.first)) i.first = s.at;
        if (s.at && (!i.last || s.at > i.last)) i.last = s.at;
        if (SAFE(s.o)) i.origins[s.o] = (i.origins[s.o] ?? 0) + 1;
      }
    }
    p.scans.sort((a, b) => String(a.at).localeCompare(String(b.at)));
    meta.scansReadAt = now.toISOString();
    this.#dirtyIndex = true;
    if (added) this.#dirtyProjects.add(projectId);
    return added;
  }

  /** The branch Value Map follows first in a project: Checkmarx One's main branch, else main or master, else its busiest. */
  primaryOf(projectId) {
    const meta = this.#index.projects[projectId];
    if (!meta) return '';
    const names = Object.keys(meta.branches);
    if (meta.mainBranch && names.includes(meta.mainBranch)) return meta.mainBranch;
    for (const b of ['main', 'master']) if (names.includes(b)) return b;
    return names.sort((a, b) => meta.branches[b].completed - meta.branches[a].completed || a.localeCompare(b))[0] ?? '';
  }

  /**
   * The next scan to read the results of: the oldest scan not walked yet on a primary branch, any project; then on
   * other branches. Null when every completed scan has been walked.
   */
  nextScan() {
    return this.nextScans(1)[0] ?? null;
  }

  /**
   * The next scans to read, at most `n`, each on a different branch (a branch's scans are read one after another,
   * oldest first; different branches do not depend on each other, so they are read at once). Primary branches come
   * first, then the oldest. `busy`: branches being read now ("projectId\u0000branch"), left out.
   */
  nextScans(n = 1, { busy = null } = {}) {
    const found = [];
    for (const [projectId, meta] of Object.entries(this.#index.projects)) {
      if (meta.removed) continue;
      const primary = this.primaryOf(projectId);
      let p = null;
      for (const [branch, b] of Object.entries(meta.branches)) {
        if (b.walked >= b.completed) continue;
        if (busy?.has(`${projectId}\u0000${branch}`)) continue;
        p ??= this.project(projectId);
        const walked = p.branches[branch]?.walkedIds ?? [];
        const scan = p.scans.find((s) => s.b === branch && (s.st === 'Completed' || s.st === 'Partial') && (!b.walkedTo || s.at > b.walkedTo) && !walked.includes(s.id));
        if (!scan) {
          b.walked = b.completed; // nothing left that can be read (no dates): counted as read
          continue;
        }
        found.push({ projectId, branch, scan, rank: branch === primary ? 0 : 1 });
      }
    }
    return found.sort((a, b) => a.rank - b.rank || String(a.scan.at).localeCompare(String(b.scan.at))).slice(0, n);
  }

  /**
   * One scan's results, compared with the branch's last scan walked: each issue once, in its latest state (COUNTING).
   * On the branch: reported the first time it is seen; fixed in code while it is gone, in the month it went; changed
   * away while another took its place; reoccurred once, the first time it came back after a fix. Coming back takes it
   * out of "fixed" again (and its days to fix). In the project, each issue once whatever branch reports it: open while
   * any branch reports it, else fixed in code (or changed away) as the branch that last closed it says.
   */
  walk(projectId, branch, scan, rows) {
    const meta = this.#index.projects[projectId];
    const p = this.project(projectId);
    const b = meta.branches[branch];
    const state = (p.branches[branch] ??= newBranchState());
    for (const k of ['fixed', 'away', 'back']) state[k] ??= {};
    const prev = new Map(Object.entries(state.prev));
    const cur = resultsOfScan(rows);
    const closed = new Set([...Object.keys(state.fixed), ...Object.keys(state.away)]);
    const first = !b.walkedTo;
    const diff = first ? { reported: [...cur.keys()], fixed: [], changedAway: [], reoccurred: [], replaced: [], next: new Map([...cur].map(([k, r]) => [k, { ...r, d: scan.at }])) } : compareScans(prev, cur, { engines: scan.en, everFixed: closed, at: scan.at });
    const month = monthOf(scan.at);
    const primary = branch === this.primaryOf(projectId);
    const bump = (into, m, kind, n) => {
      if (!n) return;
      addCounts(into.totals, kind, n);
      addCounts((into.months[m] ??= emptyCounts()), kind, n);
    };
    // The branch. Each identity Checkmarx One gives an issue (its similarity ID) is reported once: one that took the
    // place of another (changed away) is reported under its new identity, so reported = open + fixed + changed away.
    bump(b, month, 'reported', diff.reported.length + (diff.replaced?.length ?? 0));
    const fromFix = []; // came back after a fix in this scan (not after being changed away)
    for (const k of diff.reoccurred) {
      if (state.fixed[k]) {
        fromFix.push(k);
        const [m, d, found] = state.fixed[k];
        // Back: its age runs from when it was first found, not from its return.
        if (found && diff.next.has(k)) diff.next.get(k).d = found;
        bump(b, m, 'fixed', -1);
        b.totals.fixDays -= d;
        b.totals.fixCount -= 1;
        delete state.fixed[k];
        b.totals.returns += 1;
        if (!state.back[k]) {
          state.back[k] = 1;
          bump(b, month, 'reoccurred', 1);
        }
      } else if (state.away[k]) {
        bump(b, state.away[k], 'changedAway', -1);
        delete state.away[k];
      }
    }
    for (const k of diff.fixed) {
      const d = Math.max(0, Math.round(((Date.parse(scan.at) - Date.parse(prev.get(k)?.d ?? scan.at)) / DAY) * 10) / 10) || 0;
      state.fixed[k] = [month, d, prev.get(k)?.d ?? scan.at]; // the month, its days to fix, when it was first found
      bump(b, month, 'fixed', 1);
      b.totals.fixDays += d;
      b.totals.fixCount += 1;
    }
    for (const k of diff.changedAway) {
      state.away[k] = month;
      bump(b, month, 'changedAway', 1);
    }
    state.prev = Object.fromEntries(diff.next);
    // The project: each issue touched now, its state again from every branch.
    const twins = new Set(diff.replaced ?? []);
    const branchStates = Object.values(p.branches);
    const projectState = (k) => {
      if (branchStates.some((s) => s.prev && Object.hasOwn(s.prev, k))) return ['o', month, 0];
      let best = null;
      for (const s of branchStates) {
        const f = s.fixed?.[k];
        if (f && (!best || best[0] !== 'f' || f[0] > best[1])) best = ['f', f[0], f[1]];
        const a = s.away?.[k];
        if (a && !best) best = ['a', a, 0];
      }
      return best;
    };
    const touched = new Set([...diff.reported, ...diff.fixed, ...diff.changedAway, ...diff.reoccurred, ...twins]);
    for (const k of touched) {
      const was = p.issues[k] ?? null;
      const now = projectState(k);
      if (!was) bump(meta, month, 'reported', 1);
      if (was?.[0] === 'f') {
        bump(meta, was[1], 'fixed', -1);
        meta.totals.fixDays -= was[2];
        meta.totals.fixCount -= 1;
      } else if (was?.[0] === 'a') bump(meta, was[1], 'changedAway', -1);
      if (now?.[0] === 'f') {
        bump(meta, now[1], 'fixed', 1);
        meta.totals.fixDays += now[2];
        meta.totals.fixCount += 1;
      } else if (now?.[0] === 'a') bump(meta, now[1], 'changedAway', 1);
      if (now) p.issues[k] = now;
      else delete p.issues[k];
    }
    for (const k of fromFix) {
      if (primary) meta.totals.returns += 1;
      if (!p.back[k]) {
        p.back[k] = 1;
        bump(meta, month, 'reoccurred', 1);
      }
    }
    state.walkedIds = [...(state.walkedIds ?? []), scan.id].slice(-20);
    b.walked += 1;
    b.walkedTo = scan.at;
    b.open = diff.next.size;
    b.openBy = {};
    for (const r of diff.next.values()) b.openBy[r.v] = (b.openBy[r.v] ?? 0) + 1;
    this.#index.lastWalkAt = new Date().toISOString();
    this.#dirtyIndex = true;
    this.#dirtyProjects.add(projectId);
    return diff;
  }

  /** A scan whose results cannot be read (removed from Checkmarx One): counted as read, nothing changes. */
  skip(projectId, branch, scan) {
    const b = this.#index.projects[projectId]?.branches?.[branch];
    if (!b) return;
    const state = (this.project(projectId).branches[branch] ??= newBranchState());
    state.walkedIds = [...state.walkedIds, scan.id].slice(-20);
    b.walked += 1;
    this.#dirtyIndex = true;
    this.#dirtyProjects.add(projectId);
  }

  /**
   * The reading log, for tracing what was read and when: one JSON line per event (a scan read, a failure, a scan set
   * aside, a round, a snapshot), in value-map/reading.log. Over 5 MB it moves to reading.1.log, the one before goes.
   */
  log(event, fields = {}) {
    if (!this.#dir) return;
    try {
      fs.mkdirSync(this.#dir, { recursive: true, mode: 0o700 });
      const file = path.join(this.#dir, READING_LOG);
      if ((fs.statSync(file, { throwIfNoEntry: false })?.size ?? 0) > LOG_BYTES) fs.renameSync(file, path.join(this.#dir, READING_LOG_OLD));
      fs.appendFileSync(file, `${JSON.stringify({ at: new Date().toISOString(), event, ...fields })}\n`, { mode: 0o600 });
    } catch (error) {
      console.warn(`[value map] could not write its log: ${error.message}`);
    }
  }

  /** The reading log, oldest first (the earlier file, then the current one): text, one JSON line per event. */
  readLog() {
    if (!this.#dir) return '';
    return [READING_LOG_OLD, READING_LOG].map((f) => {
      try {
        return fs.readFileSync(path.join(this.#dir, f), 'utf8');
      } catch {
        return '';
      }
    }).join('');
  }

  /** The figures kept each time the history had been read, oldest first. */
  get snapshots() {
    return this.#index.snapshots ?? [];
  }

  /**
   * Keep the figures as they are now, with the time: the first once the whole history has been read, then after
   * a later reading that changed something, at most one an hour. Returns the snapshot kept, or null.
   * `take()`: works the figures out ({ primary, all, usage }); called only when a snapshot is due.
   */
  snapshotIfDue(take, now = Date.now()) {
    const p = this.progress();
    if (!p.scans || p.walked < p.scans) return null;
    const list = (this.#index.snapshots ??= []);
    const last = list.filter((x) => x.counting === COUNTING).at(-1); // one counted the old way is no measure of change
    const projects = Object.values(this.#index.projects).filter((m) => !m.removed).length;
    const changed = !last || last.walked !== p.walked || last.scans !== p.scans || last.projects !== projects;
    if (last && (!changed || now - Date.parse(last.at) < SNAPSHOT_EVERY_MS)) return null;
    const snap = { at: new Date(now).toISOString(), counting: COUNTING, walked: p.walked, scans: p.scans, projects, ...take() };
    list.push(snap);
    this.log('snapshot kept', { walked: snap.walked, scans: snap.scans, projects: snap.projects, reported: snap.primary?.reported ?? null, fixed: snap.primary?.fixed ?? null, open: snap.primary?.open ?? null });
    if (list.length > SNAPSHOTS_KEPT) list.splice(0, list.length - SNAPSHOTS_KEPT);
    this.#dirtyIndex = true;
    return snap;
  }

  /**
   * A scan whose results could not be read (Checkmarx One no longer has it, or failed on it three times): it counts
   * as read, so its branch moves on, and it is counted and named apart.
   */
  setAside(projectId, branch, scan, reason) {
    this.skip(projectId, branch, scan);
    const a = (this.#index.setAside ??= { count: 0, last: [] });
    a.count += 1;
    a.last = [{ project: this.#index.projects[projectId]?.name ?? projectId, branch, scanId: scan.id, scanAt: scan.at ?? null, reason: String(reason).slice(0, 200), at: new Date().toISOString() }, ...(a.last ?? [])].slice(0, 10);
    this.log('scan set aside', { project: a.last[0].project, projectId, branch, scanId: scan.id, scanAt: scan.at ?? null, reason: a.last[0].reason });
    this.#dirtyIndex = true;
  }

  /** How far the reading has got: completed scans walked of all, primary branches apart. */
  progress() {
    const out = { scans: 0, walked: 0, primaryScans: 0, primaryWalked: 0 };
    for (const [id, meta] of Object.entries(this.#index.projects)) {
      if (meta.removed) continue;
      const primary = this.primaryOf(id);
      for (const [name, b] of Object.entries(meta.branches)) {
        out.scans += b.completed;
        out.walked += Math.min(b.walked, b.completed);
        if (name === primary) {
          out.primaryScans += b.completed;
          out.primaryWalked += Math.min(b.walked, b.completed);
        }
      }
    }
    return out;
  }

  /** A sample of how far the reading has got, at most one every 20 seconds: the pace, and so the time left. */
  sample(now = Date.now()) {
    const samples = (this.#index.samples ??= []);
    const last = samples.at(-1);
    if (last && now - last.at < 20_000) return;
    const listed = Object.values(this.#index.projects).filter((m) => !m.removed && m.scansReadAt).length;
    samples.push({ at: now, walked: this.progress().walked, listed });
    if (samples.length > 200) samples.splice(0, samples.length - 200);
    this.#dirtyIndex = true;
  }

  /**
   * Where the reading stands, step by step, with its pace over the last half hour and the time left at that pace.
   * `activity`: what is being read right now ({ text, at }), from the reader.
   */
  progressDetail({ now = Date.now(), activity = null, lastTickAt = null, since = 0 } = {}) {
    const idx = this.#index;
    const p = this.progress();
    const live = Object.entries(idx.projects).filter(([, m]) => !m.removed);
    const listed = live.filter(([, m]) => m.scansReadAt).length;
    // Scans not listed yet: as many, on average, as the projects listed so far have.
    const perProject = listed ? p.scans / listed : 0;
    const unlistedScans = Math.round(perProject * (live.length - listed));
    // The pace of the last half hour, since this server started (a restart or an update must not drag it down).
    const recent = (idx.samples ?? []).filter((x) => now - x.at <= 30 * 60_000 && x.at >= since);
    const first = recent[0];
    const last = recent.at(-1);
    const minutes = first && last ? (last.at - first.at) / 60_000 : 0;
    const scansPerMinute = minutes >= 0.75 ? Math.max(0, (last.walked - first.walked) / minutes) : null;
    const projectsPerMinute = minutes >= 0.75 ? Math.max(0, (last.listed - first.listed) / minutes) : null;
    const leftScans = Math.max(0, p.scans - p.walked) + unlistedScans;
    const leftProjects = live.length - listed;
    const eta = (left, rate) => (!left ? 0 : rate > 0 ? Math.ceil(left / rate) : null);
    const listingMinutes = eta(leftProjects, projectsPerMinute);
    const resultsMinutes = eta(leftScans, scansPerMinute);
    const etaMinutes = listingMinutes === null || resultsMinutes === null ? null : Math.max(listingMinutes, resultsMinutes);
    const c = idx.contributors;
    const steps = [
      { id: 'projects', label: 'Projects', done: Boolean(idx.projectsReadAt), count: live.length, at: idx.projectsReadAt },
      { id: 'scans', label: 'Scan lists', done: live.length > 0 && listed >= live.length, count: listed, of: live.length },
      { id: 'results', label: 'Scan results', done: listed >= live.length && p.scans > 0 && p.walked >= p.scans, count: p.walked, of: p.scans + unlistedScans, estimated: unlistedScans > 0, primary: { count: p.primaryWalked, of: p.primaryScans } },
      { id: 'users', label: 'Users', done: Boolean(idx.usersReadAt), count: idx.users.length, at: idx.usersReadAt },
      { id: 'loc', label: 'Lines of code', done: Boolean(idx.locReadAt), count: Object.keys(idx.loc).length, at: idx.locReadAt },
      { id: 'contributors', label: 'Contributors', done: Boolean(c?.readAt), count: c ? Math.max(0, (c.repos ?? 0) - (c.unread ?? 0)) : 0, of: c?.repos ?? null, at: c?.readAt ?? null },
    ];
    // One figure for the whole: listing scans is a fifth, reading their results three quarters, the rest the last part.
    const part = (count, of) => (of ? Math.min(1, count / of) : 0);
    const others = steps.filter((x) => ['users', 'loc', 'contributors'].includes(x.id) && x.done).length / 3;
    const percent = Math.round((part(listed, live.length) * 0.2 + part(p.walked, p.scans + unlistedScans) * 0.75 + others * 0.05) * 1000) / 10;
    const done = steps.every((x) => x.done);
    return { steps, percent: done ? 100 : Math.min(99.9, percent), done, scansPerMinute: scansPerMinute === null ? null : Math.round(scansPerMinute * 10) / 10, projectsPerMinute: projectsPerMinute === null ? null : Math.round(projectsPerMinute * 10) / 10, etaMinutes, leftScans, leftProjects, activity, lastTickAt, startedAt: idx.startedAt, lastWalkAt: idx.lastWalkAt, setAside: idx.setAside ?? { count: 0, last: [] } };
  }

  /** Every scan known, for the dashboard (minimal records). */
  *allScans() {
    for (const [id, meta] of Object.entries(this.#index.projects)) {
      for (const s of this.project(id).scans) yield { ...s, projectId: id, removed: Boolean(meta.removed) };
    }
  }

  flush() {
    if (!this.#dir) return;
    try {
      if (this.#dirtyProjects.size) fs.mkdirSync(path.join(this.#dir, 'projects'), { recursive: true, mode: 0o700 });
      for (const id of this.#dirtyProjects) {
        const p = this.#projects.get(id);
        if (p) writeState(this.#file(id), { counting: COUNTING, scans: p.scans, branches: p.branches, issues: p.issues, back: p.back });
      }
      this.#dirtyProjects.clear();
      if (this.#dirtyIndex) {
        fs.mkdirSync(this.#dir, { recursive: true, mode: 0o700 });
        writeState(path.join(this.#dir, 'index.json'), this.#index);
        this.#dirtyIndex = false;
      }
    } catch (error) {
      console.warn(`[value map] could not save: ${error.message}`);
    }
  }
}

// ---------------------------------------------------------------------------
// The page: everything at once, for a period and a choice of branches
// ---------------------------------------------------------------------------

const sumCounts = (list) => list.reduce((acc, c) => {
  for (const k of Object.keys(emptyCounts())) acc[k] += c?.[k] ?? 0;
  return acc;
}, emptyCounts());
const pct = (n, d) => (d ? Math.round((n / d) * 1000) / 10 : null);

/**
 * What Value Map shows, for `since` (ISO, or null: since the first scan) and `branches` ('primary', 'all').
 * `people`: mergePeople's answer. `ai`: the Impact page's figures since the first reading (or null).
 */
export function valueMapView(store, { since = null, branches = 'primary', people = { people: [], bots: [] }, ai = null, now = new Date() } = {}) {
  const idx = store.index;
  const inRange = (month) => !since || month >= monthOf(since);
  const recent = new Date(now.getTime() - 30 * DAY).toISOString();
  const dormantSince = new Date(now.getTime() - 90 * DAY).toISOString();
  const months = new Map();
  const monthRow = (m) => {
    if (!months.has(m)) months.set(m, { month: m, ...emptyCounts(), scans: 0, failed: 0, origins: {} });
    return months.get(m);
  };
  const projects = [];
  let open = 0;
  const openBy = {};
  const totals = emptyCounts();
  for (const [id, meta] of Object.entries(idx.projects)) {
    const primary = store.primaryOf(id);
    const list = branches === 'all' ? Object.entries(meta.branches) : Object.entries(meta.branches).filter(([b]) => b === primary);
    // The lifecycle: one issue once per project (all branches), or the primary branch's own.
    const monthly = branches === 'all' ? meta.months : meta.branches[primary]?.months ?? {};
    const own = emptyCounts();
    for (const [m, c] of Object.entries(monthly)) {
      if (!inRange(m)) continue;
      const row = monthRow(m);
      for (const k of Object.keys(emptyCounts())) {
        row[k] += c[k] ?? 0;
        own[k] += c[k] ?? 0;
      }
    }
    // Days to fix: each issue once in the project (all branches), or the primary branch's own.
    const fixFrom = branches === 'all' ? meta.totals : meta.branches[primary]?.totals;
    own.fixDays = fixFrom?.fixDays ?? 0;
    own.fixCount = fixFrom?.fixCount ?? 0;
    // How many times issues came back (every time, not once each): many mean the scans do not report the same results.
    own.returns = fixFrom?.returns ?? 0;
    for (const k of Object.keys(emptyCounts())) totals[k] += own[k];
    const pb = meta.branches[primary];
    if (!meta.removed && pb) {
      open += pb.open;
      for (const [v, n] of Object.entries(pb.openBy ?? {})) openBy[v] = (openBy[v] ?? 0) + n;
    }
    const last = Object.values(meta.branches).reduce((t, b) => (b.last && b.last > (t ?? '') ? b.last : t), null);
    projects.push({
      projectId: id,
      name: meta.name,
      removed: Boolean(meta.removed),
      createdAt: meta.createdAt,
      repo: Boolean(meta.repoUrl),
      primary,
      scans: Object.values(meta.branches).reduce((n, b) => n + b.scans, 0),
      lastScan: last,
      active: Boolean(last && last >= recent),
      dormant: !last || last < dormantSince,
      ...own,
      avgFixDays: own.fixCount ? Math.round((own.fixDays / own.fixCount) * 10) / 10 : null,
      open: pb?.open ?? 0,
      openBy: pb?.openBy ?? {},
      branches: list.map(([name, b]) => ({ name, primary: name === primary, scans: b.scans, completed: b.completed, walked: Math.min(b.walked, b.completed), first: b.first, last: b.last, open: b.open, ...sumCounts(Object.entries(b.months).filter(([m]) => inRange(m)).map(([, c]) => c)) })).sort((a, b) => Number(b.primary) - Number(a.primary) || (b.last ?? '').localeCompare(a.last ?? '')),
    });
  }

  // Scans: by month, status, engine and where they came from.
  const byStatus = {};
  const byEngine = {};
  const byOrigin = {};
  const branchesSeen = new Set();
  let scans = 0;
  for (const s of store.allScans()) {
    const m = monthOf(s.at);
    if (!inRange(m)) continue;
    scans += 1;
    byStatus[s.st] = (byStatus[s.st] ?? 0) + 1;
    for (const e of s.en ?? []) if (SAFE(e)) byEngine[e] = (byEngine[e] ?? 0) + 1;
    const o = SAFE(s.o) ? s.o : 'Unknown';
    const oo = (byOrigin[o] ??= { origin: o, scans: 0, projects: new Set(), first: null, last: null, bots: 0 });
    oo.scans += 1;
    oo.projects.add(s.projectId);
    if (s.at && (!oo.first || s.at < oo.first)) oo.first = s.at;
    if (s.at && (!oo.last || s.at > oo.last)) oo.last = s.at;
    if (s.by && isBot({ username: s.by })) oo.bots += 1;
    branchesSeen.add(`${s.projectId}\u0000${s.b}`);
    if (m) {
      const row = monthRow(m);
      row.scans += 1;
      if (s.st === 'Failed') row.failed += 1;
      row.origins[o] = (row.origins[o] ?? 0) + 1;
    }
  }
  const integrations = Object.values(byOrigin).map((o) => ({ ...o, projects: o.projects.size })).sort((a, b) => b.scans - a.scans);
  const live = projects.filter((p) => !p.removed);
  const inPeriod = (p) => !since || (p.first ?? '') >= since;
  const progress = store.progress();
  const reported = totals.reported;
  return {
    startedAt: idx.startedAt,
    projectsReadAt: idx.projectsReadAt,
    lastWalkAt: idx.lastWalkAt,
    error: idx.error,
    counting: COUNTING,
    recountedAt: idx.recountedAt ?? null,
    since,
    branches,
    progress: { ...progress, done: progress.scans > 0 && progress.walked >= progress.scans, primaryDone: progress.primaryScans > 0 && progress.primaryWalked >= progress.primaryScans },
    dashboard: {
      reported,
      fixed: totals.fixed,
      fixedShare: pct(totals.fixed, reported),
      changedAway: totals.changedAway,
      changedAwayShare: pct(totals.changedAway, totals.fixed + totals.changedAway),
      reoccurred: totals.reoccurred,
      // Each issue once: a share of the issues reported (fixed in code no longer counts those that came back).
      reoccurredShare: pct(totals.reoccurred, reported),
      returns: totals.returns,
      returnsTop: projects.filter((p) => p.returns > 0).sort((a, b) => b.returns - a.returns).slice(0, 3).map((p) => ({ name: p.name, returns: p.returns, reported: p.reported })),
      open,
      openBy: Object.fromEntries(Object.entries(openBy).map(([v, n]) => [SEVERITY_OF[v] ?? 'INFO', n])),
      avgFixDays: totals.fixCount ? Math.round((totals.fixDays / totals.fixCount) * 10) / 10 : null,
      scans,
      failedScans: byStatus.Failed ?? 0,
      projects: live.length,
      activeProjects: live.filter((p) => p.active).length,
      dormantProjects: live.filter((p) => p.dormant).length,
      repoProjects: live.filter((p) => p.repo).length,
      branches: branchesSeen.size,
      integrations: integrations.length,
      topIntegration: integrations[0]?.origin ?? null,
      people: people.people.length,
      peopleThisMonth: people.people.filter((p) => monthOf(p.first) === monthOf(now.toISOString())).length,
      bots: people.bots.length,
      botScans: people.bots.reduce((n, b) => n + b.scans, 0),
      engines: byEngine,
      ai: ai ? { hours: ai.hours?.total ?? 0, noiseRemoved: ai.noiseRemoved ?? 0, aiFixed: ai.aiFixed ?? 0, credits: ai.credits?.total ?? 0, value: ai.money?.value ?? null, currency: ai.money?.currency ?? '' } : null,
    },
    months: [...months.values()].sort((a, b) => a.month.localeCompare(b.month)),
    projects: projects.sort((a, b) => Number(a.removed) - Number(b.removed) || b.reported - a.reported || a.name.localeCompare(b.name)),
    integrations,
    status: byStatus,
    people: people.people.filter(inPeriod),
    bots: people.bots,
  };
}
