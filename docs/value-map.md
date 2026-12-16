# Labs: Value Map

**Labs → Value Map** (from MZ-01.01.24) shows what the tenant's Checkmarx One has been used for since its first scan, and the value it brought. One compact dashboard is on top, with everything at once. The detail is in tabs below, and a value report can be downloaded as slides, PowerPoint or PDF.

Its role needs **Labs** and **Labs: Value Map** (People & roles), plus **Fetch findings**. Admins have them.

## Where it comes from

Everything is read from the tenant's own Checkmarx One, and from the git hosts connected under Settings.

**When reading starts.** Nothing is read until someone first opens Value Map in a tenant. From then on it reads at full speed until the whole history is read, then checks for what is new once a minute:

- **Many at once:** 8 scans' results at once, each on a different branch. A branch's scans are read one after another, oldest first, since each is compared with the one before. As soon as one scan is read, its reader takes the next one waiting anywhere, so a large scan holds up no one.
- **Scan lists:** the projects' scan lists are also read 8 at a time.
- **Back to back:** while history is left to read, each round of up to 45 seconds starts 2 seconds after the last. If a round fails (Checkmarx One down, a key refused), the next waits a minute.
- **People first:** every request is a background request. Anything people are waiting for goes first, so the app stays as quick while Value Map reads.
- **How many at once:** `VALUE_MAP_CONCURRENCY` (1 to 32, default 8) sets how many scans and scan lists are read at once.
- **A scan Checkmarx One fails on holds up nothing** (from MZ-01.01.27). A time-out or a 500 on one scan's results stops only that read. The other readers carry on, and the scan is tried again in the next round. After three tries it is set aside: counted as read, so its branch moves on, and named under the bar. A scan Checkmarx One no longer has (404) is set aside at once. Only when nothing can be read (the key refused, or every read failing) does the round stop, and the next one waits a minute.

**Pause and speed** (from MZ-01.01.29). On the bar, someone who may manage the Checkmarx One integration (an Admin) can control the reading; everyone else sees its state.
- **Pause reading:** stops every call Value Map makes to Checkmarx One within seconds. The scans already being read finish, and nothing more is read, not even on **Read again**, until **Resume reading**. The bar says who paused it and when. A pause is kept through restarts and updates.
- **Speed:**
  - **Full:** 8 at once (`VALUE_MAP_CONCURRENCY`), rounds back to back while history is left.
  - **Gentle:** 2 at once, a round of 20 seconds a minute, for a tenant that should not feel it.
- **Records:** each change is in the audit log and the reading log.

**A cap on requests to Checkmarx One** (from MZ-01.01.31). Value Map counts every request it sends to Checkmarx One, per tenant, over a rolling 5 minutes: each page of results, each list of scans, projects and users, each retry. It never sends more than the cap.
- **Default:** 5,000 requests in any 5 minutes, about 17 a second. That leaves room under a tenant limit of 10,000 per 5 minutes for everything else that uses the key.
- **At the cap,** each new request waits until the oldest of those 5 minutes is more than 5 minutes old. The bar says **waiting for room** in amber. Nothing fails; the reading is only slower.
- **Setting it:** an Admin types it in **At most … requests / 5 min** on the bar: 0 for no cap, or 100 to 100,000. It takes effect at once, also for requests already waiting, and is kept through restarts and updates. Each change is in the audit log and the reading log.
- **Only Value Map:** what people open in the app is never held back by it, and it does not count their requests.
- **What it means in scans:** most scans take one request (up to 500 results a page). At the default cap, Value Map reads at most about 1,000 single-page scans a minute.

**Where the time goes.** Under the bar, for the last 5 minutes:
- the requests sent to Checkmarx One, and the cap;
- the average seconds per scan, with its results and pages;
- how many scans are read at once;
- how long requests waited behind what people were doing;
- how often Checkmarx One asked to slow down (HTTP 429);
- the scans that failed and those set aside, with Checkmarx One's last error.

The pace and the time left count only since this server started, so an update or a restart does not drag them down.

**The reading log** (from MZ-01.01.27). **Download log**, on the right of the bar, saves `value-map-log-<time>.log`: one JSON line per event, with its time.
- **Scans:** each scan read (project, branch, scan id and date, results, milliseconds), each failure (Checkmarx One's status and answer, which try) and each scan set aside.
- **Rounds:** each round (scans read, how long, any error), and each listing of projects and scans, users, lines of code and contributors.
- **Snapshots:** each one kept.

It holds no key or token. It is kept in `value-map/reading.log` in the tenant's folder, and in backups. Over 5 MB it moves to `reading.1.log`, and the one before goes.

What is read, and how often once the history is read:

| What | How often | From |
| --- | --- | --- |
| Projects | every 6 hours | `/api/projects` |
| Each project's new scans, on every branch, any status | hourly | `/api/scans` |
| Each scan's results, oldest first | until all are read, then each new scan | `/api/results` |
| The tenant's users | daily | Checkmarx One's IAM, as Govern reads them |
| Lines of code of each project's last scan on its primary branch | every 6 hours | `/api/sast-metadata` |
| Who committed to the repositories scanned (their default branch) | every 12 hours | GitHub, GitLab, Azure DevOps and Bitbucket, through Settings → Git, read the way cloc-fusion reads them |

**Order of reading.** Every project's **primary branch** is read first: Checkmarx One's main branch, else `main` or `master`, else the branch with the most scans. The other branches come after. The line under the title says how far the reading has got. Each scan is read once; after that, only new scans.

**Storage.** What has been read is kept in `value-map/` in the tenant's folder, and in backups:

- `index.json`: what the page shows;
- one file per project: its scans, and each branch's results as short hashes.

**What each figure means.** Every tile, both charts, every column in the tabs, and the Since, Branches and Window choices have a **?** beside their name. It opens a short definition in a small card under it, and the same ? closes it. The card stays open while the page refreshes. The definitions stay behind the ? even with "Explanations: Shown", since all of them open at once would bury the figures.

**The bar at the bottom of the page** shows how far the reading has got while Value Map is open. It refreshes every 10 seconds while reading, and every minute once everything is read:

- **Progress:** the share read, and about how long is left at the present pace (worked out from the last half hour, within the first minute of reading).
- **Pace:** scans read a minute, and projects' scan lists read a minute.
- **Now:** what is being read at that moment, for example "Reading the results of Payments / main, the scan of 2026-03-02".
- **Steps:** each step with its count, ticked once done:
  - projects;
  - scan lists (projects whose scans are listed);
  - scan results (scans read, of the scans listed plus an estimate for the projects not listed yet, with the primary branches apart);
  - users;
  - lines of code;
  - contributors.
- **Once everything is read:** "Up to date", with when it last read. New scans are read every hour.

**Read again** reads the projects and every project's new scans at once.

## Snapshots

**What is kept.** A snapshot keeps the figures with the time they were read:
- every dashboard tile's figure, for primary branches and for all branches;
- the scans read so far;
- the contributing developers.

**When.** The first snapshot is kept once the whole history has been read. After that, one is kept after each later reading that found something new (new scans are read every hour), at most one an hour. 1,000 are kept, about six weeks at one an hour. They are stored with the rest in `value-map/index.json`, and are in backups.

**What changed.** With **Since: the first scan**, a tile shows **▲** or **▼** and a number beside its figure: how far it moved since the last snapshot that differs from now. Point at it for that snapshot's time. The line under the title says when the last snapshot was kept, and how many are kept.

**The Snapshots tab** lists every snapshot, newest first, for the branches chosen. Each figure has its change from the one before in brackets. **Export CSV** saves them.

## The findings lifecycle

Each result is followed from one scan of its branch to the next scan of that branch that ran its engine. A result whose engine did not run in a scan is carried over, never counted as fixed.

**Each issue counts once, in its latest state** (from MZ-01.01.34). An issue is one result of one engine, known by Checkmarx One's similarity ID. So the counts always add up: **Reported = Open now + Fixed in code + Changed away**, on the primary branches and per project.

| Count | Meaning |
| --- | --- |
| **Reported** | An issue seen for the first time, counted once however many scans and branches report it. An issue that changed away is reported again under its new identity. |
| **Fixed in code** | Gone, with nothing like it newly reported in its place, and still gone. It counts in the month it went. If it comes back, it leaves "fixed" again (and that month's count drops). |
| **Changed away** | Gone, but something like it was newly reported in the same scan. "Like it" means the same rule in the same file (SAST, KICS and the rest), or the same vulnerability in the same package whatever its version (SCA, containers). The code moved or changed, so Checkmarx One could not match the two. It is the same issue under a new identity, not a fix. |
| **Reoccurred** | Came back on a branch after it was fixed in code there: each issue once, in the month it first came back, however many times it came back. Its share is of the issues reported. |
| **Came back** | Every time an issue came back, counted (per project, in the Projects tab and the workbook). Many returns for few issues mean that project's scans do not report the same results each time: part of the code, or an engine, missing from some of them. Value Map then names the projects under the bar. |
| **Open now** | What the last scan of each primary branch reports, by severity. |
| **Days to fix** | On average, from when an issue was first found to the scan it has been gone from since, over the issues fixed in code. One that came back keeps the day it was first found. |

**With all branches,** an issue is fixed in code only once no branch reports it any more.

**Why it changed.** Until MZ-01.01.33 every time an issue went from a scan it was "fixed", and every time it came back it "reoccurred". In a project whose scans drop and bring back the same issues, one tenant saw 2,737 issues reported but 170,158 "fixed" and 169,067 "reoccurred". Fixed in code could reach more than 100% of reported.

**Counted again once.** A history read under the old counting is read again from Checkmarx One when MZ-01.01.34 first starts. The projects, scans, users, lines of code and contributors are kept, and the snapshots too. The bar says "Counting again" until it is done, within the cap on requests. Snapshots taken before are marked as counted the old way: no change is shown against them.

**Since** narrows the period: the first scan, 12 months, 90 days or 30 days.

**Branches** chooses what counts:

- **primary**: each project's primary branch;
- **all**: every branch, each issue still counted once per project.

## The dashboard

| Tile | What it shows |
| --- | --- |
| Lifecycle | Findings reported, fixed in code (and the share of reported), changed away, reoccurred, open now (with a severity bar) and days to fix. |
| Scans | Scans (and how many failed). |
| Projects | Projects (active: scanned in the last 30 days; dormant: not for 90 days). |
| Branches and integrations | Branches, and integrations: where scans came from, as Checkmarx One records each scan's source (CLI, GitHub, Jenkins, the web app and so on). |
| People and bots | People onboarded, and bots (see [People and bots](#people-and-bots)). |
| Developers and licence | Contributing developers, and licence usage. |
| AI | AI hours saved, from the [Impact page](impact.md). |

Two compact charts follow:

- the lifecycle month by month;
- scans month by month, by integration.

## The tabs

| Tab | What it lists |
| --- | --- |
| **Findings lifecycle** | Month by month. |
| **Projects** | Each project with its primary branch and counts. Open one for its branches. |
| **Scans & branches** | Every branch scanned: scans, how many have been read, open results, and its first and last scan. |
| **Integrations** | Scans, share, projects, scans by bots, and first and last use; the engines run; projects connected to a repository. |
| **People & bots** | People one each, and bots and service accounts apart. |
| **Developers & licence** | Contributing developers and licence usage (below). |
| **Snapshots** | The figures kept with their time, newest first, each with its change from the snapshot before (below). |
| **Value report** | The slides (below). |
| **Download data** | Every figure as a workbook, with how it is worked out and the raw records behind it (below). |

Each tab has **Export CSV**.

## People and bots

People come from the tenant's Checkmarx One users and from scan initiators. One person counts once:

- the same email in any case, or with a "+tag", is one person: `john+ci@acme.com` is `john@acme.com`;
- a username that is an email's name part is that person: `jdoe` and `jdoe@acme.com`;
- so is a username with an address learned for it (Settings → Initiator addresses).

**Bots and service accounts** are counted apart, and the dashboard gives their number. They are:

- `[bot]` accounts;
- CI and build systems (Jenkins, GitHub Actions, Azure Pipelines and others);
- Dependabot and Renovate;
- Checkmarx One's `service-account-…` users for API keys;
- no-reply addresses;
- names that are only an id.

## Contributing developers and licence

**Contributing developers** are the unique people who committed to the repositories the tenant scans in the last **90 days**. The window can be widened to 180 days or 12 months.

**How they are read.** The way cloc-fusion reads them, with the same engine the calculator's Count from git uses (`src/cloc-fusion/`), through the git connections under Settings → Git (GitHub and GitHub Enterprise, GitLab and self-managed GitLab, Azure DevOps Services and Server, Bitbucket Cloud and Data Center). For each repository scanned in the last 12 months:

- **Finding it.** It is found in its organisation's list on its host, which gives its default branch, as the host says. The organisation is a GitHub organisation, a GitLab group (subgroups included), an Azure DevOps organisation or collection, a Bitbucket workspace or a Bitbucket Data Center project. Each organisation is listed once.
- **Any address form.** The repository is found from any form its address takes: https or SSH (`git@…`, `ssh.dev.azure.com`), `.visualstudio.com`, GitLab pages (`/-/tree/…`), a GitLab served under a path, Bitbucket's `scm/` and `projects/…/repos/…` pages, and names with spaces.
- **Which commits.**
  - Only the commits of its **default branch** in the window are read.
  - The **committer's date** decides the window, so a rebased or cherry-picked commit with an old author date still counts.
  - **Merge commits are left out**: someone who only merges is not a contributing developer.
- **Reading every page.** Every page is read as the host gives it. Rate limits and server errors are retried, and an empty repository is read as having no commits.
- **Not found.** A repository on a host with no connection, or not in its organisation's list, is counted as not found.

**One each, bots apart.**

- **One person.** One person is one email address, in any case and without a "+tag". GitHub's private addresses (`…@users.noreply.github.com`) count by the login inside them. A login and an email with the same name part are one person when only one email has that name part.
- **Bots** are counted apart and are not developers:
  - the ones cloc-fusion knows: `[bot]` accounts, Dependabot, Renovate, GitHub Actions, Snyk, Greenkeeper, Azure Pipelines, GitLab's bot, semantic-release, Mergify, Codecov, Jenkins, WhiteSource and Mend;
  - names that are plainly a bot or a pipeline;
  - the Admin's own patterns (**Also bots**, for example `svc-*` or `*jenkins*`).
- **Domains never count.** An address is judged by its name part only, so a word in a domain (`jane@build.acme.com`) never makes a person a bot.

**The code fence.** One contributing developer covers up to **15 million lines of code**. An Admin can change that figure. Code beyond that counts more contributing developers. Usage is given both ways:

- **by developers**: the contributing developers in the window;
- **by lines of code**: the lines of code of each project scanned in the window, at its last primary-branch scan, ÷ the lines per developer, rounded up;
- **counted**: the higher of the two.

**Licence usage.** An Admin gives the licensed number of contributing developers (someone who may manage the Checkmarx One integration; it is recorded in the audit log). Usage is counted ÷ licensed:

- **High**: over 105%;
- **Equal**: 95–105%;
- **Low**: under 95%.

## The value report

**Value report** draws 16:9 slides in the template of the Cx Credits Calculator's summary: a dark header band, the customer's name and the slide's title, the page number, KPI cards and charts, and the date in the footer. Choose the slides, give the customer's name and who prepared it. The slides are:

1. the cover;
2. value at a glance;
3. findings month by month;
4. how the platform is used;
5. contributing developers and licence;
6. what AI did;
7. projects;
8. next steps (written from the figures).

**Preview** shows the slides on the page. **Download PowerPoint** and **Download PDF** save them:

- **PowerPoint**: one picture per slide, with each slide's points in its notes;
- **PDF**: one picture per page.

Both are made in the browser from the figures on the page. Nothing is sent anywhere.

## Download data

**Download data** (from MZ-01.01.31) saves the figures you choose as one workbook, `value-map-data-<time>.xlsx`, for Excel, LibreOffice or Google Sheets. It is written by the MissionZero server itself, with nothing sent anywhere else.

**Choosing.** A checkbox for each figure, in groups: Findings, People, Scans, Projects & branches, Integrations, Developers & licence, AI and Snapshots. All are chosen at first; a group's own box chooses or clears the whole group. The figures follow **Since** and **Branches** at the top of the page, as the dashboard does.

**The sheets:**
1. **Figures:** one row per figure (and per severity, engine, integration or month where it has a breakdown): its value, unit, period, branches, when it was worked out, and how much of the history had been read.
2. **How it is calculated:** for each figure chosen, its definition, the formula, where it comes from in Checkmarx One (the API), the raw sheet that holds its records, and how to work it out again from that sheet.
3. **Raw · …:** one sheet per kind of record the figures chosen use, with a header row, filters on and real dates.

| Raw sheet | One row per | Used by |
| --- | --- | --- |
| **Scans** | scan: project, branch, primary or not, started, month, in the period, status, engines, integration, started by, by a bot | scans, failed, by engine, by month, integrations |
| **Projects** | project: removed, created, repository, primary branch, scans, last scan, active, dormant, the findings counts, days to fix (summed and timed), open by severity | projects, active, dormant, with a repository, days to fix |
| **Branches** | branch of a project: primary or not, scans, completed, read, first and last scan, scanned in the period, open | branches scanned |
| **Findings by month** | project and month (level "project": each issue once, every branch), and branch and month (level "branch") | reported, fixed in code, changed away, reoccurred, month by month |
| **Open issues** | open issue on a primary branch: engine, severity, first found, its ID | open now |
| **People** / **Bots** | person or bot, each once: emails, usernames, found as, first seen, last scan, scans, integrations | people, who started scans, new this month, bots |
| **Users** | Checkmarx One user: username, email, names, created | people onboarded |
| **Developers** / **Commit authors** | contributing developer in the window; author and repository as read from the git hosts | contributing developers |
| **Lines of code** | project: lines, the scan counted, counted in the window or not | lines of code, licence usage |
| **Snapshots** | snapshot, with each figure it kept | snapshots |

**Working a figure out again.** For example, **Fixed in code** with primary branches: in **Raw · Findings by month**, keep Level = branch, Primary branch = yes and In the period = yes, and sum **Fixed in code**. With all branches, keep Level = project instead. Every figure's own rule is in **How it is calculated**. The tests work out the findings, scans, integrations, projects and people figures again from their raw sheets and check they match.

**What is kept as counts.** Value Map follows each issue from scan to scan but keeps, for fixed, changed away and reoccurred, the counts per project, branch and month, not a row per issue. Open issues are one row each, by their Checkmarx One similarity ID (hashed). AI figures come from the Impact page, which has its own download.
