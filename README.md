# CxMissionZero

**Act on Checkmarx One findings, follow them up to zero, and prove every credit.** CxMissionZero shows which vulnerabilities have sat unfixed and for how long, and emails each developer *their own* findings. Developers can then triage and fix them with Checkmarx One AI straight from that email, with every credit accounted for.

Self-hosted, one container, nothing to install for developers.

> <span style="color:#065f46">**On premise, your data stays yours.** Runs on your own servers and sends your data to no one: it connects only to the services you connect it to (Checkmarx One, your email server and any code host you add; and, only when an Admin checks for or installs updates, the registry its own image comes from). No telemetry, no analytics, nothing calls home, and you can monitor its traffic to check.</span>
>
> **An independent project, not a Checkmarx product.** Free for Checkmarx One customers to use inside their own organisation ([PolyForm Internal Use 1.0.0](LICENSE)). It comes as is, with no warranty and no promise of support or fixes, and neither its author nor Checkmarx is responsible for how it is used or for any credit discrepancy. Its credit figures and audit reports are supporting information only, never evidence in a dispute with Checkmarx. Using it means accepting the [terms of use](TERMS.md), which an Admin accepts for the organisation at the first sign-in.
>
> **Works until 31 March 2027 (UTC).** CxMissionZero (and the standalone calculator built from it) stops at the end of 31 March 2027, UTC, until the product activation code is entered: one key for everyone, from Bhawani Singh. (Releases from MZ-01.00.93 to MZ-01.01.09 stop at the end of 31 December 2026.) Admins see a banner from 2 March. Nothing is deleted and backups go on ([the product licence](docs/activation-codes.md#the-product-licence-cxmissionzero-stops-after-31-march-2027)).

| You get | How |
| --- | --- |
| **Know what is ageing** | Every project's findings bucketed by first detection (≤ 30, 31–60, > 60 days), streamed in as they are read. **Stop** part-way keeps what has loaded, ready to use. |
| **SLAs (Beta)** | Days to fix each severity: what is past its SLA and due within 7 days, in total and per project, and one escalation email per finding that goes past it. |
| **Narrow by application** | Load only the projects of one or more Checkmarx One applications, alone or with chosen projects and people: the fastest fetch for one team. |
| **One branch, counted once** | **Branch** on the Workbench: each project's primary branch only (as set in Checkmarx One, else main, else master), so a vulnerability scanned on several branches is counted once, from loading findings to reports, credits, rescans, scheduled runs and the Cx Credits Calculator's projections. **Every branch** counts them all. Projects whose scan counted **no lines of code** are left out (untick to keep them), and projects with **no open findings** can be left out too. |
| **Focus on the engines that matter** | **Engines** on the Workbench: **SAST** and **SCA** (what Checkmarx One AI Triage and Remediation work on) unless you tick IaC, Containers, API Security or Secrets too. Only their findings load, and the counts, reports (which say their engines at the top), reminders, tracked reports, scheduled runs, credits and the Cx Credits Calculator's projections follow the same choice. |
| **Go after one weakness** | **Find a vulnerability** on the Workbench (*SQL injection*, *SSRF*, *CWE-89*, several at once): only its findings load, from every project that has them, and reminders, AI triage and remediation and credits then act on those alone. |
| **The right person, only their projects** | Reminders go to whoever ran each project's latest scan, by email, as a summary or one per project. The server refuses any email that would show someone a project they did not scan. |
| **Fix from the inbox** | An interactive report in every email: the top 300 findings, worst first, 50 a page, with search and a filter on every heading reaching every finding of the project (up to 10,000). **Triage** and **Remediate** with Checkmarx One AI, see the verdict, open the pull request. **Remediate all critical / high / all** runs AI Remediation on every confirmed finding the project's allocated credits cover. Every fix comes from Checkmarx One AI Remediation: the report never writes one of its own. Developers pick their IDE once (VS Code, Cursor, Kiro, Windsurf, Antigravity, JetBrains). Then every finding is **Open in …** and **Apply AI fix**, one click each: the fix Checkmarx One AI Remediation wrote lands in their own checkout, even when there is no pull request. |
| **Credits under control** | A credit pool, and per-project allocations, given on the Workbench or on Credit Control. Every action re-checks Checkmarx One twice first and stops if anyone changed the findings meanwhile. Triage and remediation are allocated and run on their own, with one smart button each on a report, chosen from the findings' severities and the credits held (**Triage critical & high**, **Triage all**), gold when the credits cover it. Never two requests for one vulnerability, and unused credits are taken back. |
| **The right branch, named** | The Workbench names the branch each project's findings come from, and why; choose another for one project from its menu, or one branch (or pattern) for every project. **Settings → Primary branches** reads what GitHub, GitLab, Azure DevOps and Bitbucket protect for each repository, suggests a primary branch where Checkmarx One has none, in an order Admins set, and lets an Admin write it to Checkmarx One. |
| **Credits for Fusion, by the plan** | **Credits → Fusion credits**: credits for Fusion scans only, per project, by the Cx Credits Calculator's Fusion plan (2 credits per 10K lines with Opus 5.5, 2.5 with Opus 4.7, 1.5 with Haiku; Admins set the rates). Allocate the plan and schedule its scans in one click each, on the branch you choose; Admins and Security Analysts are emailed when lines of code grow past the credits, and Fusion is paused in Checkmarx One when a project's credits are spent. |
| **Value Map (Beta)** | **Labs → Value Map**: what the tenant's Checkmarx One has been used for since its first scan, and the value it brought. One dashboard and tabs: findings reported, fixed in code, changed away (the code changed, not fixed) and reoccurred, by project and branch; scans, integrations and engines; people onboarded (one each) and bots; contributing developers in 90 days to 12 months and licence usage by developers and by lines of code (high, equal, low); and the value report as slides, downloaded as PowerPoint or PDF ([Value Map](docs/value-map.md)). |
| **Govern the credits (Beta)** | **Labs → Govern**, with its activation code: a budget of AI credits on each person, group, project or application, what Checkmarx One reports each of them used, alerts near and over the budget, credit requests to approve, and, only for budgets set to Enforce, a person's AI roles (with Checkmarx One's AI access control, only the right to start AI Triage or AI Remediation) or a project's Auto Triage and PR remediation taken away at the limit and put back afterwards. A built-in Security Champion role runs it; every change is reversible and audited ([Govern](docs/govern.md)). |
| **Scan limits (Beta)** | **Labs → Scan limits**: how many Checkmarx One scans each person may have running and queued at once, for all users, for named people and for the whole tenant. Every scan's initiator is resolved to the person's email address from the tenant's users, so a username and an address are one person. **Report only** shows what is past a limit; **Enforce**, switched on by an Admin, cancels the newest scans past it in Checkmarx One, each in the audit log ([Scan limits](docs/scan-limits.md)). |
| **See the way to zero** | One slim line on the Workbench: how many projects are at zero, and Detect → Triage → Remediate → Fix → Verify with a count at each stage. The stage to act on next is highlighted, and one click opens what moves it on. |
| **Prove it with a rescan** | When a tracked scope's findings are all dealt with, the developers who fixed them get the **Rescan** button first (24 hours to 14 days, 48 by default). If they don't, CxMissionZero rescans in Checkmarx One on their behalf and tells them. Either way it shows what is really fixed, which fixes did not work, and what is new. Then it starts the next round, for example medium and low, until everything is at zero, and keeps watching it stays there. |
| **Updates itself** | Settings → Update & recovery: update to any published version (or back) in one click, or let it auto-update in a quiet hour. Each download is checked against the image's digests, a backup is taken first, and a version that does not start is rolled back by itself. Nobody signs in to the server. For the rare release that needs a new base image, an optional update companion (Beta) replaces the whole container from the same page. |
| **Prove the return** | The **Impact** page shows the hours AI saved, the money they are worth after credits, the findings AI showed not exploitable, and time to fix with AI against by hand. It also tracks the security debt week by week and when it reaches zero at the current pace. The CISO tab has six figures and one chart; the AppSec tab has every project. A one-page summary can be downloaded, or emailed each month. Money is shown in any country's currency, and each person can choose their own. Every figure says how it was worked out, and a fix counts only once Checkmarx One no longer reports it ([impact](docs/impact.md)). |
| **Project a customer's credits** | **Cx Credits Calculator** (menu group *Credits*; for Admins, and any role an Admin gives its permission to). From MZ-01.01.13 it runs on its own, at its own address with its own sign-in: it is off until an Admin gives that address under Settings → Beta features, and the menu then opens it there (the calculator built into CxMissionZero is muted; `CALCULATOR_BUILTIN=on` brings it back on a server). One click reads the Checkmarx One tenant and writes the report: the credits to triage and remediate today's backlog, plus the findings the last 12 months' trend says are still to come (2% fewer over a year as teams adopt AI), and more SAST findings found once Fusion is on (5% by default), each changeable. It reads up to 10,000 projects, or the number set in **Projects to read** (up to 50,000); a panel on the right names each project as it is read, and the figures fill in from the first projects in, so the severities, the period and the prices can be tried while it reads. **Include scans from** counts only the scans from the origins ticked (Jenkins, GitHub Actions, the CLI, the web portal…), and every setting at the top waits for one **Apply**, which asks before reading Checkmarx One again. Narrow it, as on the Workbench, to applications, groups, initiators, scan frequency, criticality or project names with wildcards. Fusion scans are planned by lines of code, criticality and how often each project is scanned, with each model's credits per 10K LOC (two exports can stand in for a tenant this server is not connected to). The report puts the answer first, says what was read live and when, and keeps every figure in an appendix; a **?** beside each figure, a closed section in the report and the PDF summary's appendix show how each number is calculated; it comes in the page's language, opening light (dark a click away), can be emailed from the page, and is kept to download again ([Cx Credits Calculator](docs/credit-projections.md)). **Download standalone calculator** gives the whole calculator to anyone, blank: run it with Node.js (`node cx-credits-calculator.mjs`) and it reads Checkmarx One with their own API key, kept to that computer and in memory only, with git tokens beside it for Fusion · from Git, at the same address every run so its saved customers come back; **HTML only** gives one file that runs in any browser from the two exports. Both make the same reports. Three Fusion tabs, one estimate in the credits at a time (so code is never counted twice; the report can show them side by side): **Fusion · Checkmarx One** for projects in Checkmarx One, **Fusion · from Git** for code measured with the built-in engine of cloc-fusion (MIT, 1.3.2): every repository across the Admin's git connections and one or more read-only tokens typed for one run (never kept; GitHub, GitLab and Bitbucket recognised from the token), by organization or everything a token can see, with git or the platform's API; for each, its code lines counted as cloc counts, its commits on the default branch in the last year (so how often it changes, which sets its Fusion scans as on the existing customer tab) and its developers in the last 90 days (counts only, never names or emails). and **Fusion · cloc-fusion**: **Download cloc-fusion** gives the customer the same engine as one HTML file to run where the code is, and **Import a cloc-fusion report** reads what it writes; cloc results still work (drop the JSON or CSV files cloc writes, one repository each or many with --by-file); documentation and data languages left out unless ticked. **Leave Fusion out** for a customer not taking Fusion makes Triage & remediation's Fusion figure 0%. The report can also list each project's open vulnerabilities by severity. Fusion models start with those Checkmarx One offers (opus-4.7, haiku-4.5, opus-5.0, opus-5.5, mythos-5.1), their credits per 10K LOC typed in. The **Impact** tab (held back behind an activation code while it matures) shows what the credits give back: hours developers no longer spend triaging and fixing, the expert code review Fusion's frontier models replace, flaws found earlier, the breach cost avoided, what the credits cost and the return, also in the report and on the PDF's fourth slide. |
| **Help built in** | **Get help** at the bottom of the sidebar: submit a support case or request an enhancement. Each gets a number by email (SUP-0001, ENH-0001). The person can follow it and talk with the support team, who answer, move it on and mark it completed, with an email at every step. On an offline server, an Admin can send Get help by email to a set address instead ([support](docs/support.md)). |
| **Hands-off, if you want** | For teams that don't want one more tool to look after: set it up once in four questions (Settings → Hands-off). MissionZero then reminds developers on its own and emails a short weekly status with buttons: send now, pause, resume, stop. People can also reply with one word, such as PAUSE or RUN. Nobody has to sign in ([hands-off](docs/hands-off.md)). |
| **Says what is wrong, and how to fix it** | When the email server, Checkmarx One or a git host does not connect, the page says why in one sentence and gives the steps that fix it: a port and TLS setting that do not match, Microsoft 365 with SMTP sign-in turned off, a Gmail App Password, a key copied in two pieces or its ID pasted instead, a company proxy, a token without the right scopes. An uploaded .env file is checked line by line first: a mistake is listed with how to fix it and never replaces a working setting ([troubleshooting](docs/troubleshooting.md)). |
| **Looks after itself** | Every 5 minutes it checks Checkmarx One, the email server, its automatic runs and its error rate. It puts back the last working connection, signs in again, or goes back to the previous version if a new one broke something (never for an outage on Checkmarx One's or the mail server's side). It emails the administrators, and with auto-update on it raises a support case for them to forward to the maintainer. They close it with a link or a reply. If the service is stopped, killed or crashes, it backs up first and emails the administrators the encrypted copy with how to restore it. With a backup mailbox (`BACKUP_EMAIL`), every backup goes there too, and a new server restores the newest one by itself on its first start ([hands-off](docs/hands-off.md), [backups](docs/audit-and-backup.md)). |
| **Your brand in demos** | Each Admin and Security Analyst can set their own names, logo and colours under Settings → Your branding. The reports and reminders they make then carry them, while everyone else keeps the organisation's. Permissions decide who sees the Branding and Activation codes pages. People & roles shows each person only their own level and below, so analysts never see who the Admins are. Roles can be renamed (Security Analyst and User too), duplicated as a starting point, and compared with **Show only the differences** ([branding](docs/branding.md)). |
| **Hands-off follow-up** | **Act → Automation**: age limits for each severity, a focus on chosen applications, tags or projects, reminders on chosen days at a set time (or every so many minutes), a preview of who would get what before it is turned on, and a reminder email branded like the portal whose words anyone allowed can edit. It never nags twice. Tracked reports measure progress and send follow-ups. The Dashboard's figures add up (tracked = awaiting triage + confirmed + closed), count each AI credit once, and call a finding new only when it was first found after the report was saved. |
| **Proves it is genuine** | Every release's file list is signed by this repository's release workflow (a GitHub build attestation, logged by Sigstore). The server checks its own files and that signature at start, every 6 hours and before any update, and installs only what was built here. Settings → Update & recovery shows the commit and workflow run it came from; anyone can check it with `gh attestation verify` ([software integrity](docs/integrity.md)). |
| **Forgotten passwords, safely** | **Forgot your password?** on the sign-in page emails a one-time link to the account's own address, at the server's own address: it works once, for 30 minutes, never says whether an address has an account, is limited per person and per network address, signs the account out everywhere and is confirmed by email. Admins choose who may use it, and edit anyone's profile (email included, with both addresses told) from People & roles ([sign-in and passwords](docs/sign-in.md)). |
| **Two-step sign-in and single sign-on** | A six-digit code from an authenticator app after the password, turned on by each person (a QR code made in the page, ten recovery codes) or required for everyone by an Admin. And single sign-on with your identity provider over OpenID Connect (Microsoft Entra ID, Okta, Keycloak, Google…): the ID token is verified on the server, people must already be in People & roles unless an Admin chooses otherwise, and passwords keep working unless an Admin keeps them for Admins only. Both off by default; nothing is loaded from the internet ([sign-in and passwords](docs/sign-in.md)). |
| **Accountable** | A hash-chained audit log of every credit and change, a user activity log of what each person opened and did (field names only, never what they typed), role-based access, one-file backups, and a privacy-safe troubleshooting log. |
| **Easy to work in** | Nine looks to choose from: the calm command-center look by default (warm paper or night ink, a dark menu console, headings and figures in Fraunces), or Cabin (a luxury car's cockpit at night), Circuit (a sports car's gauges), Residence (a grand hotel), Chronometer (a fine watch), Signal, Studio, Atelier and Classic, with buttons that stand off the page; the Admin sets the organisation's look under Branding and each person may pick their own under Settings → Your appearance ([branding](docs/branding.md)); the menu down the side or along the top, its groups folding away, your own pages pinned to the top and Focus to see only them; the Dashboard drawing every tracked finding as a seed; explanations folded behind a **?** so pages stay light to read; every font shipped inside the image, nothing loaded from the internet; downloaded and emailed reports in your look (the findings report, the calculator's report and PDF, the Impact summary: its colours, band and face, long names wrapping inside their lines); racing progress flares and gold when credits are ready. Pages grouped as Act, Credits and Set up, with early features set apart under Labs (one flat list for a role with seven pages or fewer), in tabs instead of long scrolls; every page keeps your work when you switch; Jump to (Ctrl K); sort and filter on every data table's column headings, in the app and in the downloaded report; a layout that fits phone, tablet, laptop and wide screens, with figures that stay inside their tables and charts; on a phone it works like an app: a tab bar with More, a large title, what to load in one row with engines and branch behind Narrow down, search with one Filter button, projects as a list that opens each project on its own screen, Select for several, and nothing that scrolls sideways ([on a phone](docs/user-guide.md#on-a-phone)). |
| **In your language** | Menus and options in Japanese, Traditional Chinese (Taiwan), Simplified Chinese, Korean, Spanish, Brazilian Portuguese, German, French, Arabic, Vietnamese, Thai, Malay and Indonesian, as well as English; Hebrew with an activation code, for the roles an Admin gives its permission to. Arabic and Hebrew read right to left. The interactive HTML report too: it opens in its reader's language, and they can switch it. Each translation was checked by two separate reviews and by automated checks ([languages](docs/languages.md)). Each person has a profile with their own picture, language, time zone (picked up from their computer) and programming languages. |
| **Scales** | 3000 people at once on 2 vCPU / 4 GB, 6 failed of 64,320 requests; a report opens in 53 ms (p50) ([benchmark](docs/performance.md)). |

## Architecture

![CxMissionZero architecture: people use the web app; CxMissionZero reads Checkmarx One, emails each developer their own projects, and developers triage and remediate from the report through CxMissionZero, which calls Checkmarx One AI; fixes land as pull requests](docs/architecture.svg)

**How a finding gets fixed** (the numbers match the diagram)
1. **Fetch.** CxMissionZero reads projects, developers and findings from Checkmarx One with one integration key, and ages each finding.
2. **Remind.** A reminder emails each developer their own projects through your SMTP server, with the interactive report attached. It is sent by hand, by automation, or from a tracked report.
3. **Act from the report.** The developer clicks **Triage** or **Remediate**. The report calls CxMissionZero, never Checkmarx One directly, and CxMissionZero checks the finding's signed grant and its project's credits.
4. **AI runs.** CxMissionZero calls Checkmarx One AI Triage or AI Remediation. However many people click at once, one vulnerability is sent only once.
5. **Fix lands.** AI Remediation opens a pull request on the developer's repository.

Every credit and change is recorded in the audit log. The Workbench, tracked reports and Credit Control show progress toward zero.

More detail: [How it works](docs/how-it-works.md).

## Run it

You need Podman or Docker, a Checkmarx One API key, and an SMTP server. The commands below are for Windows cmd; they work the same in PowerShell, bash and zsh. Each one is a single line.

**Podman**

```
podman run -d --name mission-zero -p 3000:3000 -v mission-zero-data:/data -e TZ=Asia/Dubai --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges:true ghcr.io/cxsmtp/cxdetectiondatebasereminder:latest
```

```
podman logs mission-zero
```

The log prints the first administrator's email and password, once. Open <https://localhost:3000>, sign in, and choose your own password.

**No email and password in the log?** The data volume already has people from an earlier install, so nothing new is printed. Set a new temporary password for the administrator; it prints the email and password to sign in with:

```
podman exec mission-zero node scripts/reset-admin.mjs
```

With Docker: `docker exec mission-zero node scripts/reset-admin.mjs`. Add an email to reset that person instead. The server keeps running, and the reset is written to the audit log.

**Outgoing traffic only through a company proxy?** Set it under Settings → Network & proxy: **Check the connection** says where it stops, and the page lists what your network team needs to allow ([network](docs/network.md)).

**Behind a company proxy that inspects HTTPS?** Paste your API key under Settings → Checkmarx One as usual. If the proxy's certificate is not trusted, the page shows it (name, product, fingerprint): click **Trust and connect**, or upload your company's root certificate there. It works at once, with no restart and no environment variable. A server that leaves out its intermediate certificate is completed on its own ([troubleshooting](docs/troubleshooting.md#certificates)).

**HTTPS is the default.** With no certificate given, the server makes a self-signed one, so the browser warns once ("Your connection is not private": **Advanced**, then continue). For a real certificate, see [HTTPS](#https).

**Plain http on your own machine:** add `-e HTTPS=off`, then open <http://localhost:3000>:

```
podman run --replace -d --name mission-zero -p 3000:3000 -v mission-zero-data:/data -e TZ=Asia/Dubai -e HTTPS=off --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges:true ghcr.io/cxsmtp/cxdetectiondatebasereminder:latest
```

**Docker:** the same commands with `docker` in place of `podman`.

**One file for Windows, macOS and Ubuntu: [start-mz.cmd](start-mz.cmd).** It uses Podman (or Docker when Podman is not installed), starts Podman's machine when it is stopped, pulls the latest CxMissionZero, replaces a running `mission-zero` container (its data stays in the volume), and sets the time zone from the machine it runs on, so a customer's server runs schedules and reports on its own clock. With `mission-zero.env` next to it, those settings are used too. Its last two lines are the administrator's sign-in: `Username:` (`admin@mission-zero.local` unless `ADMIN_EMAIL` sets another) and `Password:`, the generated one with the command that shows it again (`podman exec mission-zero cat /data/first-admin-password.txt`), until the administrator chooses their own at first sign-in. Nothing needs a permission changed: Windows runs a `.cmd` file as it is (no PowerShell execution policy applies), and a shell reads it as a script.

```
start-mz.cmd
```

That is in cmd; in PowerShell, `.\start-mz.cmd`; or double-click it. On Ubuntu: `sh start-mz.cmd`. On a Mac, [start-mz.command](start-mz.command) does the same and also starts Podman's machine (making it the first time) or Docker Desktop: `sh start-mz.command` in Terminal; to double-click it in Finder instead, run once `chmod +x start-mz.command; xattr -d com.apple.quarantine start-mz.command` (a downloaded file is neither runnable nor trusted until then). `sh start-mz.cmd` works on a Mac too. Before running it, `MZ_PORT`, `MZ_TZ` (for example `Asia/Dubai`), `MZ_HTTPS=off`, `MZ_NAME` and `MZ_VOLUME` change the port, the time zone, plain http, and the container's name and data volume; `MZ_DRY_RUN=1` prints the command without running it. In cmd set them with `set MZ_PORT=8443`; in PowerShell, `$env:MZ_PORT='8443'`; in a shell, `MZ_PORT=8443 sh start-mz.cmd`.

**With your settings file**: fill in the [sample .env](public/sample.env), then:

```
podman run -d --name mission-zero -p 3000:3000 -v mission-zero-data:/data --env-file mission-zero.env ghcr.io/cxsmtp/cxdetectiondatebasereminder:latest
```

**Sized for up to 3000 people at once** (2 vCPU, 4 GB host):

```
podman run -d --name mission-zero -p 3000:3000 -v mission-zero-data:/data -e TZ=Asia/Dubai -e NODE_OPTIONS=--max-old-space-size=2048 --cpus 2 --memory 3g --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges:true ghcr.io/cxsmtp/cxdetectiondatebasereminder:latest
```

**Another port** (e.g. 3001): change the left side only, `-p 3001:3000`, and open <https://localhost:3001> (or <http://localhost:3001> with `HTTPS=off`).

**Update without losing anything:** download first, then swap. Use the command you started with: add `-e HTTPS=off` if you run plain http, or use your [HTTPS](#https) command if you gave a certificate.

```
podman pull ghcr.io/cxsmtp/cxdetectiondatebasereminder:latest
```

```
podman run --replace -d --name mission-zero -p 3000:3000 -v mission-zero-data:/data -e TZ=Asia/Dubai --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges:true ghcr.io/cxsmtp/cxdetectiondatebasereminder:latest
```

Use the same options you started it with. What carries over:
- **The swap.** The running server finishes what it is doing and hands over to the new version in a few seconds. Browsers and emailed reports reconnect by themselves.
- **People** stay signed in with the data they fetched.
- **All data** stays in the volume: credits, the audit log, settings.

The version shows bottom-left as `MZ-xx.xx.xx`; a click on it opens Settings → Update & recovery (About & terms of use for those who may not update). Details and rollback: [Updating](docs/updating.md).

**Two channels.** `:latest` is every merged release. `:stable` is the release the maintainer promoted: the same image, under one more tag. To run from stable, write `:stable` in place of `:latest` in the lines above ([the two channels](docs/updating.md#two-channels-latest-and-stable)).

**Compose** (from a checkout): `podman compose up -d`. It binds to `127.0.0.1` unless `BIND_ADDRESS=0.0.0.0` is set in `.env`.

**Without a container** (Node.js 24 or later; the image runs 26): `npm install`, then `npm start`.

More container options: [docs/container.md](docs/container.md).

## HTTPS

**No certificate from your organisation? One setting.** With a DNS name pointing at the server and port 80 open to the internet:

```
podman run --replace -d --name mission-zero -p 80:3000 -p 443:3000 -v mission-zero-data:/data -e TZ=Asia/Dubai -e LETSENCRYPT_DOMAIN=mz.company.com -e LETSENCRYPT_EMAIL=appsec@company.com --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges:true ghcr.io/cxsmtp/cxdetectiondatebasereminder:latest
```

The server gets a free Let's Encrypt certificate, switches to HTTPS only, and renews it by itself. Setting `LETSENCRYPT_DOMAIN` means you accept the [Let's Encrypt Subscriber Agreement](https://letsencrypt.org/repository/). It is also one button under Settings → HTTPS. More: [docs/https-and-hosting.md](docs/https-and-hosting.md#b-free-certificate-from-lets-encrypt-public-name).

**From the Settings page (recommended with your organisation's certificate).** An Admin moves a running server to HTTPS under **Settings → HTTPS**, with no new command and no restart:

1. **Certificate.** Drop in the files from IT (certificate, chain, key, or one `.pfx`). It is checked the way a browser would before anything changes: the key, the chain, the names people use, the dates. No certificate yet? **Create a request (CSR) for IT** there; the key stays on the server.
2. **Turn on HTTPS next to http.** The same address and port answer both `http://` and `https://`. Nobody is cut off.
3. **Test it.** Open the https address, and check your browser accepts it. Emailed reports switch to HTTPS by themselves where it works, and the page counts report opens over each.
4. **Switch to HTTPS only,** from a page open over HTTPS. Plain http then redirects to https, and older reports are told the new address.
5. **Harden:** HSTS (start with 1 day), and TLS 1.3 only if you want.

**Replacing a certificate** (a renewal, or another one) works the same way: upload it, it is checked, and it goes into use at once. The previous one is kept, to put back in one click. **Locked out?** `podman exec mission-zero node scripts/https.mjs both` brings http back next to HTTPS within 5 seconds.

**From the container options** instead: the image starts with `HTTPS=on` (HTTPS only, self-signed until a certificate is given). `HTTPS=off` starts with plain http, `HTTPS=both` with both. Once an Admin changes it on the Settings page, the page's choice is kept across restarts and updates. Ways to give the certificate on the command line:

In every command below, replace `mz.company.com` with your server's name.

**A. Your company's certificate.** Put `server.crt` (with its chain) and `server.key` in `C:\mission-zero\certs`, then:

```
podman run --replace -d --name mission-zero -p 443:3000 -p 80:8080 -v mission-zero-data:/data -v C:\mission-zero\certs:/certs:ro -e TZ=Asia/Dubai -e TLS_CERT_FILE=/certs/server.crt -e TLS_KEY_FILE=/certs/server.key -e HTTP_REDIRECT_PORT=8080 -e REPORT_SERVER_URL=https://mz.company.com --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges:true ghcr.io/cxsmtp/cxdetectiondatebasereminder:latest
```

- **With a `.pfx` instead:** replace the two `TLS_CERT_FILE` / `TLS_KEY_FILE` options with `-e TLS_PFX_FILE=/certs/server.pfx -e TLS_PFX_PASSPHRASE=…`.
- **Port 80** (`-p 80:8080` and `HTTP_REDIRECT_PORT`) only sends `http://` visitors to `https://`.
- **Renewals:** copy the renewed files over the old ones. It switches over within 5 minutes, with no restart.

**B. Automatic certificate** (public name): `LETSENCRYPT_DOMAIN`, above, does it with no proxy. Or Caddy in front: it fetches and renews the certificate and speaks plain http to CxMissionZero on their private network (hence `HTTPS=off`); CxMissionZero has no port of its own:

```
podman network create mz-net
```

```
podman run --replace -d --name mission-zero --network mz-net -v mission-zero-data:/data -e TZ=Asia/Dubai -e HTTPS=off -e REPORT_SERVER_URL=https://mz.company.com --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges:true ghcr.io/cxsmtp/cxdetectiondatebasereminder:latest
```

```
podman run --replace -d --name mz-caddy --network mz-net -p 80:80 -p 443:443 -v caddy-data:/data --cap-drop ALL --cap-add NET_BIND_SERVICE --security-opt no-new-privileges:true docker.io/library/caddy:2 caddy reverse-proxy --from mz.company.com --to mission-zero:3000
```

**C. Self-signed** (try it out): what the image does when no certificate is given. `TLS_HOSTNAMES` adds names to it. Then open <https://localhost:3443>:

```
podman run --replace -d --name mission-zero -p 3443:3000 -v mission-zero-data:/data -e TZ=Asia/Dubai -e TLS_HOSTNAMES=mz.company.com --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges:true ghcr.io/cxsmtp/cxdetectiondatebasereminder:latest
```

**Check it worked**
- `podman logs mission-zero` shows `running on https://…`, and for A and C the certificate's name and expiry date. Self-signed also logs a warning: fine to try it out, not for everyday use. A certificate that does not fit its key, or a wrong `.pfx` password, stops the start with the reason; it never falls back to plain http.
- The browser shows the padlock at `https://mz.company.com`.
- **Settings → CxMissionZero server address** shows the `https://` address, so new emailed reports use it. It comes from `REPORT_SERVER_URL`, unless an address was saved on that page before: then change it there, and click **Test**.

**After switching to HTTPS**
- **People sign in once** at the new address.
- **Reports emailed before the switch** still carry the old address. Readers click **Change** next to the server address in the report and enter the new one once; the report remembers it.
- **Updating:** `podman pull`, then the same command you started with, including its HTTPS options.
- **"Permission denied" on ports 80 / 443** (Podman on Windows): run `podman machine stop`, `podman machine set --rootful`, `podman machine start`. Or use `-p 8443:3000 -e HTTPS_PUBLIC_PORT=8443` and the address `https://mz.company.com:8443`.

Step by step, and what to do when it goes wrong: [User guide → Turn on HTTPS](docs/user-guide.md#turn-on-https). Other reverse proxies, all the options, and a checklist for hosting it safely: [HTTPS and hosting](docs/https-and-hosting.md).

## Configure

**The quickest way:** go to **Settings → Quick setup from a .env file** and **Download the sample .env**. Fill in your Checkmarx One key and mail server, then upload the file. Every connection is checked at once, and one that does not work is rolled back to the last known good settings. Everything else is set on the Settings page, which saves as you type. Step by step: [Set up in 10 minutes](docs/user-guide.md#set-up-in-10-minutes).

**All options.** Every one is optional. Set them with `-e NAME=value`, `--env-file`, or upload them on Settings (the ones marked ⬆).

| Option | What for |
| --- | --- |
| **Checkmarx One** | |
| `CX_API_KEY` ⬆ | The integration key: password sign-ins, report triage, automation. An Admin can also store it in Settings. |
| `CX_BASE_URL`, `CX_IAM_URL`, `CX_TENANT` ⬆ | Single-tenant / on-prem only. Otherwise worked out from the key. |
| `CX_RISK_SOURCE`, `CX_RISKS_PATH` | Where findings come from (`risk-insights` with `/api/risks/`, or `scan-results`). `/api/risks/ai-insights` adds AI status. |
| `CX_MAX_CONCURRENCY` (24), `CX_FETCH_CONCURRENCY` (24), `CX_VERIFY_CONCURRENCY` (8), `CX_PAGES_AT_ONCE` (4) | Calls to Checkmarx One at once; projects read at once per fetch; projects verified at once by the credit checks; pages of one big project read at once. |
| `HTTP_COMPRESSION` (on), `HTTP_COMPRESSION_MIN_KB` (32) | Compress big replies (the page, the fetch stream, downloads). `off` when your reverse proxy compresses. |
| `CX_FETCH_CACHE_SECONDS` (120) | A project someone fetched this recently is reused by the next fetch (same key, same latest scan, not triaged from here since). `0` switches it off. |
| `CX_RESULT_IDS_CACHE_SECONDS` (1800) | A scan's result ids, read once by the credit checks and reused for this long by the same connection. `0` reads them every time. |
| **Email** | |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE` ⬆ | The mail server. 465 needs `SMTP_SECURE=true`; 587 / 25 / 2525 need `false`. |
| `SMTP_USER`, `SMTP_PASS` ⬆ | The sending account (Gmail: an App Password). |
| `SMTP_FROM`, `SMTP_FROM_NAME`, `SMTP_REQUIRE_AUTH`, `SMTP_REJECT_UNAUTHORIZED` ⬆ | Sender, and authentication / certificate checks. |
| **Reports** | |
| `REPORT_SERVER_URL` ⬆ | The HTTPS address developers' reports use to reach this server. |
| `REPORT_SIGNING_KEY` | Signs report permissions. Default: a key generated in `/data`. |
| `RELAY_MAX_IN_FLIGHT` (300), `RELAY_BACKGROUND_QUEUE` (2000) | Report requests at once before "busy, retry"; queued background lookups. |
| **People** | |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | The first administrator, created on first start. Default `admin@mission-zero.local` with a generated password printed in the log. |
| `FIRST_ADMIN=setup-code` | Create the first administrator in the browser with a code from the log instead. |
| `RESET_TWO_STEP` | An email address: at start-up, that person's two-step sign-in is taken off, once (the only Admin lost their phone and recovery codes). Recorded in the audit log. Take it out again afterwards ([sign-in and passwords](docs/sign-in.md#two-step-sign-in)). |
| `ACCEPT_TERMS` | Your email address: you accept the [terms of use](TERMS.md) for the organisation and everyone using this installation (for automated setups; recorded under your name). Unset, an Admin accepts them in the app at the first sign-in. |
| `ORGANISATION_NAME` | Your organisation's name, for the Cx Credits Calculator's reports. Used when none has been given yet; otherwise an Admin gives it when accepting the terms, or under Settings → About & terms. |
| `SESSION_IDLE_MINUTES` (480) | Idle sign-ins end after this. |
| `SESSION_SAVE_SECONDS` (30) | A signed-in person's fetched data is saved at once, then at most this often while it keeps changing (it survives updates and restarts). |
| **GitHub (Beta)** | |
| `GITHUB_TOKEN` ⬆ | A GitHub token for the Beta features (code authors, username matching). |
| `GITHUB_API_URL`, `GITHUB_ORG` ⬆ | GitHub Enterprise API (e.g. `https://github.company.com/api/v3`), and your organisation. |
| `GITLAB_TOKEN`, `GITLAB_URL`, `GITLAB_GROUP` ⬆ | GitLab (gitlab.com or self-managed) for the Beta features. |
| `AZURE_DEVOPS_TOKEN`, `AZURE_DEVOPS_ORG_URL` ⬆ | Azure DevOps for the Beta features: the organisation as `https://dev.azure.com/acme`, `acme`, a project page in it, or `https://acme.visualstudio.com`. |
| `BITBUCKET_TOKEN`, `BITBUCKET_USERNAME`, `BITBUCKET_WORKSPACE`, `BITBUCKET_URL` ⬆ | Bitbucket Cloud (app password with username, or an access token), or Data Center (its address and an HTTP access token), for the Beta features. |
| `GITHUB_TOKEN_2` … `_9` (and `GITHUB_API_URL_2`, `GITLAB_TOKEN_2`, `GITLAB_URL_2`, `AZURE_DEVOPS_TOKEN_2`, `BITBUCKET_TOKEN_2` …) ⬆ | More connections to the same host: a second GitHub, another GitLab or Azure DevOps organisation. Each shows as its own logo on the header's **Git** indicator. |
| `SCM_ALLOWED_HOSTS` | Other git hosts (comma-separated) whose repositories the Beta features may clone. github.com, gitlab.com, bitbucket.org, dev.azure.com and the connected hosts are always allowed; nothing else is cloned. |
| `UPDATE_IMAGE`, `UPDATE_REGISTRY_TOKEN`, `UPDATE_START_TIMEOUT_SECONDS` (150) | Settings → Update & recovery: where updates come from (a private copy of the image, and a token that can read it), and how long a new version may take to start before it is rolled back. |
| `INTEGRITY_CHECK_HOURS` (6), `INTEGRITY_OFFLINE` | How often the server checks its own files and their signature; `INTEGRITY_OFFLINE=allow` lets a server that cannot reach api.github.com install updates on the file check alone ([software integrity](docs/integrity.md)). |
| **Server** | |
| `HTTPS` (`on` in the image) | How it starts: `on` HTTPS only (self-signed when no certificate is given), `off` plain http (your own machine, or behind a reverse proxy), `both` side by side. **Settings → HTTPS** changes it while running. |
| `TLS_CERT_FILE`, `TLS_KEY_FILE` (or `TLS_PFX_FILE`, `TLS_PFX_PASSPHRASE`), `TLS_SELF_SIGNED` | Serve HTTPS: your certificate, a `.pfx`, or a self-signed one ([HTTPS and hosting](docs/https-and-hosting.md)). |
| `HTTP_REDIRECT_PORT`, `HTTPS_PUBLIC_PORT` (443), `TRUST_PROXY` | Redirect plain http to https; whose `X-Forwarded-*` headers to believe (a proxy on this machine, loopback, by default; nobody when serving HTTPS itself; name a proxy in another container or machine, e.g. `uniquelocal` or its address). |
| `TZ` | Time zone for automation and email dates, e.g. `Asia/Dubai`. Default UTC. |
| `NODE_OPTIONS` | e.g. `--max-old-space-size=2048` with `--memory 3g`. |
| `NODE_EXTRA_CA_CERTS` | A company CA, when a proxy inspects TLS. Not needed: Settings → Checkmarx One → Trusted certificates does the same without a restart. |
| `HTTPS_PROXY`, `NO_PROXY` | Your company's web proxy and the hosts that skip it. Or set them under Settings → Network & proxy, which checks them first ([network](docs/network.md)). |
| `BACKUP_INTERVAL_HOURS` (24), `BACKUP_KEEP` (14), `BACKUP_PASSPHRASE`, `BACKUP_ENCRYPTION`, `BACKUP_DIR` | Scheduled backups of `/data`. A new installation encrypts them with a backup key of its own (an Admin saves it from Audit → State & backups); `BACKUP_PASSPHRASE` encrypts with a passphrase instead; `BACKUP_ENCRYPTION=off` keeps them plain. |
| `CALCULATOR_BUILTIN` (off) | `on` brings back the Cx Credits Calculator built into CxMissionZero, which is muted from MZ-01.01.13: the calculator runs on its own, at the address an Admin gives under Settings → Beta features. Nothing the built-in one saved is deleted either way. |
| `SHUTDOWN_DRAIN_SECONDS` (8), `INSTANCE_LOCK_WAIT_SECONDS` (45) | Updates: how long running requests may finish when stopping; how long a new server waits for the old one ([Updating](docs/updating.md)). |
| `CONNECTION_CHECK_TIMEOUT_MS` (25000), `CONFIG_ROLLBACK_IDLE_MINUTES` (10) | When a changed connection counts as failed, and when an unattended one is rolled back. |
| `BRAND_FONT_DIR` (`<DATA_DIR>/fonts`), `BRAND_FONT_FAMILY` (`Founders Grotesk`) | Your organisation's own licensed brand font, served from your folder; never part of the image ([branding](docs/branding.md#your-own-brand-font-founders-grotesk-for-checkmarx)). |
| `PORT` (3000), `HOST`, `DATA_DIR` | Outside a container only; the image sets them. |

## Performance and security status

Every release is load-tested and checked before it ships. These are the latest; [every version since the first](docs/status.md) is kept.

| Version | Requests/s, failed (3000 users, 2 vCPU) | Report opens p95 | Triage polls p95 | Tests | Dependencies (`npm audit`) | Checkmarx One scan of this code |
| --- | --- | --- | --- | --- | --- | --- |
| **MZ-01.01.39** | 482, 458 and 477/s; 0, 5 and 0 failed (main 475, 488 and 466/s; 0, 0 and 95; three pairs on a noisy host) | 6.0, 9.9 and 9.8 s (main 7.5, 5.7 and 12.2 s) | 0.6, 1.9 and 1.3 s (main 0.8, 0.9 and 1.3 s) | 1,353 pass, and 20 in a browser | 0 vulnerabilities | Scan 045d89ae of this code: 1,368 results, 1,357 marked not exploitable, **11 open (0 / 2 / 6 / 2, 1 info)**: 4 BusyBox CVEs listed against the base image only (8 results), none in the shipped image; 3 new Scan limits SAST results reviewed as not exploitable, to confirm; one more fixed ([review](docs/security/mz-01.01.39-review.md)). |
| MZ-01.01.38 | 510 and 518/s, 0 failed (main 512 and 512/s, 0; two pairs) | 0.3 and 0.4 s (main 0.6 and 0.2 s) | 73 and 73 ms (main 78 and 92 ms) | 1,340 pass, and 20 in a browser | 0 vulnerabilities | Scan ebfe2dd1 of this code: 1,372 results, 1,366 marked not exploitable, **6 open (0 / 3 / 2 / 1)**: nodemailer's CVE-2026-156110 fixed ([review](docs/security/mz-01.01.38-review.md)); 4 BusyBox CVEs listed against the base image only, none in the shipped image; Branch-Protection and Code-Review (repository settings). |
| MZ-01.01.37 | 510 and 515/s, 0 failed (main 519 and 514/s, 0; two pairs) | 1.0 and 0.9 s (main 0.6 and 0.6 s; the same server code, run-to-run variance) | 357 and 143 ms (main 278 and 147 ms) | 1,340 pass, and 20 in a browser | 0 vulnerabilities | Scan 5e102acc of main after MZ-01.01.36: 1,372 results, 1,366 marked not exploitable, **6 open (0 / 3 / 2 / 1)**: 4 BusyBox CVEs in the base image, which the shipped image now really fixes ([review](docs/security/mz-01.01.37-review.md)), and Branch-Protection and Code-Review (repository settings). |
| MZ-01.01.36 | 515 and 494/s, 0 failed (main 504 and 517/s, 0; two pairs) | 4.8 and 0.7 s (main 0.4 and 0.8 s; the same code as main, run-to-run variance) | 236 and 193 ms (main 126 and 184 ms) | 1,338 pass, and 20 in a browser | 0 vulnerabilities | Scan 1eb6de04 of main after MZ-01.01.35: 1,370 results, 1,366 marked not exploitable with their reasons, **4 open (0 / 2 / 2 / 0)**: Security-Policy (fixed here, clears when main is read), the BusyBox CVE in Alpine's base image, and Branch-Protection and Code-Review (repository settings). |
| MZ-01.01.35 | 500, 490 and 515/s, 0 failed (main 507, 511 and 517/s, 0; three pairs, the second branch run alongside other tests) | 3.4, 6.9 and 0.3 s (main 3.2, 3.0 and 2.2 s) | 234, 367 and 74 ms (main 179, 389 and 178 ms) | 1,338 pass, and 20 in a browser | 0 vulnerabilities | Scan db855470 of this code, the first release on a new project with a wider preset: 1,367 results; every one read, and 1,359 now marked not exploitable in Checkmarx One with their reasons, leaving **8 open (0 / 3 / 5 / 0)**: the container CVE, Branch-Protection and Code-Review, and 5 Scorecard checks this release fixes once main is read. Of the 1,367: 11 fixed (gone from the branch scans) and 5 Scorecard checks fixed for when main is read, 3 hardened, the rest not exploitable ([review](docs/security/mz-01.01.35-review.md)). |
| MZ-01.01.34 | 488/s and 477/s, 0 failed (main 501/s and 487/s, 0; two pairs on a new, noisier host) | 7.2 s and 6.8 s (main 3.9 s and 6.6 s) | 855 ms and 503 ms (main 335 ms and 882 ms) | 1,325 pass, and 20 in a browser | 0 vulnerabilities | No new scan (the Checkmarx One connector needs signing in again); the last, 85de11ec of MZ-01.01.20: 228 open (1 / 6 / 94 / 124, 3 info), all still to verify. MZ-01.01.21 to this release are not scanned yet. |
| MZ-01.01.33 | 485/s and 513/s, 0 failed (main 492/s and 489/s, 0; two pairs, the same server code) | 4.5 s and 5.2 s (main 3.7 s and 3.9 s) | 399 ms and 337 ms (main 247 ms and 206 ms) | 1,317 pass, and 20 in a browser | 0 vulnerabilities | No new scan (the Checkmarx One connector needs signing in again); the last, 85de11ec of MZ-01.01.20: 228 open (1 / 6 / 94 / 124, 3 info), all still to verify. MZ-01.01.21 to this release are not scanned yet. |
| MZ-01.01.32 | 510/s and 516/s, 0 failed (main 507/s and 514/s, 0; two pairs, the same server code) | 4.0 s and 3.8 s (main 3.1 s and 4.9 s) | 245 ms and 129 ms (main 223 ms and 254 ms) | 1,317 pass, and 20 in a browser | 0 vulnerabilities | No new scan (the Checkmarx One connector needs signing in again); the last, 85de11ec of MZ-01.01.20: 228 open (1 / 6 / 94 / 124, 3 info), all still to verify. MZ-01.01.21 to this release are not scanned yet. |
| MZ-01.01.31 | 514/s and 499/s, 0 failed (main 505/s, 522/s and 504/s, 0) | 4.4 s and 5.0 s (main 3.5, 5.3 and 5.7 s) | 253 ms and 211 ms (main 186, 180 and 414 ms) | 1,317 pass, and 20 in a browser | 0 vulnerabilities | No new scan (the Checkmarx One connector needs signing in again); the last, 85de11ec of MZ-01.01.20: 228 open (1 / 6 / 94 / 124, 3 info), all still to verify. MZ-01.01.21 to this release are not scanned yet. |
| MZ-01.01.30 | 506/s and 500/s, 0 failed (main 510/s and 504/s, 0; two pairs, the same server code) | 3.6 s and 4.7 s (main 2.4 s and 3.9 s) | 227 ms and 164 ms (main 209 ms and 228 ms) | 1,305 pass, and 20 in a browser | 0 vulnerabilities | No new scan (the Checkmarx One connector needs signing in again); the last, 85de11ec of MZ-01.01.20: 228 open (1 / 6 / 94 / 124, 3 info), all still to verify. MZ-01.01.21 to this release are not scanned yet. |
| MZ-01.01.29 | 481/s and 468/s, 0 and 22 failed (main 469/s and 469/s, 0; two pairs on a busy host) | 5.2 s and 11.6 s (main 11.1 s and 7.6 s) | 1.3 s and 1.5 s (main 1.8 s and 1.8 s) | 1,305 pass, and 20 in a browser | 0 vulnerabilities | No new scan (the Checkmarx One connector needs signing in again); the last, 85de11ec of MZ-01.01.20: 228 open (1 / 6 / 94 / 124, 3 info), all still to verify. MZ-01.01.21 to this release are not scanned yet. |
| **MZ-01.01.28** | 515/s and 495/s, 0 failed (main 492/s and 490/s, 0; two pairs, the same server code) | 3.2 s and 6.0 s (main 8.6 s and 5.2 s) | 302 ms and 608 ms (main 421 ms and 231 ms) | 1,301 pass, and 20 in a browser | 0 vulnerabilities | No new scan (the Checkmarx One connector needs signing in again); the last, 85de11ec of MZ-01.01.20: 228 open (1 / 6 / 94 / 124, 3 info), all still to verify. MZ-01.01.21 to this release are not scanned yet. |
| **MZ-01.01.27** | 488/s and 496/s, 0 failed (main 470/s and 504/s, 0; two pairs) | 6.5 s and 5.3 s (main 6.2 s and 5.9 s) | 916 ms and 557 ms (main 1.3 s and 395 ms) | 1,301 pass, and 20 in a browser | 0 vulnerabilities | No new scan (the Checkmarx One connector needs signing in again); the last, 85de11ec of MZ-01.01.20: 228 open (1 / 6 / 94 / 124, 3 info), all still to verify. MZ-01.01.21 to this release are not scanned yet. |
| **MZ-01.01.26** | 487/s and 509/s, 0 failed (main 508/s and 505/s, 0; two pairs) | 2.8 s and 4.0 s (main 4.5 s and 4.6 s) | 250 ms and 332 ms (main 333 ms and 383 ms) | 1,299 pass, and 20 in a browser | 0 vulnerabilities | No new scan (the Checkmarx One connector needs signing in again); the last, 85de11ec of MZ-01.01.20: 228 open (1 / 6 / 94 / 124, 3 info), all still to verify. MZ-01.01.21 to this release are not scanned yet. |
| **MZ-01.01.25** | 487/s and 500/s, 14 and 0 failed (main 473/s and 498/s, 0; two pairs, a host stall in the first branch run) | 11.5 s and 8.7 s (main 8.6 s and 8.5 s) | 890 ms and 838 ms (main 932 ms and 1.0 s) | 1,297 pass, and 20 in a browser | 0 vulnerabilities | No new scan (the Checkmarx One connector needs signing in again); the last, 85de11ec of MZ-01.01.20: 228 open (1 / 6 / 94 / 124, 3 info), all still to verify. MZ-01.01.21 to this release are not scanned yet. |
| **MZ-01.01.24** | 456/s and 476/s, 0 and 1 failed (main 459/s and 469/s, 210 and 12; two pairs on a busy host) | 9.9 s and 9.9 s (main 16.5 s and 8.5 s) | 2.0 s and 901 ms (main 2.3 s and 1.3 s) | 1,295 pass, and 20 in a browser | 0 vulnerabilities | No new scan (the Checkmarx One connector needs signing in again); the last, 85de11ec of MZ-01.01.20: 228 open (1 / 6 / 94 / 124, 3 info), all still to verify. MZ-01.01.21 to this release are not scanned yet. |
| **MZ-01.01.23** | 480/s and 482/s, 0 failed (main 457/s and 476/s, 83 and 0; two pairs) | 7.7 s and 8.1 s (main 15.4 s and 8.3 s) | 1.1 s and 1.3 s (main 1.8 s and 1.1 s) | 1,273 pass, and 20 in a browser | 0 vulnerabilities | No new scan (the Checkmarx One connector needs signing in again); the last, 85de11ec of MZ-01.01.20: 228 open (1 / 6 / 94 / 124, 3 info), all still to verify. MZ-01.01.21 to this release are not scanned yet. |
| **MZ-01.01.22** | 483/s and 488/s, 7 and 0 failed (main 490/s and 504/s, 0; two pairs) | 10.3 s and 5.4 s (main 7.2 s and 6.1 s) | 1.1 s and 545 ms (main 623 ms and 898 ms) | 1,267 pass, and 20 in a browser | 0 vulnerabilities | No new scan (the Checkmarx One connector needs signing in again); the last, 85de11ec of MZ-01.01.20: 228 open (1 / 6 / 94 / 124, 3 info), all still to verify. MZ-01.01.21 and this release are not scanned yet. |
| **MZ-01.01.21** | 498/s, 0 failed (main 500/s, 0) | 4.7 s (main 5.3 s) | 275 ms (main 475 ms) | 1,265 pass, and 20 in a browser | 0 vulnerabilities | No new scan (the Checkmarx One connector needs signing in again); the last, 85de11ec of MZ-01.01.20: 228 open (1 / 6 / 94 / 124, 3 info), all still to verify. This release's changes are not scanned yet. |
| **MZ-01.01.20** | 446/s and 458/s, 0 failed (main 446/s and 462/s, 11 and 101 failed; a busier host, two pairs) | 7.2 s and 6.8 s (main 12.0 s and 10.5 s) | 2.6 s and 1.7 s (main 2.8 s and 1.5 s) | 1,261 pass, and 20 in a browser | 0 vulnerabilities | Scan 85de11ec of this code: 228 open (1 / 6 / 94 / 124, 3 info), all still to verify in Checkmarx One; the 2 first reported (low, log forging on the new branch routes) judged not exploitable and hardened ([review](docs/security/mz-01.01.20-review.md)). |
| **MZ-01.01.19** | 485/s and 513/s, 0 failed (main 485/s and 497/s, 0; two pairs) | 5.7 s and 4.4 s (main 5.0 s and 6.1 s) | 668 ms and 427 ms (main 565 ms and 407 ms) | 1,249 pass, and 19 in a browser | 0 vulnerabilities | Scan 09e66411 of this code: 226 open (1 / 6 / 94 / 122, 3 info), all still to verify in Checkmarx One; the critical and the 6 high are the last scan's, the 16 first reported (10 "PCI" on the credit figures, 6 low reported again on hardened lines) judged not exploitable ([review](docs/security/mz-01.01.19-review.md)). |
| **MZ-01.01.18** | 507/s and 511/s, 0 failed (main 499/s and 484/s, 0; two pairs) | 2.7 s and 147 ms (main 177 ms and 5.1 s) | 194 ms and 70 ms (main 78 ms and 214 ms) | 1,239 pass, and 17 in a browser | 0 vulnerabilities | No new scan: this release changes the page only (one table column, its translations). The last, fb266f9f of MZ-01.01.17's first commit: 217 open (1 / 6 / 85 / 122, 3 info), all still to verify in Checkmarx One; 4 fixed and 5 hardened in MZ-01.01.17, 181 judged not exploitable ([review](docs/security/mz-01.01.17-review.md)) |
| **MZ-01.01.17** | 499/s, 0 failed (main 524/s, 0) | 477 ms (main 360 ms) | 141 ms (main 145 ms) | 1,239 pass, and 17 in a browser | 0 vulnerabilities | Scan fb266f9f of this release's first commit, every engine but the AI ones: 217 open (1 / 6 / 85 / 122, 3 info), all still to verify in Checkmarx One. 190 are first reports: earlier scans listed nothing in the two largest files, which MZ-01.01.13 split, so the earlier "32 open" never covered them. All 190 read: 4 real and fixed (none reachable without an Analyst's or Admin's rights), 5 hardened, 181 not exploitable ([review](docs/security/mz-01.01.17-review.md)) |
| **MZ-01.01.16** | 510/s, 0 failed (main 486/s, 0) | 5.6 s (main 3.9 s) | 197 ms (main 265 ms) | 1,233 pass, and 16 in a browser | 0 vulnerabilities | No new scan of this code yet (the connector was signed in again during this release); the last, d79bed45 of MZ-01.01.12's code: 32 open (1 / 4 / 10 / 16, 1 info), all judged before ([MZ-01.01.11's review](docs/security/mz-01.01.11-review.md)) |
| **MZ-01.01.09** | 507/s, 0 failed (main 502/s, 0) | 4.1 s (main 6.3 s) | 115 ms (main 288 ms) | 1,055 pass | 0 vulnerabilities | No new scan (the Checkmarx One connector needs signing in again); the last, e4657d28 of MZ-01.01.08's final code: 75 open (7 / 23 / 27 / 17, 1 info), 15 to verify |
| **MZ-01.01.08** | 509/s, 0 failed (main 521/s, 0) | 412 ms (main 563 ms) | 97 ms (main 70 ms) | 1,037 pass | 0 vulnerabilities | Scan e4657d28 of the final code: 75 open (7 / 23 / 27 / 17, 1 info), none new; nodemailer CVE-2026-125755 and the launcher's timing fixed in the release, 15 to verify (by design, not shipped, or unchanged code under newer rules) |
| **MZ-01.01.07** | 446/s, 192 failed (connection failures on the host; main 435/s, 303) | 17.5 s | 3.2 s | 1028 pass | 0 vulnerabilities (qs 6.16.2) | Rescan 9477a871 of the final code (cad438d): 70 open (1 / 32 / 21 / 15, 1 info), none new; the qs SCA result fixed (6.16.2, CVE-2026-110910), the other 69 SAST + 1 KICS judged not exploitable before ([review](docs/security/mz-01.01.07-review.md)) |
| MZ-01.01.06 | — (browser code only: the calculator's PDF) | — | — | 1022 pass | 0 vulnerabilities | Scan 3ce920fc of MZ-01.01.05's final code: 72 open (1 critical, 33 high, 22 medium, 15 low, 1 info); its 10 new results checked: 1 fixed (a test password built at run time), 9 not exploitable ([review](docs/security/mz-01.01.05-review.md#the-scan-of-the-final-code-reviewed-in-mz-010106)) |
| MZ-01.01.05 | 459/s, 89 failed with the release run first (432–467/s over four pairs): connection resets and timeouts on the host, no server error (main 427–470; 454 and 171 in the control) | 15.7 s | 2.1 s | 1022 pass | 0 vulnerabilities | Scan 61a87e72 (every engine with the AI engines): 73 open (5 critical, 29 high, 26 medium, 12 low, 1 info). Its 20 new results checked: 3 fixed (mailbox password only over TLS, Enforce budgets, calculator restore), 3 hardened, the rest not exploitable ([review](docs/security/mz-01.01.05-review.md)); the final code's scan was still queued at merge |
| MZ-01.01.04 | 447/s, 200 failed, on the final code (459/s with 0 and 454/s with 242 before it): connection resets and timeouts on the host, no server error (main 426, 460 and 448; 313, 270 and 111) | 28.8 s | 2.2 s | 1006 pass | 0 vulnerabilities | Rescan ea771546 of 900f633 (SAST, SCA, KICS, containers, secrets): 69 open (1 critical, 32 high, 21 medium, 14 low, 1 info), down from 76. This release's 14 new results checked against the code: none exploitable, 4 hardened anyway (git held to the DNS answers checked, among them), 7 gone on the rescan ([review](docs/security/mz-01.01.04-review.md)) |
| MZ-01.01.03 | 432/s, 258 failed, and 423/s, 268: connection resets and timeouts on the host, no server error (main 438 and 403, 282 and 740) | 23.1 s | 2.6 s | 979 pass | 0 vulnerabilities | Rescan 993d4d10 of 57d4f75 (SAST, SCA, KICS, containers, secrets): 63 open (1 critical, 31 high, 21 medium, 9 low, 1 info). 35 judged in earlier releases; the 29 others checked against the code: 3 fixed (SMTP sign-ins only over TLS, linear-time wildcard patterns, the consolidated view's error text) and 26 not exploitable, with one new line from those fixes also judged ([review](docs/security/mz-01.01.03-review.md)) |
| MZ-01.01.02 | 486/s, 30 failed: connection resets and timeouts on the host, no server error (main 475–492, 5–74; run from one folder: 496 with 4 against main's 486 with 34) | 10.2 s | 822 ms | 966 pass | 0 vulnerabilities | Rescan 79851f0b of 0442aa6 (every engine with Fusion): 57 open (10 critical, 22 high, 13 medium, 12 low), all judged before, nothing new. Main's scan 47cdd5a5 first reported 33 more: 12 fixed, 21 judged not exploitable, and one a rescan found also fixed ([review](docs/security/mz-01.01.02-review.md)) |
| MZ-01.01.01 | 490/s, 14 failed: connection resets on the host, no server error (MZ-01.01.00 on the same host 475–487, 30–47) | 11.3 s | 915 ms | 965 pass | 0 vulnerabilities | Scan 47cdd5a5 of main 3b6ab29 (every engine with Fusion): 72 open (11 critical, 30 high, 17 medium, 14 low); 39 judged before, 33 first reported here, handled in MZ-01.01.02 |
| MZ-01.01.00 | 488/s, 0 failed (main 483, 4) | 9.0 s | 659 ms | 963 pass | 0 vulnerabilities | Rescan 4c87c223 (every engine with Fusion): 57 open (10 critical, 22 high, 13 medium, 12 low), down from 120 on the first Fusion scan; about 110 fixed in code over six rounds; 29 marked not exploitable with their reasons, the 57 left are SAST results judged not exploitable, waiting for SAST triage rights to be marked (see [status](docs/status.md#mz-010100-security-review)) |
| MZ-01.00.99 | 515/s, 0 failed (main 509, 0) | 7.0 s | 350 ms | 799 pass | 0 vulnerabilities | No new scan: checked in Checkmarx One for this release, there is no scan of this code newer than rescan fe2eb036 (18 October). Its 3 critical secret findings (an example GUID in tests) are marked not exploitable; the critical SAST hit on the load-test mock (not shipped) and the rest are still to triage |
| MZ-01.00.98 | 484/s, 15 failed (main 459, 181; all runs on a busy host, see status) | 10.2 s | 1.5 s | 796 pass | 0 vulnerabilities | No new scan: checked in Checkmarx One for this release, there is no scan of this code newer than rescan fe2eb036 (18 October). Its 3 critical secret findings (an example GUID in tests) are marked not exploitable; the critical SAST hit on the load-test mock (not shipped) and the rest are still to triage |
| MZ-01.00.97 | 518/s, 0 failed (main 496, 147 in a host pause) | 7.3 s | 826 ms | 783 pass | 0 vulnerabilities | No new scan: the Checkmarx One connector needs signing in again, so this release could not be checked; the latest scan known is rescan fe2eb036 (18 October). Its 3 critical secret findings (an example GUID in tests) are marked not exploitable; the critical SAST hit on the load-test mock (not shipped) and the rest are still to triage |
| MZ-01.00.96 | 510/s, 0 failed (main 492, 37 in host pauses) | 6.1 s | 546 ms | 782 pass | 0 vulnerabilities | No new scan: the Checkmarx One connector needs signing in again, so this release could not be checked; the latest scan known is rescan fe2eb036 (18 October). Its 3 critical secret findings (an example GUID in tests) are marked not exploitable; the critical SAST hit on the load-test mock (not shipped) and the rest are still to triage |
| MZ-01.00.95 | 514/s, 0 failed (main 507, 0) | 6.5 s | 573 ms | 780 pass | 0 vulnerabilities | No new scan: the Checkmarx One connector needs signing in again, so this release could not be checked; the latest scan known is rescan fe2eb036 (18 October). Its 3 critical secret findings (an example GUID in tests) are marked not exploitable; the critical SAST hit on the load-test mock (not shipped) and the rest are still to triage |
| MZ-01.00.94 | 513/s, 0 failed (main 494, 0) | 6.8 s | 303 ms | 765 pass | 0 vulnerabilities | No new scan: checked for this release, the latest scan of this code in Checkmarx One is still from MZ-01.00.82's time (rescan fe2eb036 the latest known). Its 3 critical secret findings (an example GUID in tests) are marked not exploitable; the critical SAST hit on the load-test mock (not shipped) and the rest are still to triage |
| MZ-01.00.93 | 509/s, 0 failed (main 491, 0) | 5.5 s | 646 ms | 758 pass | 0 vulnerabilities | No new scan: rescan fe2eb036 (MZ-01.00.82) is the latest known (not checked again for this release: the Checkmarx One connection here needed signing in again). Its 3 critical secret findings (an example GUID in tests) are marked not exploitable; the critical SAST hit on the load-test mock (not shipped) and the rest are still to triage |
| MZ-01.00.92 | 479/s, 153 failed (main 462, 152; a busy host) | 16.0 s | 2.0 s | 748 pass | 0 vulnerabilities | No new scan: rescan fe2eb036 (MZ-01.00.82) is the latest known (not checked again for this release). Its 3 critical secret findings (an example GUID in tests) are marked not exploitable; the critical SAST hit on the load-test mock (not shipped) and the rest are still to triage |
| MZ-01.00.91 | 461/s, 45 failed (main 437, 430; a busy host) | 14.2 s | 3.1 s | 747 pass | 0 vulnerabilities | No new scan: rescan fe2eb036 (MZ-01.00.82) is the latest known (not checked again for this release). Its 3 critical secret findings (an example GUID in tests) are marked not exploitable; the critical SAST hit on the load-test mock (not shipped) and the rest are still to triage |
| MZ-01.00.90 | 469/s, 0 failed in its clean run (main 494, 0); other runs of both lost 0–298 to host pauses | 8.2 s | 1.6 s | 746 pass | 0 vulnerabilities | No new scan: rescan fe2eb036 (MZ-01.00.82) is the latest known (not checked again for this release). Its 3 critical secret findings (an example GUID in tests) are marked not exploitable; the critical SAST hit on the load-test mock (not shipped) and the rest are still to triage |
| MZ-01.00.89 | 501/s, 0 failed (main 502, 0) | 9.6 s | 644 ms | 741 pass | 0 vulnerabilities | No new scan: rescan fe2eb036 (MZ-01.00.82) is the latest known (not checked again for this release). Its 3 critical secret findings (an example GUID in tests) are marked not exploitable; the critical SAST hit on the load-test mock (not shipped) and the rest are still to triage |
| MZ-01.00.88 | 469/s and 445/s, 266 and 210 failed (main 456 and 473, 394 and 197; a busy host, both sides alike) | 18.8 s | 1.9 s | 736 pass | 0 vulnerabilities | No new scan: rescan fe2eb036 (MZ-01.00.82) is the latest known (not checked again for this release). Its 3 critical secret findings (an example GUID in tests) are marked not exploitable; the critical SAST hit on the load-test mock (not shipped) and the rest are still to triage |
| MZ-01.00.87 | 465/s, 84 failed (main 470, 89; a busier host than usual, both sides alike) | 13.2 s | 1.8 s | 723 pass | 0 vulnerabilities | No new scan: rescan fe2eb036 (MZ-01.00.82). Its 3 critical secret findings (an example GUID in tests) are marked not exploitable; the critical SAST hit on the load-test mock (not shipped) and the rest are still to triage |
| MZ-01.00.86 | 303/s and 285/s, 2,052 and 2,266 failed on a saturated host (main 375 and 278, 1,201 and 2,336) | 60 s (the client timeout, main too) | 24.1 s | 721 pass | 0 vulnerabilities | No new scan: rescan fe2eb036 (MZ-01.00.82). Its 3 critical secret findings (an example GUID in tests) are marked not exploitable; the critical SAST hit on the load-test mock (not shipped) and the rest are still to triage |
| MZ-01.00.85 | 498/s and 513/s, 0 failed (main 491 and 520, 0) | 6.3 s | 463 ms | 720 pass | 0 vulnerabilities | No new scan: rescan fe2eb036 (MZ-01.00.82). Its 3 critical secret findings (an example GUID in tests) are marked not exploitable; the critical SAST hit on the load-test mock (not shipped) and the rest are still to triage |
| MZ-01.00.84 | 502/s, 0 failed (main 497, 0) | 6.7 s | 593 ms | 698 pass | 0 vulnerabilities | No new scan: rescan fe2eb036 (MZ-01.00.82). Its 3 critical secret findings (an example GUID in tests) are marked not exploitable; the critical SAST hit on the load-test mock (not shipped) and the rest are still to triage |
| MZ-01.00.83 | 521/s, 0 failed (main 519, 0; the first pair 520 against 525, 0 failed) | 2.1 s | 205 ms | 696 pass | 0 vulnerabilities | No new scan: rescan fe2eb036 (MZ-01.00.82). Its 3 critical secret findings (an example GUID in tests) are now marked not exploitable; the critical SAST hit on the load-test mock (not shipped) and the rest are still to triage |
| MZ-01.00.82 | 492/s, 0 failed (main 489, 0; the first pair 48 against 104, in host stalls) | 9.6 s | 1.5 s | 688 pass | 0 vulnerabilities (nodemailer 10.0.13) | Rescan fe2eb036 (2026-10-18, every engine): 4 critical, 39 high, 17 medium, 26 low, 1 info, none triaged yet. Checked: the 3 critical secrets are an example GUID in tests, the critical SAST hit is the load-test mock (not shipped), nodemailer's CVE-2026-110869 is fixed here, zlib's CVE-2026-85091 is in the alpine base (the build's `apk upgrade` takes alpine's fix); 43 new since rescan 27982f85, mostly SAST in code added since, are still to triage |
| MZ-01.00.73 | 507/s, 0 failed (main 497, 10) | 6.8 s | 615 ms | 645 pass | 0 vulnerabilities | No new scan. Open: the 53 of rescan 27982f85 (MZ-01.00.52), all judged not exploitable |
| MZ-01.00.60 | 505/s, 0 failed (main 499, 0 failed) | 6.9 s | 501 ms | 566 pass | 0 vulnerabilities | No new scan. Open: the 53 of rescan 27982f85 (MZ-01.00.52), all judged not exploitable |
| MZ-01.00.59 | 513/s, 0 failed (main 518, 0 failed) | 6.2 s | 229 ms | 565 pass | 0 vulnerabilities | No new scan. Open: the 53 of rescan 27982f85 (MZ-01.00.52), all judged not exploitable |
| MZ-01.00.58 | 502/s, 0 failed (main 514, 31 failed) | 11.8 s | 648 ms | 559 pass | 0 vulnerabilities | No new scan. Open: the 53 of rescan 27982f85 (MZ-01.00.52), all judged not exploitable |
| MZ-01.00.57 | 499/s, 0 failed (main 512, 10 failed) | 6.4 s | 627 ms | 557 pass | 0 vulnerabilities | No new scan. Open: the 53 of rescan 27982f85 (MZ-01.00.52), all judged not exploitable |
| MZ-01.00.56 | 494/s, 0 failed (main 495, 0 failed) | 5.5 s | 345 ms | 548 pass | 0 vulnerabilities | No new scan. Open: the 53 of rescan 27982f85 (MZ-01.00.52), all judged not exploitable |
| MZ-01.00.55 | 522/s, 0 failed (main 514, 0 failed) | 4.7 s | 311 ms | 534 pass | 0 vulnerabilities | No new scan. Open: the 53 of rescan 27982f85 (MZ-01.00.52), all judged not exploitable |
| MZ-01.00.54 | 523/s, 0 failed (main 520, 0 failed) | 7.0 s (second run 4.9 s) | 212 ms | 534 pass | 0 vulnerabilities (`proxy-addr` updated) | No new scan. Open: the 53 of rescan 27982f85 (MZ-01.00.52), all judged not exploitable |
| MZ-01.00.53 | 527/s, 0 failed (main 524, 0 failed) | 0.3 s | 96 ms | 530 pass | 0 vulnerabilities | No new scan. Open: the 53 of rescan 27982f85 (MZ-01.00.52), all judged not exploitable |
| MZ-01.00.52 | 504/s, 2 failed (main 518, 0 failed) | 7.5 s | 483 ms | 526 pass | 0 vulnerabilities | Rescan 27982f85 (MZ-01.00.52): 1 critical, 20 high, 14 medium, 18 low, all judged not exploitable; 12 closed in code |
| MZ-01.00.51 | 480/s, 0 failed (main 514, 0 failed) | 9.4 s | 951 ms | 526 pass | 0 vulnerabilities | Scan 82d48cec of MZ-01.00.50: 6 critical, 20 high, 17 medium, 19 low, being triaged |
| MZ-01.00.50 | 510/s, 0 failed (main 506, 10 failed) | 5.9 s | 341 ms | 525 pass | 0 vulnerabilities | Last scan (MZ-01.00.26): no critical, high or medium open; 15 low judged false positives |
| MZ-01.00.49 | 498/s, 0 failed (main 469, 206 failed) | 8.3 s | 1.1 s | 521 pass | 0 vulnerabilities | same |
| MZ-01.00.48 | 498/s, 7 failed (main 489, 44 failed) | 8.2 s | 880 ms | 519 pass | 0 vulnerabilities | same |
| MZ-01.00.47 | 519/s, 0 failed (main 504) | 5.3 s | 310 ms | 506 pass | 0 vulnerabilities | same |
| MZ-01.00.46 | 468/s, 44 failed (host stalls; main 177) | 10.1 s | 1.3 s | 479 pass | 0 vulnerabilities | same |
| MZ-01.00.45 | 497/s, 0 failed | 7.9 s | 1.2 s | 478 pass | 0 vulnerabilities | same |
| MZ-01.00.44 | 520/s, 0 failed | 7.1 s | 384 ms | 461 pass | 0 vulnerabilities | same |
| MZ-01.00.43 | 511/s, 0 failed | 5.7 s | 224 ms | 461 pass | 0 vulnerabilities | same |
| MZ-01.00.42 | — (page-only change) | — | — | 455 pass | 0 vulnerabilities | same |
| MZ-01.00.41 | 519/s, 0 failed | 0.9 s | 171 ms | 455 pass | 0 vulnerabilities | same |
| MZ-01.00.40 | 516/s, 0 failed | 5.9 s | 183 ms | 445 pass | 0 vulnerabilities | same |
| MZ-01.00.39 | 512/s, 0 failed | 5.7 s | 240 ms | 439 pass | 0 vulnerabilities | same |
| MZ-01.00.38 | 518/s, 0 failed | 0.6 s | 146 ms | 430 pass | 0 vulnerabilities | same |
| MZ-01.00.37 | 508/s, 0 failed | 5.1 s | 179 ms | 427 pass | 0 vulnerabilities | same |
| MZ-01.00.36 | 492/s, 0 failed | 2.3 s | 118 ms | 421 pass | 0 vulnerabilities | same |
| MZ-01.00.35 | 529/s, 0 failed | 0.6 s | 113 ms | 414 pass | 0 vulnerabilities | same |
| MZ-01.00.34 | 514/s, 0 failed | 4.2 s | 122 ms | 407 pass | 0 vulnerabilities | same |
| MZ-01.00.33 | 511/s, 0 failed | 3.9 s | 172 ms | 407 pass | 0 vulnerabilities | same |
| MZ-01.00.32 | 511/s, 0 failed | 2.5 s | 145 ms | 402 pass | 0 vulnerabilities | same |
| MZ-01.00.31 | 524/s, 0 failed | 2.5 s | 106 ms | 388 pass | 0 vulnerabilities | same |
| MZ-01.00.30 | 524/s, 0 failed | 4.1 s | 371 ms | 386 pass | 0 vulnerabilities | same |
| MZ-01.00.29 | 508/s, 0 failed | 2.6 s | 206 ms | 375 pass | 0 vulnerabilities | same |
| MZ-01.00.26 | 506/s, 0 failed | 4.4 s | 237 ms | 359 pass | 0 vulnerabilities | Scanned (617100eb): the 1 high was fixed before release |

How it is measured, and what is open and why: [Performance and security status](docs/status.md). Sizing: [Performance and sizing](docs/performance.md).

## Documentation

| | |
| --- | --- |
| [User guide](docs/user-guide.md) | Every page and option, step by step, for administrators, analysts and developers. With recipes and troubleshooting. |
| [How it works](docs/how-it-works.md) | Architecture, the Checkmarx One API, credits and safety nets, storage, security. |
| [Updating](docs/updating.md) | New versions without downtime, sign-outs or data loss; rollback. |
| [HTTPS and hosting](docs/https-and-hosting.md) | Your certificate, automatic Let's Encrypt, or self-signed; and a checklist for hosting it safely. |
| [Containers](docs/container.md) | Docker / Podman / Compose options, proxies. |
| [Network and proxy](docs/network.md) | Directly or through your company's proxy, a step-by-step check, and what your network team needs to allow. |
| [Performance and sizing](docs/performance.md) | The 3000-user benchmark and the recommended server size. |
| [Performance and security status](docs/status.md) | Every version's benchmark, tests, dependency audit and Checkmarx One scan result. |
| [Audit log and backups](docs/audit-and-backup.md) | The tamper-evident audit log, backups, restore, moving servers. |
| [Cx Credits Calculator](docs/credit-projections.md) | A customer's credits for triage and remediation of their backlog and the findings still to come, and for Fusion scans; scope, an extra % and bundles, one-click projection reports with levers the customer moves (and their PDF), with or without project names, and email; a permission an Admin gives to roles. |
| [Primary branches](docs/primary-branches.md) | The branch each project is read on, choosing another on the Workbench, protected branches from the git hosts, and writing a primary branch to Checkmarx One. |
| [Fusion credits](docs/fusion-credits.md) | Credits for Fusion scans only: the calculator's plan, rates per model, branches, scheduled scans, emails when code grows, pausing Fusion when credits are spent. |
| [Languages](docs/languages.md) | The fifteen languages, in the app and the interactive report, right-to-left Arabic and Hebrew, and how translations are kept current and reviewed. |
| [Several tenants](docs/multi-tenant.md) | One server for several Checkmarx One tenants, each with its own connection, settings, credits, reports, audit log and people; a Super Admin manages them (with an activation code). |
| [When a connection does not work](docs/troubleshooting.md) | Every email server, Checkmarx One, git host and .env file problem MissionZero recognises, and the steps that fix each one. |
| [Hands-off and self-healing](docs/hands-off.md) | Set it up once, steer it by email (links and one-word replies), and how it checks, repairs and reports on itself. |
| [Govern](docs/govern.md) | Budgets of AI credits per person, group, project and application (Beta): Monitor or Enforce, CSV import and export, credit requests, restrictions in Checkmarx One and their restore, attribution, alerts by email and signed webhook, the cycle and the Checkmarx One permissions it needs, and the Security Champion role. |
| [Scan limits](docs/scan-limits.md) | How many scans each person may have running and queued at once (Beta): every initiator resolved to an email address, limits for all users, named people and the whole tenant, Report only and Enforce, which scans are cancelled, and the Checkmarx One APIs used. |
| [Activation codes](docs/activation-codes.md) | Add-ons unlocked with a code (Hebrew; Labs pages such as FAE Flush and Govern; several Checkmarx One tenants), and the product licence: CxMissionZero stops after 31 March 2027 (UTC) until a product activation code is entered. Applying one, and how they are issued. |
| [Value Map](docs/value-map.md) | Labs: the tenant's usage and value since its first scan, the findings lifecycle (fixed in code, changed away, reoccurred), integrations, people and bots, contributing developers and licence usage, and the value report as PowerPoint and PDF slides. |
| [Beta features](docs/beta-features.md) | Emailing the authors of vulnerable code (git blame, down to the exact developer), and matching usernames to addresses, on GitHub, GitLab, Azure DevOps and Bitbucket; Fusion results (the Risk Hub list of each project whose latest scan ran the AI engine, Fusion scans in gold and LAST scans in pink, here and on the Workbench, with each project's model and where it was set, what the AI added, its states, lines of code, AI scans and credits, the tenant's credits, its vulnerabilities in a side panel, and AI Triage and Remediation for them); FAE Flush (Findings Analysis on the whole tenant's backlog at once: each project's code scanned again on a `_FAE` copy, what it no longer reports marked Proposed not exploitable in the project itself, revalidated, with undo). Status board (every project's last scan and results at a glance, from the Workbench's data), Consolidated view (every connected tenant on one page, read only, for the people an Admin ticks) and Govern (budgets of AI credits, requests and reversible restrictions; [Govern](docs/govern.md)), each behind its activation code. Labs and every item in it are permissions on the role: Labs shows only while one of its items is turned on for the person. An Admin makes each one final when it has proved itself. |

## Licence, terms of use and contributing

- **[LICENSE](LICENSE): PolyForm Internal Use License 1.0.0.** Any organisation, every Checkmarx One customer included, may run and adapt CxMissionZero for its own internal business. Selling it, sublicensing it, distributing it or running it as a service for others is not allowed.
- **[TERMS.md](TERMS.md): the terms of use and disclaimer.**
  - It is independent of Checkmarx, and comes as is, with no warranty, support or fixes.
  - Neither the author nor Checkmarx is liable for its use or for credit discrepancies.
  - Credit figures, the audit log and reports are supporting information only, not for claims or disputes with Checkmarx.
- **Read them in the app:** Settings → About & terms of use.
- **Who accepts, and when.**
  - **In the app:** after the first sign-in, an Admin accepts the terms for the organisation before anything can be used, including emailed reports and automation. Each person then accepts them once. Changed terms are asked for again, and every acceptance is in the audit log.
  - **Automated setups:** `ACCEPT_TERMS=<your email>` accepts them for the organisation and everyone, on record under that name.
- **[CONTRIBUTING.md](CONTRIBUTING.md):** improvements are welcome, as issues and pull requests.
- **[CHANGELOG.md](CHANGELOG.md):** every version, when it was released, and what it brought.

## Develop

```bash
npm install
npm test                          # unit and end-to-end tests (mock Checkmarx One, fake mail server)
npm run test:browser              # the page in Chromium (Playwright); once: npx playwright install chromium
npm start                         # http://127.0.0.1:3000
loadtest/benchmark.sh 3000 120    # mixed-load benchmark
```

The version is `version` in `package.json`, shown as `MZ-xx.xx.xx` and bumped with every change merged to `main`. Pushing to `main` publishes `ghcr.io/cxsmtp/cxdetectiondatebasereminder:latest` after the tests, the browser tests and a container smoke test. The maintainer marks a published release as `:stable` with the **Promote to stable** workflow, run by hand.
