/**
 * Contributing developers, as licences count them (Labs → Value Map, from MZ-01.01.24): the unique people who
 * committed to the repositories the tenant scans, over the last 90 days (up to 12 months on request). Bots and
 * service accounts are counted apart. One person is one email address (any case, without a "+tag"), else one login,
 * else one name.
 *
 * Read the way cloc-fusion reads them (src/cloc-fusion/, the engine the calculator's Count from git uses), through
 * the Admin's git connections (GitHub, GitLab, Azure DevOps, Bitbucket Cloud and Data Center): each scanned
 * repository is found in its organization's list (its default branch, its id), and the commits of its default
 * branch in the window are read with cloc-fusion's provider: merge commits left out, the committer's date deciding
 * the window, every page followed as the host gives it, rate limits and server errors retried, an empty repository
 * read as no commits.
 *
 * And the code fence: one contributing developer covers up to 15 million lines of code (the default; an Admin can
 * change it). Code past that counts more contributing developers, so usage is given both ways: by developers, by
 * lines of code, and the higher of the two, against the licensed number.
 */
import { SCM_PROVIDERS } from './scm/providers.js';
import { connectionSource, listRepositories, openSession } from './fusion-git.js';
import { isBot as engineBot } from './cloc-fusion/commits.js';
import { globToRegExp } from './cloc-fusion/languages.js';
import { isBot as nameBot, normalEmail } from './value-map.js';

export const WINDOW_DAYS = [90, 180, 365];
export const DEFAULT_LOC_PER_DEVELOPER = 15_000_000;
const DAY = 86_400_000;

const text = (v, max = 300) => (v === null || v === undefined ? '' : String(v).trim().slice(0, max));

/**
 * A repository address, as a key for finding it in its host's list: lower case, decoded, without ".git", "_git",
 * Bitbucket's "scm/" (and what a server puts before it), GitLab's "/-/…" pages, Bitbucket Data Center's web pages
 * (projects/P/repos/r/browse) or Azure DevOps' SSH form. { host, key, org } or null.
 */
export function repoKey(address) {
  const value = text(address, 500);
  let host;
  let path;
  let m = /^(?:ssh:\/\/)?git@([^:/]+)(?::\d+)?[:/](.+)$/i.exec(value);
  if (m) [host, path] = [m[1], m[2]];
  else {
    try {
      const url = new URL(value);
      host = url.host;
      path = url.pathname;
    } catch {
      return null;
    }
  }
  host = host.toLowerCase();
  let parts = path.split('/').filter(Boolean).map((p) => {
    try {
      return decodeURIComponent(p);
    } catch {
      return p;
    }
  });
  if (!parts.length) return null;
  parts[parts.length - 1] = parts.at(-1).replace(/\.git$/i, '');
  const dash = parts.indexOf('-');
  if (dash > 0) parts = parts.slice(0, dash); // GitLab: group/project/-/tree/main
  if (host === 'ssh.dev.azure.com') {
    host = 'dev.azure.com';
    if (parts[0] === 'v3') parts = parts.slice(1);
    parts = [...parts.slice(0, 2), '_git', ...parts.slice(2)];
  }
  const vs = host.match(/^([^.]+)\.visualstudio\.com$/);
  if (vs) {
    host = 'dev.azure.com';
    parts = [vs[1], ...parts.filter((p) => p !== 'DefaultCollection')];
  }
  const git = parts.indexOf('_git');
  if (git > 0) {
    // Azure DevOps: org/project/_git/repo (Server: …/collection/project/_git/repo).
    const segs = [...parts.slice(0, git), parts[git + 1]].filter(Boolean);
    return { host, key: segs.join('/').toLowerCase(), org: segs.length >= 3 ? segs.at(-3) : segs[0], segs };
  }
  const projects = parts.indexOf('projects');
  if (projects >= 0 && parts[projects + 2] === 'repos') {
    const key = `${parts[projects + 1]}/${parts[projects + 3]}`;
    return { host, key: key.toLowerCase(), org: parts[projects + 1], segs: [parts[projects + 1], parts[projects + 3]] };
  }
  const scm = parts.indexOf('scm');
  if (scm >= 0 && parts.length >= scm + 3) return { host, key: parts.slice(scm + 1, scm + 3).join('/').toLowerCase(), org: parts[scm + 1], segs: parts.slice(scm + 1, scm + 3) };
  if (parts.length < 2) return null;
  return { host, key: parts.join('/').toLowerCase(), org: parts[0], segs: parts };
}

/** What a listed repository is known by: the same key, from its clone address. */
const listedKey = (r) => repoKey(r.url)?.key ?? '';

/**
 * Who committed to each scanned repository (`repos`: their addresses) in the last `windowDays`, through the Admin's
 * git connections (`sets`: src/scm/instances.js, as the calculator's Count from git takes them). `allowHost`: may a
 * host be called. Resolves { authors: [{ email, name, login, at, repo }], repos, read, unread, errors }.
 */
export async function readTenantContributors(repos, { sets = [], allowHost = () => true, windowDays = 365, now = Date.now(), fetchImpl = null } = {}) {
  const since = new Date(now - windowDays * DAY).toISOString();
  const sources = [];
  for (const set of sets) {
    for (const provider of SCM_PROVIDERS) {
      const cfg = provider === 'github' ? set.github : set.scm?.[provider];
      if (!cfg?.token) continue;
      try {
        sources.push(connectionSource(provider, cfg, `${provider}-${set.n}`));
      } catch {
        // An address the server may not call: not used.
      }
    }
  }
  const wanted = new Map();
  for (const address of repos) {
    const k = repoKey(address);
    if (k && !wanted.has(`${k.host}\u0000${k.key}`)) wanted.set(`${k.host}\u0000${k.key}`, { address, ...k });
  }
  const listed = new Map(); // source key + org → Map(repo key → listed repo)
  const errors = [];
  const authors = [];
  let read = 0;
  let unread = 0;
  for (const want of wanted.values()) {
    // The connections on that host (an Azure DevOps one only for its own organisation's repositories).
    const candidates = sources.filter((s) => s.gitHost === want.host || (s.provider === 'azure' && want.host === 'dev.azure.com' && s.gitHost.endsWith('.visualstudio.com')));
    let done = false;
    for (const source of candidates) {
      // The organisation to list: Azure DevOps Server's collection is the connection's own; a GitLab served under a
      // path (https://host/gitlab) has that path before the group.
      let org = want.org;
      if (source.provider === 'azure' && !source.org.startsWith('dev.azure.com/')) org = source.engine.defaultOrg;
      if (source.provider === 'gitlab') {
        const prefix = new URL(source.apiUrl).pathname.replace(/\/api\/v\d+\/?$/, '').split('/').filter(Boolean);
        const own = want.segs.slice(0, prefix.length).map((p) => p.toLowerCase()).join('/') === prefix.map((p) => p.toLowerCase()).join('/');
        if (prefix.length && own) org = want.segs[prefix.length] ?? org;
      }
      const cacheKey = `${source.key}\u0000${org.toLowerCase()}`;
      if (!listed.has(cacheKey)) {
        try {
          const list = await listRepositories(source, { orgs: [org] }, { allowHost, fetchImpl, max: 20_000 });
          listed.set(cacheKey, new Map(list.repositories.map((r) => [listedKey(r), r])));
        } catch (error) {
          errors.push(`${source.label} ${org}: ${text(error.message, 200)}`);
          listed.set(cacheKey, new Map());
        }
      }
      const repo = listed.get(cacheKey).get(want.key);
      if (!repo) continue;
      try {
        const { provider, api, conn } = openSession(source, { allowHost, fetchImpl });
        const engineRepo = { id: repo.id, name: repo.name, fullName: repo.fullName, org: repo.org, project: repo.project, defaultBranch: repo.branch || null, provider: conn.provider };
        const history = repo.empty || !engineRepo.defaultBranch ? { commits: [] } : await provider.commits(api, engineRepo, since, conn);
        for (const c of history.commits ?? []) {
          if (c.merge || !(c.t >= now - windowDays * DAY)) continue;
          authors.push({ email: text(c.email, 300), name: text(c.name, 200), login: text(c.login, 200), at: c.t, repo: repo.fullName });
        }
        read += 1;
        done = true;
        break;
      } catch (error) {
        errors.push(`${source.label} ${repo.fullName}: ${text(error.message, 200)}`);
      }
    }
    if (!done) unread += 1;
  }
  return { authors, repos: wanted.size, read, unread, errors: [...new Set(errors)] };
}

/** Who a commit author is, as one person: the email without case or "+tag", else the login, else the name. */
export function authorKey(a) {
  const mail = normalEmail(a.email);
  if (mail && !/noreply\.github\.com$/.test(mail)) return `e:${mail}`;
  // GitHub's private addresses ("12345+jdoe@users.noreply.github.com"): the login inside is the person.
  const ghLogin = text(a.email, 300).toLowerCase().match(/^(?:\d+\+)?([^@]+)@users\.noreply\.github\.com$/)?.[1];
  if (ghLogin || a.login) return `u:${(ghLogin || a.login).toLowerCase()}`;
  return a.name ? `n:${a.name.toLowerCase()}` : '';
}

/**
 * Everyone who committed, one each, for every window: { [days]: { developers, bots, people: [...], botList: [...] } }.
 * `authors`: every author of every repository read (with `repo`). A login that is an email's name part is that person.
 */
export function contributorsByWindow(authors, now = Date.now(), windows = WINDOW_DAYS, { bots = [] } = {}) {
  const extra = bots.map((g) => {
    try {
      return globToRegExp(String(g).trim().toLowerCase());
    } catch {
      return null;
    }
  }).filter(Boolean);
  const byKey = new Map();
  for (const a of authors) {
    const key = authorKey(a);
    if (!key) continue;
    const had = byKey.get(key) ?? { key, emails: new Set(), names: new Set(), logins: new Set(), repos: new Set(), commits: 0, last: 0 };
    if (a.email) had.emails.add(text(a.email, 300).toLowerCase());
    if (a.name) had.names.add(a.name);
    if (a.login) had.logins.add(a.login.toLowerCase());
    if (a.repo) had.repos.add(a.repo);
    had.commits += a.commits ?? 1;
    had.last = Math.max(had.last, a.at);
    byKey.set(key, had);
  }
  // jdoe (a login) and jdoe@acme.com (an email): one person, when only one address has that name part.
  const mailByLocal = new Map();
  for (const p of byKey.values()) {
    if (!p.key.startsWith('e:')) continue;
    const local = p.key.slice(2).split('@')[0];
    mailByLocal.set(local, mailByLocal.has(local) ? null : p);
  }
  for (const [key, p] of [...byKey]) {
    if (!key.startsWith('u:')) continue;
    const mail = mailByLocal.get(key.slice(2));
    if (!mail) continue;
    for (const k of ['emails', 'names', 'logins', 'repos']) for (const v of p[k]) mail[k].add(v);
    mail.commits += p.commits;
    mail.last = Math.max(mail.last, p.last);
    byKey.delete(key);
  }
  const out = {};
  for (const days of windows) {
    const since = now - days * DAY;
    const people = [];
    const botList = [];
    for (const p of byKey.values()) {
      if (p.last < since) continue;
      const row = { name: [...p.names][0] ?? [...p.logins][0] ?? [...p.emails][0] ?? '', emails: [...p.emails].sort(), logins: [...p.logins].sort(), repos: p.repos.size, commits: p.commits, lastCommitAt: new Date(p.last).toISOString() };
      // A bot as cloc-fusion knows them ([bot], Dependabot, Renovate, GitHub Actions, Jenkins…), a login or a name that
      // is plainly one, or one of the Admin's own patterns ("svc-*", "*jenkins*"). An address is looked at by its name
      // part only: a word in a domain (build.acme.com) never makes a person a bot.
      const values = [...p.emails, ...p.names, ...p.logins];
      const bot = values.some((v) => engineBot(v, '')) || [...p.logins, ...p.names, ...[...p.emails].filter((e) => !/@users\.noreply\.github\.com$/.test(e)).map((e) => (normalEmail(e) || e).split('@')[0])].some((v) => nameBot({ username: v, name: 'x' })) || (extra.length && values.some((v) => extra.some((re) => re.test(v.toLowerCase()))));
      (bot ? botList : people).push(row);
    }
    people.sort((a, b) => b.commits - a.commits || a.name.localeCompare(b.name));
    botList.sort((a, b) => b.commits - a.commits || a.name.localeCompare(b.name));
    out[days] = { developers: people.length, bots: botList.length, people, botList };
  }
  return out;
}

/** Commit authors, short: one per author and repository, with their last commit and how many in the read. */
export function compactAuthors(authors) {
  const byPair = new Map();
  for (const a of authors) {
    const key = `${authorKey(a)}\u0000${a.repo ?? ''}`;
    const had = byPair.get(key);
    if (had) {
      had.commits += 1;
      had.at = Math.max(had.at, a.at);
    } else {
      byPair.set(key, { email: a.email, name: a.name, login: a.login, repo: a.repo ?? '', at: a.at, commits: 1 });
    }
  }
  return [...byPair.values()];
}

/**
 * Licence usage both ways: by contributing developers, and by lines of code (one developer per `locPerDeveloper`
 * lines, rounded up), and the higher of the two against the licensed number. `state`: high (over the licence by more
 * than 5%), equal (within 5% either side), low (more than 5% under). Null figures when not known.
 */
export function licenceUsage({ developers, loc, licensed = 0, locPerDeveloper = DEFAULT_LOC_PER_DEVELOPER }) {
  const perDev = locPerDeveloper > 0 ? locPerDeveloper : DEFAULT_LOC_PER_DEVELOPER;
  const byLoc = Number.isFinite(loc) && loc > 0 ? Math.ceil(loc / perDev) : 0;
  const counted = Math.max(developers ?? 0, byLoc);
  const extra = Math.max(0, byLoc - (developers ?? 0));
  const pct = licensed > 0 ? Math.round((counted / licensed) * 1000) / 10 : null;
  const state = pct === null ? null : pct > 105 ? 'high' : pct >= 95 ? 'equal' : 'low';
  const byDevPct = licensed > 0 ? Math.round(((developers ?? 0) / licensed) * 1000) / 10 : null;
  const byLocPct = licensed > 0 ? Math.round((byLoc / licensed) * 1000) / 10 : null;
  return { developers: developers ?? 0, loc: Number.isFinite(loc) ? loc : null, locPerDeveloper: perDev, byLoc, extra, counted, licensed: licensed || null, pct, byDevPct, byLocPct, state };
}
