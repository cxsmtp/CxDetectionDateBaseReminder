# Security policy

## Supported versions

Only the latest MissionZero release (MZ-xx.xx.xx, shown under Help → About and in [CHANGELOG.md](CHANGELOG.md)) gets security fixes. Each fix ships as a new release through the usual update channel; [docs/updating.md](docs/updating.md) says how to take it.

## Reporting a vulnerability

Please report a suspected vulnerability privately, not in a public issue:

1. Open the repository's **Security** tab on GitHub.
2. Choose **Report a vulnerability**, and describe what you found, the version, and how to reproduce it.

You get an acknowledgement within five working days. Once the report is confirmed, the fix is released as soon as it is ready, and the reporter is credited in the CHANGELOG entry unless they ask otherwise.

## How each release is checked

Every release is scanned with Checkmarx One (SAST, SCA, KICS, secret detection, container and Scorecard checks), and `npm audit --omit=dev` is run. What was found and what was done about it, with the reason for each result judged not exploitable, is published in [docs/status.md](docs/status.md) and [docs/security/](docs/security/).
