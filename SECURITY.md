# Security policy

## Supported versions

Only the latest MissionZero release (MZ-xx.xx.xx, shown under Help → About and in [CHANGELOG.md](CHANGELOG.md)) gets security fixes. Each fix ships as a new release through the usual update channel; [docs/updating.md](docs/updating.md) says how to take it.

## Reporting a vulnerability

Please report a suspected vulnerability privately, not in a public issue, through GitHub's private vulnerability reporting: <https://github.com/cxsmtp/CxDetectionDateBaseReminder/security/advisories/new> (or the repository's **Security** tab → **Report a vulnerability**). Describe what you found, the version, and how to reproduce it.

What happens next:

- You get an acknowledgement within 5 working days.
- Within 14 days we confirm whether it is a vulnerability, and how severe, or explain why not.
- A confirmed vulnerability is fixed in a new release as soon as the fix is ready, within 90 days of the report at the latest. The advisory is published, and the reporter credited in the CHANGELOG entry unless they ask otherwise, once the fix is released. Please keep the details private until then.

## How each release is checked

Every release is scanned with Checkmarx One (SAST, SCA, KICS, secret detection, container and Scorecard checks), and `npm audit --omit=dev` is run. What was found and what was done about it, with the reason for each result judged not exploitable, is published in [docs/status.md](docs/status.md) and [docs/security/](docs/security/).
