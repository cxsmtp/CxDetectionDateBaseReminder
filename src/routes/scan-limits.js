/**
 * Labs → Scan limits (Beta): the routes under /api/scan-limits, each tenant's ScanLimits (src/scan-limits.js), made
 * the first time it is used, and the tick that checks every tenant's live scans on its own interval.
 *
 * Seeing the tab: Labs and Labs: Scan limits (feature:scanLimits). Changing the limits and switching Enforce on or
 * off: Scan limits: manage too (an Admin permission), since Enforce cancels scans in Checkmarx One.
 * Every check reads with the server's own Checkmarx One integration key; nothing runs until a limit is saved.
 */
import path from 'node:path';

import { fetchDirectory } from '../cxone/directory.js';
import { ScanLimits, tenantUsersV2 } from '../scan-limits.js';

/** A page asking for the picture reads it again when it is older than this (the tick keeps it fresh otherwise). */
const FRESH_MS = 20_000;
const ACTIVITY_SHOWN = 200;
const TICK_MS = Number(process.env.SCAN_LIMITS_TICK_MS) || 15_000;

/**
 * @param {import('express').Express} app
 * @param {object} d  what src/server.js hands over (listed where it calls this)
 */
export function registerScanLimitsRoutes(app, d) {
  const { tenancy, settingsStore, integrationSession, productActive, asyncRoute, requireFeature, requirePermission, sendMail, logSafe } = d;
  const services = new WeakMap();

  /**
   * The tenant's users: its IAM directory, read for the Workbench too and cached per key (src/cxone/directory.js);
   * when the key may not read that, IAM's users/v2 list. Nothing when Settings → Initiator addresses turned the
   * directory off.
   */
  async function usersOf() {
    const session = integrationSession();
    if (!session?.client || settingsStore.get().initiators?.useDirectory === false) return [];
    const read = await fetchDirectory(session.client, session.connection);
    if (read.users.some((u) => u.email)) return read.users;
    return tenantUsersV2(session.client, session.connection).catch(() => read.users);
  }

  /** The running tenant's scan limits. */
  function limitsOf() {
    const tenant = tenancy.current();
    let service = services.get(tenant);
    if (!service) {
      const inTenant = (fn) => tenancy.run(tenant.id, fn);
      service = new ScanLimits({
        file: path.join(tenancy.dirOf(tenant.id), 'scan-limits.json'),
        clientOf: () => inTenant(() => integrationSession()?.client ?? null),
        usersOf: () => inTenant(() => usersOf()),
        rulesOf: () => inTenant(() => settingsStore.get().initiators ?? {}),
        memory: { get: (name) => inTenant(() => tenant.knownAddresses.get(name)) },
        attributed: (scanId) => tenant.scanAttribution.get(scanId),
        audit: (entry) => tenant.audit.record(entry),
        sendMail: (message, to) => inTenant(() => sendMail(message, to)),
      });
      services.set(tenant, service);
    }
    return service;
  }

  const view = (req, service) => ({
    connected: Boolean(integrationSession()),
    mayManage: req.permissions.has('scanLimits.manage'),
    ...service.state(),
    snapshot: service.snapshot,
    activity: service.data.activity.slice(0, ACTIVITY_SHOWN),
  });
  const guard = [requireFeature('scanLimits')];
  const manage = [...guard, requirePermission('scanLimits.manage')];
  const who = (req) => req.user?.email ?? '';

  // The picture: read again first when it is old (a page opened between ticks, or before any limit is saved).
  app.get('/api/scan-limits', ...guard, asyncRoute(async (req, res) => {
    const service = limitsOf();
    res.set('Cache-Control', 'no-store');
    if (integrationSession() && (!service.snapshot || Date.now() - Date.parse(service.snapshot.at) > FRESH_MS)) await service.check();
    res.json(view(req, service));
  }));

  app.post('/api/scan-limits/check', ...guard, asyncRoute(async (req, res) => {
    const service = limitsOf();
    if (!integrationSession()) return res.status(409).json({ error: 'Connect the server to Checkmarx One first (Settings → Checkmarx One).' });
    await service.check();
    res.json(view(req, service));
  }));

  // The tenant's users with an address, for choosing whose limit to set.
  app.get('/api/scan-limits/users', ...guard, asyncRoute(async (req, res) => {
    const users = (await usersOf()).filter((u) => u.email).map((u) => ({ email: u.email, username: u.username, name: [u.firstName, u.lastName].filter(Boolean).join(' ') }));
    users.sort((a, b) => a.email.localeCompare(b.email));
    res.json({ users });
  }));

  app.put('/api/scan-limits/policy', ...manage, asyncRoute(async (req, res) => {
    const service = limitsOf();
    try {
      service.setPolicy({ policy: req.body?.policy, options: req.body?.options }, who(req));
    } catch (error) {
      // Only the sentences the limits are checked with (400) go back to the page; anything else (a file that could
      // not be written) is the server's own error, answered without its details.
      if (error.status !== 400) throw error;
      return res.status(400).json({ error: error.message });
    }
    if (integrationSession()) await service.check();
    res.json(view(req, service));
  }));

  app.post('/api/scan-limits/enforce', ...manage, asyncRoute(async (req, res) => {
    const service = limitsOf();
    const on = req.body?.on === true;
    if (on && !service.active) return res.status(400).json({ error: 'Save a limit first: with no limit there is nothing to enforce.' });
    if (on && !integrationSession()) return res.status(409).json({ error: 'Connect the server to Checkmarx One first (Settings → Checkmarx One).' });
    service.setEnforce(on, who(req));
    if (on) await service.check();
    res.json(view(req, service));
  }));

  // Every tenant with a limit saved and a Checkmarx One integration is checked on its own interval.
  setInterval(() => {
    if (!productActive()) return;
    tenancy.each(() => {
      if (!integrationSession()) return;
      try {
        const service = limitsOf();
        if (service.due()) service.check().catch((error) => console.warn(`! [scan-limits] ${logSafe(error.message)}`));
      } catch (error) {
        console.warn(`! [scan-limits] ${logSafe(error.message)}`);
      }
    });
  }, TICK_MS).unref?.();

  return { limitsOf };
}
