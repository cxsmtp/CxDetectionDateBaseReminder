/**
 * Labs → Value Map (src/value-map.js, src/contributors.js): the routes under /api/labs/value-map and the reading of
 * each tenant's history in the background.
 *
 * Nothing is read until someone first opens Value Map in a tenant. From then on, every minute, a little more: the
 * projects (every 6 hours), each project's new scans (hourly), the tenant's users (daily), a few scans' results (oldest
 * first, every project's primary branch before the other branches), each project's lines of code (every 6 hours) and
 * the commit authors of the repositories scanned (every 12 hours). Each read is a background request: anything people
 * are waiting for goes first.
 */
import { listProjects } from '../cxone/projects.js';
import { readUsers } from '../govern/ingest.js';
import { mergePeople, valueMapView } from '../value-map.js';
import { WINDOW_DAYS, compactAuthors, contributorsByWindow, licenceUsage, readTenantContributors } from '../contributors.js';
import { logSafe } from './shared.js';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const SINCE = { all: null, 365: 365, 90: 90, 30: 30 };
/** A tick's budget: it stops starting new work after this long (it never interrupts a read). */
const TICK_BUDGET_MS = Math.max(1000, Number(process.env.VALUE_MAP_TICK_MS ?? 45_000) || 45_000);
const SCAN_PAGES = 50;

/**
 * @param {import('express').Express} app
 * @param {object} d  what src/server.js hands over (listed where it calls this)
 */
export function registerValueMapRoutes(app, d) {
  const {
    tenancy, valueMap, knownAddresses, settingsStore, productActive, resolveAutomationSession, requireFeature,
    requirePermission, asyncRoute, audit, adminActor, impactFor, gitSets, cloneHostAllowed,
  } = d;

  const busy = new Set();
  const nudged = new Set();
  /** What each tenant's reader is doing now ({ text, at }), and when its last minute's reading ended. */
  const activity = new Map();
  const lastTick = new Map();
  const doing = (id, text) => activity.set(id, { text, at: new Date().toISOString() });

  const older = (iso, ms, now) => !iso || now - (Date.parse(iso) || 0) > ms;

  /** One project's new scans, oldest first, from where the last read stopped. */
  async function readScans(client, projectId) {
    const meta = valueMap.index.projects[projectId];
    const from = meta?.scansReadTo ?? null;
    const all = [];
    for (let page = 0; page < SCAN_PAGES; page += 1) {
      const body = await client.request('/api/scans', { query: { 'project-id': projectId, limit: 1000, offset: page * 1000, sort: '+created_at', ...(from ? { 'from-date': from } : {}) }, retries: 1, background: true });
      const list = Array.isArray(body?.scans) ? body.scans : [];
      all.push(...list);
      if (list.length < 1000) break;
    }
    valueMap.addScans(projectId, all);
  }

  /** One scan's results (every engine), as Checkmarx One lists them. */
  async function readResults(client, scanId) {
    const rows = [];
    for await (const row of client.paginate('/api/results/', { itemsKey: 'results', query: { 'scan-id': scanId }, limit: 500, maxItems: 100_000, offsetIsPage: true, parallel: 4 })) rows.push(row);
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

  /** A minute's reading of one tenant's history. */
  async function tick() {
    const id = tenancy.current().id;
    if (busy.has(id) || !valueMap.started) return;
    const session = await resolveAutomationSession();
    if (!session) return;
    busy.add(id);
    const started = Date.now();
    const client = session.client;
    const forced = nudged.delete(id);
    const idx = valueMap.index;
    try {
      if (forced || older(idx.projectsReadAt, 6 * HOUR, started)) {
        doing(id, 'Listing the projects');
        valueMap.setProjects(await listProjects(client, { maxItems: 20_000 }));
      }
      const due = Object.entries(idx.projects).filter(([, m]) => !m.removed && (forced || older(m.scansReadAt, HOUR, started)));
      for (const [projectId, meta] of due) {
        if (Date.now() - started > TICK_BUDGET_MS) break;
        doing(id, `Listing the scans of ${meta.name}`);
        await readScans(client, projectId);
      }
      if (older(idx.usersReadAt, DAY, started)) {
        // The tenant's users (Checkmarx One's IAM): people onboarded. A key that may not list them: initiators only.
        doing(id, 'Reading the users');
        const users = await readUsers(client, session.connection).catch(() => null);
        if (users) valueMap.setUsers([...users.users.values()]);
        else valueMap.setUsers(idx.users);
      }
      while (Date.now() - started < TICK_BUDGET_MS) {
        const next = valueMap.nextScan();
        if (!next) break;
        doing(id, `Reading the results of ${idx.projects[next.projectId]?.name ?? next.projectId} / ${next.branch || '(no branch)'}, the scan of ${String(next.scan.at ?? '').slice(0, 10)}`);
        try {
          valueMap.walk(next.projectId, next.branch, next.scan, await readResults(client, next.scan.id));
        } catch (error) {
          if (error.status === 404 || error.status === 400) {
            valueMap.skip(next.projectId, next.branch, next.scan); // a scan Checkmarx One no longer has
            continue;
          }
          throw error;
        }
      }
      if (older(idx.locReadAt, 6 * HOUR, started)) {
        doing(id, 'Reading the lines of code');
        await readLoc(client);
      }
      if (older(idx.contributors?.readAt, 12 * HOUR, started)) {
        doing(id, 'Reading who committed, from the git hosts');
        await readContributors(started);
      }
      valueMap.setError('');
    } catch (error) {
      valueMap.setError(`Checkmarx One: ${String(error.message).slice(0, 300)}`);
      console.warn(`[value map] ${logSafe(String(error.message))}`);
    } finally {
      valueMap.sample();
      valueMap.flush();
      activity.delete(id);
      lastTick.set(id, new Date().toISOString());
      busy.delete(id);
    }
  }

  setInterval(() => {
    if (!productActive()) return;
    tenancy.each(() => tick().catch((error) => console.warn(`[value map] ${logSafe(String(error.message))}`)));
  }, 60_000).unref?.();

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
    const people = mergePeople({ users: idx.users, initiators: idx.initiators, addressOf: (u) => knownAddresses.get(u) });
    let ai = null;
    try {
      ai = impactFor({ days: 'all' });
    } catch {}
    const days = WINDOW_DAYS.includes(Number(req.query.window)) ? Number(req.query.window) : 90;
    const view = valueMapView(valueMap, { since: since ? new Date(now.getTime() - since * DAY).toISOString() : null, branches: req.query.branches === 'all' ? 'all' : 'primary', people, ai, now });
    // How far the reading has got, step by step, with its pace and the time left (the bar at the bottom of the page).
    valueMap.sample(now.getTime());
    view.progress.detail = valueMap.progressDetail({ now: now.getTime(), activity: activity.get(tenancy.current().id) ?? null, lastTickAt: lastTick.get(tenancy.current().id) ?? null });
    res.json({
      ...view,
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
