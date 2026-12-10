/**
 * Contributing developers, as licences count them (Labs → Value Map, from MZ-01.01.24): the unique people who
 * committed to the repositories the tenant scans, over the last 90 days (up to 12 months on request), read from each
 * repository's git host through the connections under Settings (GitHub, GitLab, Azure DevOps, Bitbucket). Bots and
 * service accounts are counted apart. One person is one email address (any case, without a "+tag"), else one name.
 *
 * And the code fence: one contributing developer covers up to 15 million lines of code (the default; an Admin can
 * change it). Code past that counts more contributing developers, so usage is given both ways: by developers, by
 * lines of code, and the higher of the two, against the licensed number.
 */
import { branchName } from './cxone/branches.js';
import { onGitHub, parseRepoUrl } from './github/blame.js';
import { cloneAuthFor, providerOf, SCM_LABELS } from './scm/providers.js';
import { isBot, normalEmail } from './value-map.js';

export const WINDOW_DAYS = [90, 180, 365];
export const DEFAULT_LOC_PER_DEVELOPER = 15_000_000;
const DAY = 86_400_000;
const MAX_PAGES = 30; // 3,000 commits a branch: enough to know who committed, kind to the git host

const text = (v, max = 300) => (v === null || v === undefined ? '' : String(v).trim().slice(0, max));

/** One commit author, as the git host gives it: { email, name, login, at }. */
const author = (email, name, at, login = '') => ({ email: text(email, 300), name: text(name, 200), login: text(login, 200), at: Date.parse(at) || 0 });

/** "Jane Doe <jane@acme.com>" (Bitbucket Cloud's raw author). */
function parseRaw(raw) {
  const m = text(raw, 400).match(/^(.*?)\s*<([^>]+)>\s*$/);
  return m ? { name: m[1], email: m[2] } : { name: text(raw, 200), email: '' };
}

/**
 * Who committed to one branch of a repository since `since` (ISO). `hosts`: as readProtected takes it (scmHosts and
 * the GitHub client). Resolves { provider, repo, authors: [{ email, name, login, at }], error } (provider '' when the
 * address is not on a connected host).
 */
export async function readCommitAuthors(repoUrl, branch, since, hosts) {
  const repo = parseRepoUrl(repoUrl);
  if (!repo) return { provider: '', repo: '', authors: [], error: '' };
  const where = `${repo.owner}/${repo.repo}`;
  const provider = providerOf(repo, hosts.configs, hosts.githubApiUrl);
  const base = { provider, label: SCM_LABELS[provider] ?? '', repo: where, authors: [], error: '' };
  const ref = branchName(branch);
  const sinceMs = Date.parse(since) || 0;
  const out = [];
  try {
    if (provider === 'github') {
      if (!hosts.github || !onGitHub(repo, hosts.githubApiUrl)) return { ...base, provider: '' };
      for (let page = 1; page <= MAX_PAGES; page += 1) {
        const body = await hosts.github.rest(`/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.repo)}/commits`, { ...(ref ? { sha: ref } : {}), since, per_page: 100, page });
        const list = Array.isArray(body) ? body : [];
        for (const c of list) out.push(author(c?.commit?.author?.email, c?.commit?.author?.name, c?.commit?.author?.date, c?.author?.login));
        if (list.length < 100) break;
      }
    } else if (provider === 'gitlab') {
      if (!hosts.configs.gitlab.token) return { ...base, provider: '' };
      for (let page = 1; page <= MAX_PAGES; page += 1) {
        const list = await hosts.clients.gitlab.get(`/projects/${encodeURIComponent(where)}/repository/commits`, { ...(ref ? { ref_name: ref } : {}), since, per_page: 100, page });
        const rows = Array.isArray(list) ? list : [];
        for (const c of rows) out.push(author(c?.author_email, c?.author_name, c?.authored_date ?? c?.created_at));
        if (rows.length < 100) break;
      }
    } else if (provider === 'azure') {
      if (!hosts.clients.azure || !cloneAuthFor(repo.cloneUrl, hosts.configs, 'azure')) return { ...base, provider: '' };
      const project = repo.owner.split('/').at(-1);
      for (let page = 0; page < MAX_PAGES; page += 1) {
        const body = await hosts.clients.azure.org.get(`/${encodeURIComponent(project)}/_apis/git/repositories/${encodeURIComponent(repo.repo)}/commits`, {
          'searchCriteria.fromDate': since,
          ...(ref ? { 'searchCriteria.itemVersion.version': ref } : {}),
          'searchCriteria.$top': 100,
          'searchCriteria.$skip': page * 100,
          'api-version': '7.1',
        });
        const rows = Array.isArray(body?.value) ? body.value : [];
        for (const c of rows) out.push(author(c?.author?.email, c?.author?.name, c?.author?.date));
        if (rows.length < 100) break;
      }
    } else if (provider === 'bitbucket') {
      if (!hosts.configs.bitbucket.token) return { ...base, provider: '' };
      const client = hosts.clients.bitbucket;
      if (hosts.configs.bitbucket.kind === 'cloud') {
        for (let page = 1; page <= MAX_PAGES; page += 1) {
          const body = await client.get(`/repositories/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.repo)}/commits${ref ? `/${encodeURIComponent(ref)}` : ''}`, { pagelen: 100, page });
          const rows = Array.isArray(body?.values) ? body.values : [];
          let older = false;
          for (const c of rows) {
            const { name, email } = parseRaw(c?.author?.raw);
            const a = author(email, c?.author?.user?.display_name || name, c?.date, c?.author?.user?.nickname);
            if (a.at && a.at < sinceMs) older = true;
            out.push(a);
          }
          if (older || !body?.next || rows.length < 100) break; // newest first: past the window, stop
        }
      } else {
        const project = repo.owner.replace(/^scm\//i, '');
        for (let start = 0, page = 0; page < MAX_PAGES; page += 1) {
          const body = await client.get(`/rest/api/1.0/projects/${encodeURIComponent(project)}/repos/${encodeURIComponent(repo.repo)}/commits`, { ...(ref ? { until: ref } : {}), limit: 100, start });
          const rows = Array.isArray(body?.values) ? body.values : [];
          let older = false;
          for (const c of rows) {
            const a = author(c?.author?.emailAddress, c?.author?.displayName ?? c?.author?.name, new Date(Number(c?.authorTimestamp) || 0).toISOString(), c?.author?.slug ?? c?.author?.name);
            if (a.at && a.at < sinceMs) older = true;
            out.push(a);
          }
          if (older || body?.isLastPage !== false || !rows.length) break;
          start = Number(body?.nextPageStart) || start + rows.length;
        }
      }
    } else {
      return base;
    }
  } catch (error) {
    const status = Number(error?.status) || 0;
    const reason = status === 401 || status === 403 ? 'the token may not read its commits' : status === 404 ? 'not found, or the token cannot see it' : 'not readable now';
    return { ...base, authors: out.filter((a) => a.at >= sinceMs), error: `${base.label} ${where}: ${reason}.` };
  }
  return { ...base, authors: out.filter((a) => a.at >= sinceMs) };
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
export function contributorsByWindow(authors, now = Date.now(), windows = WINDOW_DAYS) {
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
  // jdoe (a login) and jdoe@acme.com (an email): one person.
  const mailByLocal = new Map();
  for (const p of byKey.values()) if (p.key.startsWith('e:')) mailByLocal.set(p.key.slice(2).split('@')[0], p);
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
      // GitHub's private address ("…@users.noreply.github.com") is a person's: its login inside decides.
      // A "+tag" is the person's own (jane+ci@acme.com is Jane): only the address without it is looked at.
      const bot = [...[...p.emails].filter((e) => !/@users\.noreply\.github\.com$/.test(e)).map((e) => normalEmail(e) || e), ...p.names, ...p.logins].some((v) => isBot({ username: v }));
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
