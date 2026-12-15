/**
 * Labs → Value Map (src/value-map.js, src/contributors.js): the routes under /api/labs/value-map and the reading of
 * each tenant's history in the background.
 *
 * Nothing is read until someone first opens Value Map in a tenant. From then on, every minute, a little more: the
 * projects (every 6 hours), each project's new scans (hourly), the tenant's users (daily), a few scans' results (oldest
 * first, every project's primary branch before the other branches), each project's lines of code (every 6 hours) and
 * the commit authors of the repositories scanned (every 12 hours). Each read is a background request: anything people
 * are waiting for goes first.
 *
 * Every request Value Map sends to Checkmarx One is counted, per tenant, over a rolling 5 minutes, and none is sent
 * beyond the cap an Admin set (5,000 by default; src/cxone/request-meter.js): the reading waits for room instead.
 */
import { listProjects } from '../cxone/projects.js';
import { mapWithConcurrency } from '../cxone/client.js';
import { readUsers } from '../govern/ingest.js';
import { RequestMeter } from '../cxone/request-meter.js';
import { EXPORT_IDS, exportCatalog, valueMapSheets } from '../value-map-export.js';
import { writeXlsx } from '../xlsx.js';
import { COUNTING, REQUEST_CAP_MAX, REQUEST_CAP_MIN, SNAPSHOT_FIGURES, mergePeople, snapshotOf, validCap, valueMapView } from '../value-map.js';
import { WINDOW_DAYS, compactAuthors, contributorsByWindow, licenceUsage, readTenantContributors } from '../contributors.js';
import { logSafe } from './shared.js';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const SINCE = { all: null, 365: 365, 90: 90, 30: 30 };
/** A tick's budget: it stops starting new work after this long (it never interrupts a read). */
const TICK_BUDGET_MS = Math.max(1000, Number(process.env.VALUE_MAP_TICK_MS ?? 45_000) || 45_000);
/** How many scans' results (each on a different branch), or projects' scan lists, are read at once. */
const AT_ONCE = Math.min(32, Math.max(1, Number(process.env.VALUE_MAP_CONCURRENCY) || 8));
/** While history is left to read, the next round starts this soon after the last; once read, a round a minute. */
const PAUSE_MS = 2_000;
/**
 * The speed an Admin chose: full (AT_ONCE at once, rounds back to back while history is left) or gentle (two at
 * once, a round of 20 seconds a minute: light on Checkmarx One). Paused reads nothing at all.
 */
const SPEED = {
  full: { readers: AT_ONCE, budget: TICK_BUDGET_MS, pause: PAUSE_MS },
  gentle: { readers: Math.min(2, AT_ONCE), budget: Math.min(20_000, TICK_BUDGET_MS), pause: 60_000 },
};
const SCAN_PAGES = 50;

/**
 * @param {import('express').Express} app
 * @param {object} d  what src/server.js hands over (listed where it calls this)
 */
export function registerValueMapRoutes(app, d) {
  const {
    tenancy, valueMap, knownAddresses, settingsStore, productActive, resolveAutomationSession, requireFeature,
    requirePermission, can, asyncRoute, audit, adminActor, impactFor, gitSets, cloneHostAllowed,
  } = d;

  const busy = new Set();
  const nudged = new Set();
  const failed = new Set(); // tenants whose last round ended in an error
  const tries = new Map(); // tenant → Map(scan id → failed tries)
  const scanTimes = new Map(); // tenant → the scans read in the last 5 minutes: { at, ms, rows, ok }
  const timing = new Map(); // tenant → its connection's retries and waits, after its last round
  const lastError = new Map(); // tenant → { at, text }: the last scan Checkmarx One failed on
  const meters = new Map(); // tenant → its RequestMeter: Value Map's requests to Checkmarx One in the last 5 minutes
  const serverStarted = Date.now();
  /** What each tenant's reader is doing now ({ text, at }), and when its last minute's reading ended. */
  const activity = new Map();
  const lastTick = new Map();
  const doing = (id, text) => activity.set(id, { text, at: new Date().toISOString() });

  const older = (iso, ms, now) => !iso || now - (Date.parse(iso) || 0) > ms;

  /** This tenant's count of Value Map's requests to Checkmarx One, held to the cap its Admin set. */
  function meterOf(id) {
    let meter = meters.get(id);
    if (!meter) {
      const store = tenancy.current().valueMap;
      meter = new RequestMeter({ cap: () => store.control.cap });
      meters.set(id, meter);
    }
    return meter;
  }

  /**
   * The connection, as Value Map uses it: each request (each page, each retry) counted, and held back while the
   * tenant's cap is reached. Only what Value Map reads: people's own requests are never held back by it.
   */
  function metered(client, meter) {
    return {
      request: (path, options = {}) => client.request(path, { ...options, meter }),
      paginate: (path, options = {}) => client.paginate(path, { ...options, meter }),
      get timing() {
        return client.timing;
      },
    };
  }

  /** One project's new scans, oldest first, from where the last read stopped. */
  async function readScans(client, projectId) {
    const meta = valueMap.index.projects[projectId];
    const from = meta?.scansReadTo ?? null;
    const all = [];
    for (let page = 0; page < SCAN_PAGES; page += 1) {
      const body = await client.request('/api/scans', { query: { 'project-id': projectId, limit: 1000, offset: page * 1000, sort: '+created_at', ...(from ? { 'from-date': from } : {}) }, retries: 2, background: true });
      const list = Array.isArray(body?.scans) ? body.scans : [];
      all.push(...list);
      if (list.length < 1000) break;
    }
    valueMap.addScans(projectId, all);
  }

  /** One scan's results (every engine), as Checkmarx One lists them. */
  async function readResults(client, scanId) {
    const rows = [];
    // Background requests: a page someone is waiting for always goes first. Two pages ahead per scan, with
    // AT_ONCE scans at once, keeps the connection busy without taking all of it.
    for await (const row of client.paginate('/api/results/', { itemsKey: 'results', query: { 'scan-id': scanId }, limit: 500, maxItems: 100_000, offsetIsPage: true, parallel: 2, background: true })) rows.push(row);
    return rows;
  }

  /** Lines of code of each project's last completed scan on its primary branch (GET /api/sast-metadata). */
  async function readLoc(client) {
    const wanted = [];
    for (const [projectId, meta] of Object.entries(valueMap.index.projects)) {
      if (meta.removed) continue;
      const primary = valueMap.primaryOf(projectId);
      const last = valueMap.project(projectId).scans.filter((s) => s.b === primary && (s.st === 'Completed' || s.st === 'Partial') && (s.en ?? []).includes('sast')).at(-1);
      if (last && valueMap.index.loc[projectId]?.scanId !== last.id) wanted.push([projectId, last]);
    }
    const found = {};
    for (let i = 0; i < wanted.length; i += 50) {
      const batch = wanted.slice(i, i + 50);
      const body = await client.request('/api/sast-metadata', { query: { 'scan-ids': batch.map(([, s]) => s.id) }, retries: 1, background: true }).catch(() => null);
      const byScan = new Map((Array.isArray(body?.scans) ? body.scans : []).map((m) => [String(m?.scanId ?? ''), Number(m?.loc)]));
      for (const [projectId, scan] of batch) {
        const loc = byScan.get(scan.id);
        if (Number.isFinite(loc)) found[projectId] = { scanId: scan.id, loc, at: scan.at };
      }
    }
    valueMap.setLoc(found);
  }

  /**
   * Who committed to the repositories scanned in the last 12 months: each one's default branch, read the way
   * cloc-fusion reads it, through the Admin's git connections (src/contributors.js).
   */
  async function readContributors(now) {
    const since = new Date(now - 365 * DAY).toISOString();
    const urls = [];
    for (const [projectId, meta] of Object.entries(valueMap.index.projects)) {
      if (meta.removed || !meta.repoUrl) continue;
      if (valueMap.project(projectId).scans.some((s) => s.at && s.at >= since)) urls.push(meta.repoUrl);
    }
    const r = await readTenantContributors(urls, { sets: gitSets(settingsStore.get()), allowHost: (host) => cloneHostAllowed(host), windowDays: 365, now });
    valueMap.setContributors({ authors: compactAuthors(r.authors), repos: r.repos, unread: r.unread, errors: r.errors });
  }

  /**
   * The scans' results, AT_ONCE at a time, each reader on a different branch: as soon as one scan is read, its
   * branch moves on and the reader takes the next scan waiting anywhere (a large scan holds up nobody else).
   * Primary branches first, oldest scans first. Stops starting new scans when the round's time is up.
   */
  async function readHistory(id, client, started, sp) {
    const reading = new Set(); // branches being read now
    const blocked = new Set(); // branches whose scan failed this round: tried again next round, not in a loop now
    const reads = new Map(); // what each reader is on, for "Now:"
    const triesOf = tries.get(id) ?? new Map();
    tries.set(id, triesOf);
    let queue = [];
    let failure = null;
    let streak = 0; // failures in a row: many at once mean Checkmarx One itself is failing, not one scan
    const say = () => {
      const now = [...reads.values()];
      if (now.length) doing(id, now.length === 1 ? now[0] : `Reading ${now.length} scans at once: ${now.slice(0, 3).join('; ')}${now.length > 3 ? '; …' : ''}`);
    };
    const keyOf = (next) => `${next.projectId}\u0000${next.branch}`;
    const take = () => {
      // A queue of the next scans, refilled when used up; a branch is never read twice at once.
      for (;;) {
        if (!queue.length) queue = valueMap.nextScans(sp.readers * 4, { busy: new Set([...reading, ...blocked]) });
        const next = queue.shift();
        if (!next) return null;
        if (!reading.has(keyOf(next)) && !blocked.has(keyOf(next))) return next;
      }
    };
    const reader = async (n) => {
      // Paused by an Admin: each reader stops before its next scan (a read in flight finishes; it takes seconds).
      while (!failure && !valueMap.control.paused && Date.now() - started < sp.budget) {
        const next = take();
        if (!next) return;
        const key = keyOf(next);
        reading.add(key);
        reads.set(n, `${valueMap.index.projects[next.projectId]?.name ?? next.projectId} / ${next.branch || '(no branch)'}, the scan of ${String(next.scan.at ?? '').slice(0, 10)}`);
        say();
        const t0 = Date.now();
        try {
          const rows = await readResults(client, next.scan.id);
          valueMap.walk(next.projectId, next.branch, next.scan, rows);
          triesOf.delete(next.scan.id);
          streak = 0;
          timed(id, { ms: Date.now() - t0, rows: rows.length, ok: true });
          valueMap.log('scan read', { project: valueMap.index.projects[next.projectId]?.name ?? next.projectId, projectId: next.projectId, branch: next.branch, primary: next.rank === 0, scanId: next.scan.id, scanAt: next.scan.at ?? null, results: rows.length, ms: Date.now() - t0 });
        } catch (error) {
          timed(id, { ms: Date.now() - t0, rows: 0, ok: false });
          const text = String(error.message ?? error).slice(0, 200);
          valueMap.log('scan failed', { project: valueMap.index.projects[next.projectId]?.name ?? next.projectId, projectId: next.projectId, branch: next.branch, scanId: next.scan.id, scanAt: next.scan.at ?? null, status: error.status ?? null, error: text, try: (triesOf.get(next.scan.id) ?? 0) + 1, ms: Date.now() - t0 });
          if (error.status === 404 || error.status === 400) {
            valueMap.setAside(next.projectId, next.branch, next.scan, `Checkmarx One no longer has it (${error.status})`);
          } else if (error.status === 401 || error.status === 403) {
            failure ??= error; // the key itself: nothing else can be read either
          } else {
            // One scan failing (a time-out, a 500 on a very large scan) holds up no other: tried again in the next
            // round, and after three tries set aside, counted and named, so its branch moves on.
            const tried = (triesOf.get(next.scan.id) ?? 0) + 1;
            lastError.set(id, { at: new Date().toISOString(), text });
            if (tried >= 3) {
              triesOf.delete(next.scan.id);
              valueMap.setAside(next.projectId, next.branch, next.scan, `failed 3 times: ${text}`);
            } else {
              triesOf.set(next.scan.id, tried);
              blocked.add(key);
            }
            streak += 1;
            if (streak >= Math.max(6, sp.readers * 2)) failure ??= error; // everything failing: Checkmarx One is down
          }
        } finally {
          reading.delete(key);
          reads.delete(n);
        }
      }
    };
    await Promise.all(Array.from({ length: sp.readers }, (_, n) => reader(n)));
    timing.set(id, client.timing);
    if (failure) throw failure;
  }

  /** The last scans read (time, results), to show where the time goes. */
  function timed(id, entry) {
    const now = Date.now();
    const list = scanTimes.get(id) ?? [];
    list.push({ at: now, ...entry });
    // The last 5 minutes (at most 50,000 scans: a few MB at the fastest pace).
    let drop = 0;
    while (drop < list.length && now - list[drop].at > 5 * 60_000) drop += 1;
    if (list.length - drop > 50_000) drop = list.length - 50_000;
    if (drop) list.splice(0, drop);
    scanTimes.set(id, list);
  }

  /** Where the time goes, over the last 5 minutes: shown under the bar at the bottom of the page. */
  function readingStats(id, now = Date.now()) {
    const recent = (scanTimes.get(id) ?? []).filter((x) => now - x.at <= 5 * 60_000);
    const ok = recent.filter((x) => x.ok);
    const avg = (list, f) => (list.length ? list.reduce((a, x) => a + f(x), 0) / list.length : null);
    const t = timing.get(id) ?? null;
    const err = lastError.get(id) ?? null;
    return {
      readers: speedNow().readers,
      paused: valueMap.control.paused,
      speed: valueMap.control.speed,
      scans: ok.length,
      failed: recent.length - ok.length,
      secondsPerScan: ok.length ? Math.round(avg(ok, (x) => x.ms) / 100) / 10 : null,
      resultsPerScan: ok.length ? Math.round(avg(ok, (x) => x.rows)) : null,
      pagesPerScan: ok.length ? Math.round(avg(ok, (x) => Math.max(1, Math.ceil(x.rows / 500))) * 10) / 10 : null,
      waitSeconds: t?.backgroundWaitMs === null || t?.backgroundWaitMs === undefined ? null : Math.round(t.backgroundWaitMs / 100) / 10,
      slowDowns: t?.retries?.[429] ?? 0,
      retries: t ? Object.values(t.retries).reduce((a, b) => a + b, 0) : 0,
      lastError: err && now - Date.parse(err.at) <= 15 * 60_000 ? err : null,
      requests: meterOf(id).state(now),
    };
  }

  /** The speed chosen for this tenant now. */
  const speedNow = () => SPEED[valueMap.control.speed] ?? SPEED.full;

  /** Is there history left to read in this tenant (scans not read yet, or projects whose scans were never listed)? */
  const historyLeft = () => {
    const idx = valueMap.index;
    if (!idx.projectsReadAt) return true;
    if (Object.values(idx.projects).some((m) => !m.removed && !m.scansReadAt)) return true;
    const p = valueMap.progress();
    return p.walked < p.scans && valueMap.nextScans(1).length > 0;
  };

  /** A round of reading one tenant's history: back to back while history is left, then once a minute. */
  async function tick() {
    const id = tenancy.current().id;
    if (busy.has(id) || !valueMap.started) return;
    const last = Date.parse(lastTick.get(id) ?? '') || 0;
    // After a round that failed (Checkmarx One down, a key refused), a minute's pause, never a round every 2 seconds.
    // Paused by an Admin: nothing is read from Checkmarx One, not even on Read again, until someone resumes.
    if (valueMap.started && valueMap.control.paused) return;
    if (!nudged.has(id) && Date.now() - last < (!failed.has(id) && historyLeft() ? speedNow().pause : 60_000)) return;
    const session = await resolveAutomationSession();
    if (!session) return;
    busy.add(id);
    const started = Date.now();
    const sp = speedNow();
    const meter = meterOf(id);
    const client = metered(session.client, meter);
    const forced = nudged.delete(id);
    const idx = valueMap.index;
    const walkedBefore = valueMap.progress().walked;
    let roundError = '';
    try {
      if (forced || older(idx.projectsReadAt, 6 * HOUR, started)) {
        doing(id, 'Listing the projects');
        const t0 = Date.now();
        valueMap.setProjects(await listProjects(client, { maxItems: 20_000 }));
        valueMap.log('projects listed', { projects: Object.values(idx.projects).filter((m) => !m.removed).length, ms: Date.now() - t0 });
      }
      const due = Object.entries(idx.projects).filter(([, m]) => !m.removed && (forced || older(m.scansReadAt, HOUR, started)));
      if (due.length) {
        let listed = 0;
        doing(id, `Listing the scans of ${due.length.toLocaleString('en')} projects`);
        const t0 = Date.now();
        await mapWithConcurrency(due, sp.readers, async ([projectId]) => {
          if (Date.now() - started > sp.budget || valueMap.control.paused) return;
          await readScans(client, projectId);
          listed += 1;
          doing(id, `Listing the scans of the projects: ${listed.toLocaleString('en')} of ${due.length.toLocaleString('en')}`);
        });
        valueMap.log('scan lists read', { projects: listed, due: due.length, scans: valueMap.progress().scans, ms: Date.now() - t0 });
      }
      if (older(idx.usersReadAt, DAY, started)) {
        // The tenant's users (Checkmarx One's IAM): people onboarded. A key that may not list them: initiators only.
        doing(id, 'Reading the users');
        const users = await readUsers(client, session.connection).catch(() => null);
        if (users) valueMap.setUsers([...users.users.values()]);
        else valueMap.setUsers(idx.users);
        valueMap.log('users read', { users: idx.users.length, listed: Boolean(users) });
      }
      await readHistory(id, client, started, sp);
      if (valueMap.control.paused) return; // paused during the round: the rest waits for the resume
      if (older(idx.locReadAt, 6 * HOUR, started)) {
        doing(id, 'Reading the lines of code');
        await readLoc(client);
        valueMap.log('lines of code read', { projects: Object.keys(idx.loc).length });
      }
      if (older(idx.contributors?.readAt, 12 * HOUR, started)) {
        doing(id, 'Reading who committed, from the git hosts');
        await readContributors(started);
        valueMap.log('contributors read', { repositories: idx.contributors?.repos ?? 0, notFound: idx.contributors?.unread ?? 0, errors: (idx.contributors?.errors ?? []).length });
      }
      // Everything read: the figures are kept with the time, so the next reading can show what changed.
      if (valueMap.snapshotIfDue(() => figuresNow(new Date()))) doing(id, 'Keeping a snapshot of the figures');
      valueMap.setError('');
      failed.delete(id);
    } catch (error) {
      failed.add(id);
      roundError = String(error.message).slice(0, 300);
      valueMap.setError(`Checkmarx One: ${String(error.message).slice(0, 300)}`);
      console.warn(`[value map] ${logSafe(String(error.message))}`);
    } finally {
      const p = valueMap.progress();
      const m = meter.state();
      valueMap.log('round', { read: p.walked - walkedBefore, walked: p.walked, scans: p.scans, ms: Date.now() - started, readers: sp.readers, speed: valueMap.control.speed, requestsLast5Minutes: m.count, cap: m.cap, ...(roundError ? { error: roundError, next: 'in a minute' } : {}) });
      valueMap.sample();
      valueMap.flush();
      activity.delete(id);
      lastTick.set(id, new Date().toISOString());
      busy.delete(id);
    }
  }

  // Checked every few seconds: a tenant with history left gets its next round straight away, the others once a minute.
  setInterval(() => {
    if (!productActive()) return;
    tenancy.each(() => tick().catch((error) => console.warn(`[value map] ${logSafe(String(error.message))}`)));
  }, PAUSE_MS).unref?.();

  const guard = [requireFeature('valueMap'), requirePermission('findings.fetch')];

  /** Contributing developers and licence usage, for a window (90 days by default, up to 12 months). */
  function usageOf(days, now = Date.now()) {
    const idx = valueMap.index;
    const windows = idx.contributors ? contributorsByWindow(idx.contributors.authors ?? [], now, WINDOW_DAYS, { bots: idx.licence.bots ?? [] }) : null;
    const since = new Date(now - days * DAY).toISOString();
    // The code counted: each project scanned in the window, at its last primary-branch scan.
    let loc = 0;
    let locProjects = 0;
    for (const [projectId, v] of Object.entries(idx.loc)) {
      const meta = idx.projects[projectId];
      if (!meta || meta.removed) continue;
      const last = Object.values(meta.branches).reduce((t, b) => (b.last && b.last > (t ?? '') ? b.last : t), null);
      if (!last || last < since) continue;
      loc += v.loc;
      locProjects += 1;
    }
    const w = windows?.[days] ?? null;
    return {
      days,
      windows: WINDOW_DAYS,
      readAt: idx.contributors?.readAt ?? null,
      repos: idx.contributors?.repos ?? 0,
      unread: idx.contributors?.unread ?? 0,
      errors: idx.contributors?.errors ?? [],
      locProjects,
      locReadAt: idx.locReadAt,
      licence: { ...licenceUsage({ developers: w ? w.developers : null, loc, licensed: idx.licence.licensed, locPerDeveloper: idx.licence.locPerDeveloper }), known: Boolean(w), setBy: idx.licence.by, setAt: idx.licence.at },
      bots: w?.bots ?? null,
      people: w?.people ?? [],
      botList: w?.botList ?? [],
    };
  }

  /** The people, one each, and the AI figures: what every view of Value Map is worked out from. */
  function inputs() {
    const idx = valueMap.index;
    const people = mergePeople({ users: idx.users, initiators: idx.initiators, addressOf: (u) => knownAddresses.get(u) });
    let ai = null;
    try {
      ai = impactFor({ days: 'all' });
    } catch {}
    return { people, ai };
  }

  /** The figures a snapshot keeps: since the first scan, primary branches and all branches, and the licence usage. */
  function figuresNow(now) {
    const { people, ai } = inputs();
    const of = (branches) => snapshotOf(valueMapView(valueMap, { since: null, branches, people, ai, now }).dashboard);
    const u = usageOf(90, now.getTime()).licence;
    return { primary: of('primary'), all: of('all'), usage: { developers: u.known ? u.developers : null, counted: u.counted ?? null, pct: u.pct ?? null } };
  }

  /**
   * What changed: the figures now against the latest snapshot that differs from them (the reading before the last
   * change), for the branches chosen. Only for "since the first scan", which is what snapshots keep.
   */
  function changeOf(dashboard, branches) {
    const list = valueMap.snapshots;
    const now = snapshotOf(dashboard);
    for (let i = list.length - 1; i >= 0; i -= 1) {
      const then = list[i].counting === COUNTING ? list[i][branches] : null; // counted another way: not comparable
      if (!then) continue;
      const diff = Object.fromEntries(SNAPSHOT_FIGURES.filter((k) => typeof now[k] === 'number' && typeof then[k] === 'number' && now[k] !== then[k]).map((k) => [k, Math.round((now[k] - then[k]) * 10) / 10]));
      if (Object.keys(diff).length) return { at: list[i].at, by: diff };
    }
    return null;
  }

  /** The reading log, downloaded: every scan read or failed, each round, each scan set aside, each snapshot. */
  app.get('/api/labs/value-map/log', ...guard, (req, res) => {
    const text = valueMap.readLog();
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    res.set('Cache-Control', 'no-store');
    res.set('Content-Type', 'text/plain; charset=utf-8');
    res.set('Content-Disposition', `attachment; filename="value-map-log-${stamp}.log"`);
    res.send(text || `${JSON.stringify({ at: new Date().toISOString(), event: 'empty', note: 'Nothing read yet: the log starts when Value Map is first opened.' })}\n`);
  });

  /**
   * Download data: the figures chosen (?items=reported,people,…), with how each is worked out and the raw records
   * behind them, as one .xlsx. The figures follow ?since= and ?branches= as the page does.
   */
  app.get('/api/labs/value-map/export', ...guard, (req, res) => {
    const ids = [...new Set(String(req.query.items ?? '').split(',').map((x) => x.trim()).filter((x) => EXPORT_IDS.includes(x)))];
    if (!ids.length) return res.status(400).json({ error: `Choose at least one figure: ${EXPORT_IDS.join(', ')}.` });
    const sinceDays = Object.hasOwn(SINCE, String(req.query.since)) ? SINCE[String(req.query.since)] : null;
    const now = new Date();
    const { people, ai } = inputs();
    const view = valueMapView(valueMap, { since: sinceDays ? new Date(now.getTime() - sinceDays * DAY).toISOString() : null, branches: req.query.branches === 'all' ? 'all' : 'primary', people, ai, now });
    const sheets = valueMapSheets(ids, { store: valueMap, view, people, usage: usageOf(90, now.getTime()), now, sinceDays, progress: valueMap.progress() });
    const file = writeXlsx(sheets, { at: now, title: 'Value Map data' });
    valueMap.log('data downloaded', { figures: ids, sheets: sheets.map((x) => `${x.name} (${x.rows.length})`), by: req.user?.email ?? '' });
    const stamp = now.toISOString().replace(/[:.]/g, '-').slice(0, 19);
    res.set('Cache-Control', 'no-store');
    res.set('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.set('Content-Disposition', `attachment; filename="value-map-data-${stamp}.xlsx"`);
    res.send(file);
  });

  app.get('/api/labs/value-map/snapshots', ...guard, (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({ snapshots: valueMap.snapshots });
  });

  app.get('/api/labs/value-map', ...guard, (req, res) => {
    res.set('Cache-Control', 'no-store');
    // Opening it is what starts the reading of the tenant's history (nothing is read before).
    if (!valueMap.started) {
      valueMap.start();
      valueMap.sample();
      nudged.add(tenancy.current().id);
      tick().catch(() => {});
    }
    const since = Object.hasOwn(SINCE, String(req.query.since)) ? SINCE[String(req.query.since)] : null;
    const now = new Date();
    const idx = valueMap.index;
    const { people, ai } = inputs();
    const days = WINDOW_DAYS.includes(Number(req.query.window)) ? Number(req.query.window) : 90;
    const view = valueMapView(valueMap, { since: since ? new Date(now.getTime() - since * DAY).toISOString() : null, branches: req.query.branches === 'all' ? 'all' : 'primary', people, ai, now });
    // How far the reading has got, step by step, with its pace and the time left (the bar at the bottom of the page).
    valueMap.sample(now.getTime());
    view.progress.detail = valueMap.progressDetail({ now: now.getTime(), activity: activity.get(tenancy.current().id) ?? null, lastTickAt: lastTick.get(tenancy.current().id) ?? null, since: serverStarted });
    view.progress.detail.reading = readingStats(tenancy.current().id, now.getTime());
    view.progress.detail.control = { ...valueMap.control, readers: speedNow().readers, canChange: Boolean(can(req, 'integration.cxone')) };
    const list = valueMap.snapshots;
    view.snapshots = { count: list.length, first: list[0]?.at ?? null, last: list.at(-1)?.at ?? null, change: since ? null : changeOf(view.dashboard, view.branches) };
    res.json({
      ...view,
      downloads: exportCatalog(),
      usage: usageOf(days, now.getTime()),
      licenceSettings: { licensed: idx.licence.licensed, locPerDeveloper: idx.licence.locPerDeveloper, bots: idx.licence.bots ?? [] },
    });
  });

  /** Read again now: projects and every project's new scans at the next minute's reading. */
  app.post('/api/labs/value-map/refresh', ...guard, (req, res) => {
    valueMap.start();
    nudged.add(tenancy.current().id);
    tick().catch(() => {});
    res.json({ ok: true });
  });

  /** What the licence allows: an Admin's figures (contributing developers, lines of code per developer). Audited. */
  /**
   * Pause or resume the reading of the tenant's history, or change its speed: an Admin's (someone who may manage the
   * Checkmarx One integration), in the audit log. Paused, nothing is read from Checkmarx One until resumed.
   */
  app.put('/api/labs/value-map/reading', ...guard, requirePermission('integration.cxone'), asyncRoute(async (req, res) => {
    const before = valueMap.control;
    const paused = typeof req.body?.paused === 'boolean' ? req.body.paused : undefined;
    const speed = typeof req.body?.speed === 'string' ? req.body.speed : undefined;
    const cap = req.body?.cap === undefined ? undefined : validCap(req.body.cap);
    if (paused === undefined && speed === undefined && req.body?.cap === undefined) return res.status(400).json({ error: 'Give paused (true or false), speed (full or gentle) or cap (requests per 5 minutes).' });
    if (speed !== undefined && !Object.hasOwn(SPEED, speed)) return res.status(400).json({ error: 'The speed is full or gentle.' });
    if (req.body?.cap !== undefined && cap === null) return res.status(400).json({ error: `The cap is a whole number of requests per 5 minutes: 0 (no cap), or ${REQUEST_CAP_MIN.toLocaleString('en')} to ${REQUEST_CAP_MAX.toLocaleString('en')}.` });
    const after = valueMap.setControl({ paused, speed, cap: cap ?? undefined }, req.user?.email ?? '');
    valueMap.flush();
    // Resumed: the next round starts at once, carrying on where it stopped (nothing listed again).
    if (before.paused && !after.paused) lastTick.delete(tenancy.current().id);
    const capText = (n) => (n ? `at most ${n.toLocaleString('en')} requests to Checkmarx One per 5 minutes` : 'no cap on requests to Checkmarx One');
    const what = after.paused !== before.paused ? (after.paused ? 'paused reading the history from Checkmarx One' : 'resumed reading the history from Checkmarx One')
      : after.cap !== before.cap ? `reads the history with ${capText(after.cap)} (was ${before.cap ? before.cap.toLocaleString('en') : 'no cap'})`
      : `reads the history at ${after.speed} speed`;
    audit.record({ type: 'settings', outcome: 'changed', reason: `Value Map: ${what}${after.paused !== before.paused ? ` (speed ${after.speed})` : ''}.`, actor: await adminActor(req), details: { valueMap: { reading: { before: { paused: before.paused, speed: before.speed, cap: before.cap }, after: { paused: after.paused, speed: after.speed, cap: after.cap } } } } });
    if (!after.paused) tick().catch(() => {});
    res.json({ paused: after.paused, speed: after.speed, cap: after.cap, by: after.by, at: after.at });
  }));

  app.put('/api/labs/value-map/licence', ...guard, requirePermission('integration.cxone'), asyncRoute(async (req, res) => {
    const before = { ...valueMap.index.licence };
    valueMap.setLicence({ licensed: req.body?.licensed, locPerDeveloper: req.body?.locPerDeveloper ?? before.locPerDeveloper, bots: req.body?.bots ?? before.bots ?? [] }, req.user?.email ?? '');
    valueMap.flush();
    const after = valueMap.index.licence;
    audit.record({ type: 'settings', outcome: 'changed', reason: `Value Map: the licence counted as ${after.licensed} contributing developers, ${after.locPerDeveloper.toLocaleString('en')} lines of code each${after.bots.length ? `; also bots: ${after.bots.join(', ')}` : ''}.`, actor: await adminActor(req), details: { valueMap: { licence: { before: { licensed: before.licensed, locPerDeveloper: before.locPerDeveloper, bots: before.bots ?? [] }, after: { licensed: after.licensed, locPerDeveloper: after.locPerDeveloper, bots: after.bots } } } } });
    res.json({ licensed: after.licensed, locPerDeveloper: after.locPerDeveloper, bots: after.bots });
  }));

  return { valueMapTick: tick };
}
