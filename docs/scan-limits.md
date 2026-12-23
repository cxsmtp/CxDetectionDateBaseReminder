# Scan limits (beta)

**Scan limits hold each person to a number of Checkmarx One scans running and queued at once.** Checkmarx One has no such limit per person: one developer, a pipeline or a bot can fill the tenant's queue and everyone else waits. Scan limits read the scans running and queued in the tenant, know each one's person by their email address, show who is past their limit and, only once an Admin switches it to **Enforce**, cancel the scans past it in Checkmarx One.

It is in **Labs → Scan limits** while it is in Beta. It needs no activation code.

**Contents**
1. [Who can do what](#who-can-do-what)
2. [Every scan has a person, by email address](#every-scan-has-a-person-by-email-address)
3. [The limits](#the-limits)
4. [Report only and Enforce](#report-only-and-enforce)
5. [Which scans are cancelled](#which-scans-are-cancelled)
6. [The page](#the-page)
7. [Safety by design](#safety-by-design)
8. [Checkmarx One APIs used](#checkmarx-one-apis-used)
9. [Known limits](#known-limits)

---

## Who can do what

| Role | Sees the page | Changes the limits, switches Enforce |
|---|---|---|
| Admin | yes | yes (**Scan limits: manage**) |
| Security Analyst | yes (**See Labs** and **Labs: Scan limits**) | no |
| Security Champion, User | no, unless an Admin ticks **Labs: Scan limits** on their role | no |

**Scan limits: manage** is an Admin permission (People & roles, group *Labs*), because Enforce cancels scans in Checkmarx One. Giving an unresolved person an address needs **Tag initiator addresses**, as on the Workbench.

## Every scan has a person, by email address

A scan's initiator is whatever started it: a username (`cx-julian-chuan`), an address (`Julian.Chuan@acme.io`), a service account or a bot. Scan limits turn each one into the person's **email address**, with what CxMissionZero already reads for the Workbench, in this order:

1. **Settings → Initiator addresses**: an address given by hand for that initiator.
2. **An address**: an initiator that is already an address, in any case.
3. **The tenant's users**: the users CxMissionZero reads from Checkmarx One's IAM (the same list the Workbench uses, read again every 15 minutes), matched by username, by the part of the address before `@`, and by first and last name. When the server's key may not read the IAM directory, the tenant's users are read from the users list (`users/v2`) instead.
4. **Addresses found before** for that initiator.
5. **The default domain** under Settings → Initiator addresses, when one is set.

So `cx-julian-chuan`, `julian.chuan@acme.io` and `Julian.Chuan@acme.io` are one person, **Julian Chuan · julian.chuan@acme.io**, held to one limit. The People table shows the other names each person's scans were started under (**Also as**).

Bots (`dependabot[bot]`, `renovate`, `github-actions`, names ending in `-bot`) are shown as **Bot**, not as missing an address. A verification rescan CxMissionZero starts for a developer counts for that developer.

An initiator that none of these resolves is marked **No address**, and the figures line counts them (**Without an address**). **Give an address** on that row picks one from the tenant's users (or types one); it is saved under Settings → Initiator addresses for every name that person's scans were started under, so the Workbench and reminders use it too. Until it has one, the person is held to the limit for all users under their initiator name.

## The limits

- **All users**: the limit everyone is held to unless they have their own. **Limit** with numbers, **Unlimited**, **Blocked** (no scans at all) or **No limit**.
- **People with a limit of their own**: chosen from the tenant's users by email address (a bot or a service account by its name). Their own limit replaces the one for all users: a higher one for a release account, **Unlimited** for a bot, **Blocked** for someone who must not scan.
- **Whole tenant** (optional): at most so many across everyone, after each person's own limit. Unlimited people are not counted towards it.

Each limit has three numbers, each optional: **Running**, **Queued** and **Total** (running and queued together). An empty box is no limit on it; `0` allows none.

**Options**
- **Never cancel a scan that is already running**: only queued scans are cancelled.
- **Email the person when a scan of theirs is cancelled** (off by default): a short email naming the scan, the project and branch, and why.
- **Leave a new scan alone for** 60 seconds by default: a queued scan younger than this is counted but never cancelled, so a pipeline that starts a few scans together is not caught half way.
- **Check every** 60 seconds by default (30 to 3600).

## Report only and Enforce

**Report only** (the default) changes nothing in Checkmarx One. The People table marks each scan past a limit with **Would be cancelled** and why, and Activity lists each one once. Keep it until the scans it would cancel are the ones you expect.

**Enforce** cancels those scans in Checkmarx One at every check. Switching it on asks first and says how many scans are past a limit now (they are cancelled at once). **Report only** switches it off again at any time. Who switched it, and when, is shown at the top and written to the audit log.

## Which scans are cancelled

For each person, oldest scans first:
- past a **running** limit, the newest running scans beyond it;
- past a **queued** limit, the newest queued scans beyond it;
- past a **total** limit, queued scans first (newest first), then running ones;
- **Blocked**: all of them, newest first.

Then the **whole tenant**'s limit, over the scans left. A queued scan younger than the grace period, and with *Never cancel a scan that is already running* a running one, is never chosen. Each cancel says why: `julian.chuan@acme.io (limit for all users) has 2 running, limit 1`.

## The page

- **The top**: when the scans were last read, **Report only / Enforce** and **Check now**; a line saying which mode it is in.
- **The figures line**: running, queued, people scanning, past a limit, without an address, and the tenant's users the addresses are resolved with.
- **People**: one row per person (by address), with running, queued, their limit and whose rule it is (**own** or **all users**), and a status (**Within the limit**, **N past the limit**, **Unlimited**, **Blocked**, **No limit**). Click a row for its scans: project, branch, where it came from, who started it and how long ago, and, for a scan past the limit, why. Search, sort and filter from each heading, **Export CSV**. People with a limit of their own are listed even with nothing running.
- **Limits**: the limits and options above (read only without *Scan limits: manage*).
- **Activity**: the last 500 decisions: scans past a limit (each once), cancels and failed cancels, saved limits, Enforce on and off. **Export CSV**.

## Safety by design

- Nothing runs until a limit is saved, and nothing is cancelled until an Admin switches to Enforce.
- It reads with the server's own Checkmarx One key, once a check (at most every 30 seconds), in the background. Opening the page reads again only when the last read is more than 20 seconds old.
- A cancel that fails is noted under Activity (with Checkmarx One's answer) and tried again at the next check; it never stops the others.
- After cancelling, the scans are read again, so the page shows what is left.
- Every saved limit, every switch and every cancel is in the audit log; the limits and the last 500 decisions are kept in `scan-limits.json` in the tenant's state folder (so they are in backups). Each tenant has its own.

## Checkmarx One APIs used

| What | Call |
|---|---|
| Scans running and queued | `GET /api/scans?statuses=Running&statuses=Queued&limit=100&offset=…` |
| Cancel one | `PATCH /api/scans/{id}` with `{"status":"Canceled"}` |
| The tenant's users | `GET {IAM}/auth/admin/realms/{tenant}/users` (the Workbench's directory), else `GET {IAM}/auth/realms/{tenant}/users/v2?first=…&max=100` |

The key needs to see the tenant's scans and to update them (cancel). To read the users it needs the same IAM access as the Workbench's directory; when that is refused, the users list is tried.

## Known limits

- It acts after a scan has started: a scan past the limit runs (or waits in the queue) for up to one check interval before it is cancelled. It cannot stop a scan from being submitted.
- A cancelled scan has to be started again by its person or pipeline; nothing queues it again later.
- Scans are read up to 5,000 running and queued at once.
- An initiator name shared by several people (a shared service account) is one person here: give it its own limit.
