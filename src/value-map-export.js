/**
 * Value Map → Download data: the figures someone chose, as one workbook.
 *   1. Figures: each figure's value, with the period, the branches and when it was worked out.
 *   2. How it is calculated: each figure's definition, its formula, where it comes from in Checkmarx One, which raw
 *      sheet holds its records and how to work it out again from them.
 *   3. and on, Raw: one sheet per kind of record the chosen figures use (scans, projects, people…).
 *
 * The figures follow the page's choices (since when, which branches); the raw sheets hold every record, with the
 * columns to filter on (month, primary branch, in the period…).
 */
import { SEVERITY_OF, SNAPSHOT_FIGURES, isBot } from './value-map.js';

const SEVERITIES = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'INFO'];
const date = (iso) => (iso ? { date: iso } : null);
const monthOf = (iso) => (iso ? String(iso).slice(0, 7) : '');
const join = (list) => (list ?? []).filter(Boolean).join('; ');

/**
 * The raw sheets: name, columns, and how the rows are read. `c` is what every sheet is worked out from (below).
 * Each row builder is a generator, so a large tenant's scans are never copied twice.
 */
const RAW = {
  scans: {
    name: 'Raw · Scans',
    columns: ['Project', 'Project ID', 'Project removed', 'Branch', 'Primary branch', 'Scan ID', 'Started', 'Month', 'In the period', 'Status', 'Engines', 'Integration', 'Started by', 'Started by a bot'],
    *rows(c) {
      for (const s of c.store.allScans()) {
        const meta = c.idx.projects[s.projectId];
        yield [meta?.name ?? s.projectId, s.projectId, s.removed, s.b || '', s.b === c.primaryOf(s.projectId), s.id, date(s.at), monthOf(s.at), c.inPeriod(s.at), s.st, join(s.en), s.o || 'Unknown', s.by || '', Boolean(s.by && isBot({ username: s.by }))];
      }
    },
  },
  projects: {
    name: 'Raw · Projects',
    columns: ['Project', 'Project ID', 'Removed', 'Created', 'Has a repository', 'Primary branch', 'Scans (every branch, every outcome)', 'Last scan', 'Active (scanned in 30 days)', 'Dormant (not in 90 days)', 'Reported', 'Fixed in code', 'Changed away', 'Reoccurred', 'Days to fix, summed', 'Issues fixed, timed', 'Average days to fix', 'Came back (times)', 'Open now', ...SEVERITIES.map((s) => `Open ${s.toLowerCase()}`)],
    *rows(c) {
      for (const p of c.view.projects) {
        const open = Object.fromEntries(Object.entries(p.openBy ?? {}).map(([v, n]) => [SEVERITY_OF[v] ?? 'INFO', n]));
        yield [p.name, p.projectId, p.removed, date(p.createdAt), p.repo, p.primary, p.scans, date(p.lastScan), p.active, p.dormant, p.reported, p.fixed, p.changedAway, p.reoccurred, Math.round((p.fixDays ?? 0) * 10) / 10, p.fixCount ?? 0, p.avgFixDays, p.returns ?? 0, p.open, ...SEVERITIES.map((s) => open[s] ?? 0)];
      }
    },
  },
  branches: {
    name: 'Raw · Branches',
    columns: ['Project', 'Project ID', 'Project removed', 'Branch', 'Primary branch', 'Scans', 'Completed scans', 'Completed scans read', 'First scan', 'Last scan', 'Scanned in the period', 'Open now'],
    *rows(c) {
      for (const [id, meta] of Object.entries(c.idx.projects)) {
        const primary = c.primaryOf(id);
        for (const [name, b] of Object.entries(meta.branches)) yield [meta.name, id, Boolean(meta.removed), name, name === primary, b.scans, b.completed, Math.min(b.walked, b.completed), date(b.first), date(b.last), c.scannedInPeriod(id, name), b.open];
      }
    },
  },
  findingsByMonth: {
    name: 'Raw · Findings by month',
    columns: ['Project', 'Project ID', 'Project removed', 'Level', 'Branch', 'Primary branch', 'Month', 'In the period', 'Reported', 'Fixed in code', 'Changed away', 'Reoccurred'],
    *rows(c) {
      for (const [id, meta] of Object.entries(c.idx.projects)) {
        const primary = c.primaryOf(id);
        // "project": each issue once in the project, whatever branch reports it (what "all branches" adds up).
        for (const [m, n] of Object.entries(meta.months ?? {}).sort()) yield [meta.name, id, Boolean(meta.removed), 'project', '(every branch, each issue once)', null, m, c.monthInPeriod(m), n.reported ?? 0, n.fixed ?? 0, n.changedAway ?? 0, n.reoccurred ?? 0];
        // "branch": the branch's own counts (what "primary branches" adds up, on the primary ones).
        for (const [name, b] of Object.entries(meta.branches)) {
          for (const [m, n] of Object.entries(b.months ?? {}).sort()) yield [meta.name, id, Boolean(meta.removed), 'branch', name, name === primary, m, c.monthInPeriod(m), n.reported ?? 0, n.fixed ?? 0, n.changedAway ?? 0, n.reoccurred ?? 0];
        }
      }
    },
  },
  openIssues: {
    name: 'Raw · Open issues',
    columns: ['Project', 'Project ID', 'Branch', 'Engine', 'Severity', 'First found', 'Issue ID', 'Kind ID'],
    *rows(c) {
      for (const [id, meta] of Object.entries(c.idx.projects)) {
        if (meta.removed) continue;
        const primary = c.primaryOf(id);
        const prev = c.store.project(id).branches[primary]?.prev ?? {};
        for (const [key, r] of Object.entries(prev)) yield [meta.name, id, primary, r.e ?? '', SEVERITY_OF[r.v] ?? 'INFO', date(r.d), key, r.s ?? ''];
      }
    },
  },
  people: {
    name: 'Raw · People',
    columns: ['Name', 'Emails', 'Usernames', 'Found as', 'First seen', 'First seen this month', 'Last scan started', 'Scans started', 'Integrations (scans)'],
    *rows(c) {
      for (const p of c.people.people) yield personRow(p, c);
    },
  },
  users: {
    name: 'Raw · Users',
    columns: ['Username', 'Email', 'First name', 'Last name', 'Created', 'Read from Checkmarx One'],
    *rows(c) {
      for (const u of c.idx.users ?? []) yield [u.username, u.email, u.firstName, u.lastName, date(u.createdAt), date(c.idx.usersReadAt)];
    },
  },
  bots: {
    name: 'Raw · Bots',
    columns: ['Name', 'Emails', 'Usernames', 'Found as', 'First seen', 'First seen this month', 'Last scan started', 'Scans started', 'Integrations (scans)'],
    *rows(c) {
      for (const p of c.people.bots) yield personRow(p, c);
    },
  },
  developers: {
    name: 'Raw · Developers',
    columns: ['Developer', 'Emails', 'Logins', 'Repositories committed to', 'Commits', 'Last commit', 'Bot'],
    *rows(c) {
      for (const p of c.usage.people ?? []) yield [p.name, join(p.emails), join(p.logins), p.repos, p.commits, date(p.lastCommitAt), false];
      for (const p of c.usage.botList ?? []) yield [p.name, join(p.emails), join(p.logins), p.repos, p.commits, date(p.lastCommitAt), true];
    },
  },
  commits: {
    name: 'Raw · Commit authors',
    columns: ['Name', 'Email', 'Login', 'Repository', 'Commits', 'Last commit'],
    *rows(c) {
      for (const a of c.idx.contributors?.authors ?? []) yield [a.name ?? '', a.email ?? '', a.login ?? '', a.repo ?? '', a.commits ?? 1, date(Number.isFinite(a.at) ? new Date(a.at).toISOString() : null)];
    },
  },
  loc: {
    name: 'Raw · Lines of code',
    columns: ['Project', 'Project ID', 'Project removed', 'Lines of code', 'Scan ID', 'Scan date', 'Counted (scanned in the window)'],
    *rows(c) {
      const since = new Date(c.now.getTime() - c.usage.days * 86_400_000).toISOString();
      for (const [id, v] of Object.entries(c.idx.loc ?? {})) {
        const meta = c.idx.projects[id];
        const last = meta ? Object.values(meta.branches).reduce((t, b) => (b.last && b.last > (t ?? '') ? b.last : t), null) : null;
        yield [meta?.name ?? id, id, Boolean(meta?.removed), v.loc, v.scanId, date(v.at), Boolean(meta && !meta.removed && last && last >= since)];
      }
    },
  },
  snapshots: {
    name: 'Raw · Snapshots',
    columns: ['Taken', ...SNAPSHOT_FIGURES.map((k) => `Primary: ${k}`), ...SNAPSHOT_FIGURES.map((k) => `All branches: ${k}`), 'Contributing developers (90 days)', 'Developers counted', 'Licence usage %'],
    *rows(c) {
      for (const s of c.store.snapshots) yield [date(s.at), ...SNAPSHOT_FIGURES.map((k) => s.primary?.[k] ?? null), ...SNAPSHOT_FIGURES.map((k) => s.all?.[k] ?? null), s.usage?.developers ?? null, s.usage?.counted ?? null, s.usage?.pct ?? null];
    },
  },
};

function personRow(p, c) {
  const origins = Object.entries(p.origins ?? {}).sort((a, b) => b[1] - a[1]).map(([o, n]) => `${o}: ${n}`);
  return [p.name, join(p.emails), join(p.usernames), join(p.sources), date(p.first), monthOf(p.first) === monthOf(c.now.toISOString()), date(p.last), p.scans ?? 0, join(origins)];
}

const SRC = {
  results: 'GET /api/results per scan (every engine), each scan compared with the one before it on its branch, issues matched by similarity ID',
  scans: 'GET /api/scans per project (every branch, every status)',
  projects: 'GET /api/projects',
  users: 'Checkmarx One IAM: GET /auth/admin/realms/<tenant>/users',
  people: 'Checkmarx One IAM users, and the initiator of every scan (GET /api/scans)',
  git: 'The git hosts under Settings → git connections: commits to the default branch of each scanned repository',
  loc: 'GET /api/sast-metadata: lines of code of each project\'s last completed SAST scan on its primary branch',
  impact: 'MissionZero\'s Impact page: AI Triage and AI Remediation in this tenant',
  snapshots: 'Value Map itself: the figures kept each time the whole history had been read',
};
const PERIOD = 'Months in the period only (In the period = yes)';
const BR = (c) => (c.branches === 'all' ? 'Level = project' : 'Level = branch and Primary branch = yes');

/**
 * The figures one can choose, by group. Each: its rows in the Figures sheet ([figure, breakdown, value, unit, scope]),
 * its logic, and the raw sheets that hold its records. scope: 'period' (follows Since and Branches), 'now'.
 */
export const EXPORT_ITEMS = [
  { id: 'reported', group: 'Findings', label: 'Reported', raw: ['findingsByMonth'], source: SRC.results,
    figures: (c) => [['Reported', '', c.d.reported, 'issues', 'period']],
    definition: 'Every security issue Checkmarx One reported in the period, each once however many scans report it again (one issue: one result of one engine, by its similarity ID). Primary: the primary branch\'s issues; all: each issue once whatever branch reports it. Reported = open + fixed in code + changed away.',
    formula: 'Sum of Reported', rebuild: (c) => `Raw · Findings by month: ${BR(c)}; ${PERIOD}; sum Reported.` },
  { id: 'fixed', group: 'Findings', label: 'Fixed in code, and its share', raw: ['findingsByMonth'], source: SRC.results,
    figures: (c) => [['Fixed in code', '', c.d.fixed, 'issues', 'period'], ['Fixed in code, share', '', c.d.fixedShare, '% of reported', 'period']],
    definition: 'Issues gone from their branch\'s latest scans with nothing like them newly reported in their place: the code was fixed. Each issue once, in the month it went, while it stays gone: one that came back leaves this count (see Reoccurred). An issue whose engine did not run in a scan is never counted as fixed. All: gone from every branch that reported it.',
    formula: 'Fixed in code = sum of Fixed in code. Share = Fixed in code ÷ Reported × 100, to one decimal.', rebuild: (c) => `Raw · Findings by month: ${BR(c)}; ${PERIOD}; sum Fixed in code, and divide by the sum of Reported.` },
  { id: 'changedAway', group: 'Findings', label: 'Changed away, and its share', raw: ['findingsByMonth'], source: SRC.results,
    figures: (c) => [['Changed away', '', c.d.changedAway, 'issues', 'period'], ['Changed away, share', '', c.d.changedAwayShare, '% of issues closed', 'period']],
    definition: 'Issues gone from the next scan, but in that same scan a new issue of the same kind appeared in the same place (the same rule in the same file, or the same vulnerability in the same package): most likely moved or changed code, not a fix.',
    formula: 'Share = Changed away ÷ (Fixed in code + Changed away) × 100, to one decimal.', rebuild: (c) => `Raw · Findings by month: ${BR(c)}; ${PERIOD}; sum Changed away; divide by the sums of Fixed in code and Changed away.` },
  { id: 'reoccurred', group: 'Findings', label: 'Reoccurred, and its share', raw: ['findingsByMonth'], source: SRC.results,
    figures: (c) => [['Reoccurred', '', c.d.reoccurred, 'issues', 'period'], ['Reoccurred, share', '', c.d.reoccurredShare, '% of reported', 'period'], ['Came back (every time)', '', c.d.returns, 'times', 'period']],
    definition: 'Issues that came back in a later scan after they had been fixed in code, each once (in the month it first came back). "Came back (every time)" counts every return: many mean some scans do not report the same results each time.',
    formula: 'Share = Reoccurred ÷ Reported × 100, to one decimal. Came back = every return, summed.', rebuild: (c) => `Raw · Findings by month: ${BR(c)}; ${PERIOD}; sum Reoccurred, and divide by the sum of Reported. Raw · Projects: sum "Came back (times)".` },
  { id: 'open', group: 'Findings', label: 'Open now, by severity', raw: ['openIssues'], source: SRC.results,
    figures: (c) => [['Open now', '', c.d.open, 'issues', 'now'], ...SEVERITIES.map((s) => ['Open now', s, c.d.openBy?.[s] ?? 0, 'issues', 'now'])],
    definition: 'Issues in the latest scan read of each project\'s primary branch, projects removed from Checkmarx One left out. While the history is still being read, the latest scan read so far.',
    formula: 'Count of open issues; by severity, the count of each.', rebuild: () => 'Raw · Open issues: count the rows; by severity, count the rows of each Severity.' },
  { id: 'avgFixDays', group: 'Findings', label: 'Average days to fix', raw: ['projects'], source: SRC.results,
    figures: (c) => [['Average days to fix', '', c.d.avgFixDays, 'days', 'period']],
    definition: 'The average number of days from the scan that first found an issue to the scan it has been gone from since, over the issues fixed in code. One that came back keeps the day it was first found.',
    formula: 'Sum of the days each fixed issue took ÷ the number of fixed issues timed, to one decimal.', rebuild: () => 'Raw · Projects: sum "Days to fix, summed" and divide by the sum of "Issues fixed, timed".' },
  { id: 'findingsByMonth', group: 'Findings', label: 'Month by month', raw: ['findingsByMonth'], source: SRC.results,
    figures: (c) => c.view.months.flatMap((m) => [['Reported', m.month, m.reported, 'issues', 'month'], ['Fixed in code', m.month, m.fixed, 'issues', 'month'], ['Changed away', m.month, m.changedAway, 'issues', 'month'], ['Reoccurred', m.month, m.reoccurred, 'issues', 'month']]),
    definition: 'For each calendar month (UTC) of the scan that showed the change: issues newly reported, fixed in code, changed away and reoccurred.',
    formula: 'For each month, the sum of each column.', rebuild: (c) => `Raw · Findings by month: ${BR(c)}; group by Month and sum each column.` },

  { id: 'people', group: 'People', label: 'People (each once)', raw: ['people'], source: SRC.people,
    figures: (c) => [['People', '', c.d.people, 'people', 'now']],
    definition: 'The people who use the tenant, each counted once: Checkmarx One users and everyone who started a scan. The same email in any case or with a "+tag", and a username that matches an email, are one person. Bots and service accounts are counted apart.',
    formula: 'Count of people after merging.', rebuild: () => 'Raw · People: count the rows.' },
  { id: 'onboarded', group: 'People', label: 'People onboarded (Checkmarx One users)', raw: ['users'], source: SRC.users,
    figures: (c) => [['People onboarded', '', (c.idx.users ?? []).length, 'users', 'now']],
    definition: 'The users of the tenant in Checkmarx One (its IAM), as last read (once a day). A key that may not list users gives none: People then counts scan initiators only.',
    formula: 'Count of users.', rebuild: () => 'Raw · Users: count the rows.' },
  { id: 'initiators', group: 'People', label: 'People who started scans', raw: ['people'], source: SRC.scans,
    figures: (c) => [['People who started scans', '', c.people.people.filter((p) => (p.scans ?? 0) > 0).length, 'people', 'now']],
    definition: 'People (bots left out) who started at least one scan in Checkmarx One.',
    formula: 'Count of people with Scans started > 0.', rebuild: () => 'Raw · People: count the rows with "Scans started" above 0.' },
  { id: 'peopleThisMonth', group: 'People', label: 'New this month', raw: ['people'], source: SRC.people,
    figures: (c) => [['People new this month', '', c.d.peopleThisMonth, 'people', 'now']],
    definition: 'People first seen this calendar month (UTC): the user created, or their first scan, whichever is earlier.',
    formula: 'Count of people whose first seen is in this month.', rebuild: () => 'Raw · People: count the rows with "First seen this month" = yes.' },
  { id: 'bots', group: 'People', label: 'Bots and service accounts, and their scans', raw: ['bots'], source: SRC.people,
    figures: (c) => [['Bots and service accounts', '', c.d.bots, 'accounts', 'now'], ['Scans started by bots', '', c.d.botScans, 'scans', 'now']],
    definition: 'Bots, pipelines and service accounts that start scans in Checkmarx One, counted apart from people (by their names, and an Admin\'s patterns under Developers & licence).',
    formula: 'Count of bots; scans = sum of their scans started.', rebuild: () => 'Raw · Bots: count the rows; sum "Scans started".' },

  { id: 'scans', group: 'Scans', label: 'Scans, every outcome', raw: ['scans'], source: SRC.scans,
    figures: (c) => [['Scans', '', c.d.scans, 'scans', 'period']],
    definition: 'Every scan started in the period, on every branch and with every outcome (completed, failed, canceled).',
    formula: 'Count of scans.', rebuild: () => 'Raw · Scans: In the period = yes; count the rows.' },
  { id: 'failedScans', group: 'Scans', label: 'Failed scans', raw: ['scans'], source: SRC.scans,
    figures: (c) => [['Failed scans', '', c.d.failedScans, 'scans', 'period']],
    definition: 'Scans in the period that Checkmarx One marked as failed.', formula: 'Count of scans with Status = Failed.', rebuild: () => 'Raw · Scans: In the period = yes and Status = Failed; count the rows.' },
  { id: 'scansByEngine', group: 'Scans', label: 'Scans by engine', raw: ['scans'], source: SRC.scans,
    figures: (c) => Object.entries(c.d.engines ?? {}).sort((a, b) => b[1] - a[1]).map(([e, n]) => ['Scans by engine', e, n, 'scans', 'period']),
    definition: 'Scans in the period that ran each engine (a scan with several engines counts for each).', formula: 'For each engine, the count of scans whose Engines include it.', rebuild: () => 'Raw · Scans: In the period = yes; for each engine, count the rows whose Engines contain it.' },
  { id: 'scansByMonth', group: 'Scans', label: 'Scans by month', raw: ['scans'], source: SRC.scans,
    figures: (c) => c.view.months.flatMap((m) => [['Scans', m.month, m.scans, 'scans', 'month'], ['Failed scans', m.month, m.failed, 'scans', 'month']]),
    definition: 'Scans started each calendar month (UTC), and those that failed.', formula: 'For each month, the count of scans, and of failed scans.', rebuild: () => 'Raw · Scans: In the period = yes; group by Month; count the rows, and those with Status = Failed.' },

  { id: 'projects', group: 'Projects & branches', label: 'Projects', raw: ['projects'], source: SRC.projects,
    figures: (c) => [['Projects', '', c.d.projects, 'projects', 'now']],
    definition: 'Projects in the tenant\'s Checkmarx One, removed ones left out.', formula: 'Count of projects not removed.', rebuild: () => 'Raw · Projects: Removed = no; count the rows.' },
  { id: 'activeProjects', group: 'Projects & branches', label: 'Active (scanned in 30 days)', raw: ['projects'], source: SRC.scans,
    figures: (c) => [['Active projects', '', c.d.activeProjects, 'projects', 'now']],
    definition: 'Projects scanned in the last 30 days.', formula: 'Count of projects not removed whose last scan is in the last 30 days.', rebuild: () => 'Raw · Projects: Removed = no and Active = yes; count the rows.' },
  { id: 'dormantProjects', group: 'Projects & branches', label: 'Dormant (not in 90 days)', raw: ['projects'], source: SRC.scans,
    figures: (c) => [['Dormant projects', '', c.d.dormantProjects, 'projects', 'now']],
    definition: 'Projects not scanned in the last 90 days, or never.', formula: 'Count of projects not removed with no scan in the last 90 days.', rebuild: () => 'Raw · Projects: Removed = no and Dormant = yes; count the rows.' },
  { id: 'repoProjects', group: 'Projects & branches', label: 'With a repository', raw: ['projects'], source: SRC.projects,
    figures: (c) => [['Projects with a repository', '', c.d.repoProjects, 'projects', 'now']],
    definition: 'Projects whose repository Checkmarx One knows (a repository address on the project).', formula: 'Count of projects not removed with a repository.', rebuild: () => 'Raw · Projects: Removed = no and Has a repository = yes; count the rows.' },
  { id: 'branches', group: 'Projects & branches', label: 'Branches scanned', raw: ['branches'], source: SRC.scans,
    figures: (c) => [['Branches scanned', '', c.d.branches, 'branches', 'period']],
    definition: 'Branches scanned in the period, each project\'s branches counted apart (main in two projects is two branches).', formula: 'Count of distinct project and branch pairs with a scan in the period.', rebuild: () => 'Raw · Branches: Scanned in the period = yes; count the rows.' },

  { id: 'integrations', group: 'Integrations', label: 'Integrations, and the busiest', raw: ['scans'], source: SRC.scans,
    figures: (c) => [['Integrations', '', c.d.integrations, 'sources', 'period'], ['Busiest integration', c.d.topIntegration ?? '', c.view.integrations[0]?.scans ?? 0, 'scans', 'period']],
    definition: 'The different sources scans were started from, as Checkmarx One records each scan\'s origin (Push Webhook, PR Webhook, the CLI, a scheduled or manual scan…). The busiest started the most scans.', formula: 'Count of distinct Integration values; the busiest is the one with the most scans.', rebuild: () => 'Raw · Scans: In the period = yes; count the distinct Integration values; the one with the most rows is the busiest.' },
  { id: 'scansByIntegration', group: 'Integrations', label: 'Scans by integration', raw: ['scans'], source: SRC.scans,
    figures: (c) => c.view.integrations.flatMap((i) => [['Scans by integration', i.origin, i.scans, 'scans', 'period'], ['Share of scans', i.origin, c.d.scans ? Math.round((i.scans / c.d.scans) * 1000) / 10 : null, '% of scans', 'period'], ['Projects using it', i.origin, i.projects, 'projects', 'period'], ['Scans by bots', i.origin, i.bots, 'scans', 'period']]),
    definition: 'For each source: its scans, their share of all scans, the projects with at least one scan from it, and those started by a bot.', formula: 'Per Integration: count of scans; ÷ all scans × 100; distinct projects; scans with Started by a bot = yes.', rebuild: () => 'Raw · Scans: In the period = yes; group by Integration.' },

  { id: 'developers', group: 'Developers & licence', label: 'Contributing developers', raw: ['developers', 'commits'], source: SRC.git,
    figures: (c) => [['Contributing developers', `${c.usage.days} days`, c.usage.licence.known ? c.usage.licence.developers : null, 'developers', 'window'], ['Bots committing', `${c.usage.days} days`, c.usage.bots, 'accounts', 'window']],
    definition: 'The unique people who committed to the default branch of the scanned repositories in the window, merges and bots left out: how Checkmarx counts contributing developers for the licence. Empty until the git hosts have been read.', formula: 'Count of developers (one person under several emails or logins counted once) with a commit in the window.', rebuild: () => 'Raw · Developers: Bot = no; count the rows. Raw · Commit authors holds each author and repository as read.' },
  { id: 'loc', group: 'Developers & licence', label: 'Lines of code', raw: ['loc'], source: SRC.loc,
    figures: (c) => [['Lines of code counted', `${c.usage.days} days`, c.usage.licence.loc, 'lines', 'window'], ['Projects counted', `${c.usage.days} days`, c.usage.locProjects, 'projects', 'window']],
    definition: 'The lines of code Checkmarx One counted in each project scanned in the window, at its last completed SAST scan on its primary branch; removed projects left out.', formula: 'Sum of Lines of code over the projects counted.', rebuild: () => 'Raw · Lines of code: Counted = yes; sum Lines of code.' },
  { id: 'licenceUsage', group: 'Developers & licence', label: 'Counted, licensed, usage %', raw: ['developers', 'loc'], source: `${SRC.git}; ${SRC.loc}; the licensed number an Admin entered`,
    figures: (c) => {
      const l = c.usage.licence;
      return [['Developers by lines of code', `${l.locPerDeveloper.toLocaleString('en')} lines each`, l.byLoc, 'developers', 'window'], ['Developers counted', '', l.counted ?? null, 'developers', 'window'], ['Licensed', '', l.licensed, 'developers', 'now'], ['Licence usage', '', l.pct, '% of licensed', 'window']];
    },
    definition: 'Counted is the higher of the contributing developers and the lines of code ÷ the lines per developer (15 million unless an Admin changes it). Usage is counted ÷ licensed: over 105% high, 95–105% equal, under 95% low.', formula: 'By lines of code = round up (lines ÷ lines per developer). Counted = max(developers, by lines of code). Usage = counted ÷ licensed × 100, to one decimal.', rebuild: () => 'Raw · Developers and Raw · Lines of code, as for those figures; then the formula.' },

  { id: 'ai', group: 'AI', label: 'Hours saved, noise removed, AI fixes', raw: [], source: SRC.impact,
    figures: (c) => (c.d.ai ? [['AI: hours saved', '', c.d.ai.hours, 'hours', 'since MissionZero first read the tenant'], ['AI: findings cleared as not exploitable', '', c.d.ai.noiseRemoved, 'findings', 'since MissionZero first read the tenant'], ['AI: fixes written', '', c.d.ai.aiFixed, 'fixes', 'since MissionZero first read the tenant'], ['AI: credits used', '', c.d.ai.credits, 'credits', 'since MissionZero first read the tenant'], ['AI: value', c.d.ai.currency, c.d.ai.value, c.d.ai.currency || 'value', 'since MissionZero first read the tenant']] : [['AI: hours saved', '', null, 'hours', 'not known yet']]),
    definition: 'Hours of manual review and fixing saved by AI in the whole tenant since MissionZero first read it, worked out as on the Impact page: findings AI Triage cleared as not exploitable, and fixes AI Remediation wrote.', formula: 'As on the Impact page.', rebuild: () => 'The Impact page has its own download with the records.' },

  { id: 'snapshots', group: 'Snapshots', label: 'Every snapshot kept, with its time', raw: ['snapshots'], source: SRC.snapshots,
    figures: (c) => [['Snapshots kept', '', c.store.snapshots.length, 'snapshots', 'now']],
    definition: 'A snapshot keeps the figures with the time, each time the whole history has been read: the first once it is all read, then after each later reading that found something new, at most one an hour.', formula: 'Count of snapshots.', rebuild: () => 'Raw · Snapshots: one row each.' },
];

const ITEM = new Map(EXPORT_ITEMS.map((i) => [i.id, i]));
export const EXPORT_IDS = EXPORT_ITEMS.map((i) => i.id);

/** The groups and items, for the page's checkboxes. */
export const exportCatalog = () => {
  const groups = [];
  for (const i of EXPORT_ITEMS) {
    let g = groups.find((x) => x.group === i.group);
    if (!g) groups.push((g = { group: i.group, items: [] }));
    g.items.push({ id: i.id, label: i.label, raw: i.raw.map((r) => RAW[r].name) });
  }
  return groups;
};

/**
 * The workbook's sheets for the items chosen.
 * @param {object} c  store, view (valueMapView, with the page's since and branches), people (mergePeople), usage
 *   (the route's usageOf), now, sinceDays (null: since the first scan), progress
 */
export function valueMapSheets(ids, c) {
  const items = ids.map((id) => ITEM.get(id)).filter(Boolean);
  const idx = c.store.index;
  const sinceIso = c.view.since ?? null;
  const scanned = new Set();
  // The period counts whole months, as the page does: from the first day of the month it begins in.
  const fromMonth = sinceIso ? monthOf(sinceIso) : '';
  const monthInPeriod = (m) => !fromMonth || (Boolean(m) && m >= fromMonth);
  for (const s of c.store.allScans()) if (monthInPeriod(monthOf(s.at))) scanned.add(`${s.projectId}\u0000${s.b}`);
  const ctx = {
    ...c,
    idx,
    d: c.view.dashboard,
    branches: c.view.branches,
    primaryOf: (id) => c.store.primaryOf(id),
    inPeriod: (iso) => monthInPeriod(monthOf(iso)),
    monthInPeriod,
    scannedInPeriod: (id, b) => scanned.has(`${id}\u0000${b}`),
  };
  const period = c.sinceDays ? `last ${c.sinceDays} days, in whole months: from ${fromMonth}-01` : 'since the first scan';
  const branchText = c.view.branches === 'all' ? 'all branches' : 'primary branches';
  const asOf = date(c.now.toISOString());
  const read = c.progress?.scans ? Math.round((Math.min(c.progress.walked, c.progress.scans) / c.progress.scans) * 1000) / 10 : null;
  const scopeText = (scope) => (scope === 'period' ? period : scope === 'month' ? 'that month' : scope === 'window' ? `the last ${c.usage.days} days` : scope);
  const figures = [];
  for (const i of items) {
    for (const [figure, breakdown, value, unit, scope] of i.figures(ctx)) figures.push([i.group, figure, breakdown, value ?? null, unit, scopeText(scope), scope === 'period' || scope === 'month' ? branchText : '', asOf, read]);
  }
  const whole = c.sinceDays ? ` The period counts whole months: "last ${c.sinceDays} days" starts on ${fromMonth}-01, the first day of the month it begins in, and "In the period" in the raw sheets says the same.` : '';
  const logic = items.map((i) => [i.group, i.label, i.definition + (whole && i.figures(ctx).some((f) => f[4] === 'period' || f[4] === 'month') ? whole : ''), i.formula, i.source, i.raw.map((r) => RAW[r].name).join(', ') || '—', i.rebuild(ctx)]);
  const rawIds = [...new Set(items.flatMap((i) => i.raw))];
  const sheets = [
    { name: 'Figures', columns: ['Group', 'Figure', 'Breakdown', 'Value', 'Unit', 'Period', 'Branches', 'As of (UTC)', 'History read %'], rows: figures },
    { name: 'How it is calculated', columns: ['Group', 'Figure', 'Definition', 'Formula', 'Source in Checkmarx One', 'Raw sheet', 'Work it out again'], rows: logic, wrap: [2, 3, 4, 6] },
    ...rawIds.map((r) => ({ name: RAW[r].name, columns: RAW[r].columns, rows: [...RAW[r].rows(ctx)] })),
  ];
  return sheets;
}
