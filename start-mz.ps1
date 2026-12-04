#!/bin/sh
echo --% >/dev/null;: ' | out-null
<#'
# ----------------------------------------------------------------------------------------------------------------------
# Start CxMissionZero in a container: one file for Windows, macOS and Ubuntu.
#
#   Windows (PowerShell):   powershell -ExecutionPolicy Bypass -File .\start-mz.ps1   (no permission to change)
#   macOS and Ubuntu:       sh start-mz.ps1                                          (no permission to change)
#                       or  chmod +x start-mz.ps1   once, then   ./start-mz.ps1
#   To run .\start-mz.ps1 directly on Windows instead: Unblock-File .\start-mz.ps1 once (a downloaded file is
#   marked as from the internet), and allow local scripts: Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
#
# It uses Podman, or Docker when Podman is not installed; pulls the latest CxMissionZero; replaces a running
# "mission-zero" container (its data stays in the "mission-zero-data" volume); and sets the time zone from this
# machine's own (CxMissionZero's schedules and reports then run on its clock). With mission-zero.env next to this file,
# its settings are used too. Optional, before running it:
#   MZ_PORT=3000         the port on this machine
#   MZ_TZ=Asia/Dubai     a time zone, instead of this machine's
#   MZ_HTTPS=off         plain http (HTTPS with a self-signed certificate is the default)
#   MZ_NAME, MZ_VOLUME   another container name or data volume (a second instance)
#   MZ_DRY_RUN=1         print the command, run nothing
# On Windows set them first with $env:MZ_PORT='8443'; on macOS and Ubuntu: MZ_PORT=8443 sh start-mz.ps1
#
# The first lines make each shell skip the other's part: sh runs the part below and exits before PowerShell's;
# PowerShell reads all of it as one block comment, up to the end of the shell part. Keep this file's line
# endings LF, and never write the two characters that close a PowerShell block comment above that point.
# ----------------------------------------------------------------------------------------------------------------------
set -eu
IMAGE=ghcr.io/cxsmtp/cxdetectiondatebasereminder:latest
NAME=${MZ_NAME:-mission-zero}
VOLUME=${MZ_VOLUME:-mission-zero-data}
PORT=${MZ_PORT:-3000}
HERE=$(cd "$(dirname "$0")" && pwd)

if command -v podman >/dev/null 2>&1; then ENGINE=podman
elif command -v docker >/dev/null 2>&1; then ENGINE=docker
else echo "Install Podman (https://podman.io) or Docker first." >&2; exit 1
fi

# This machine's time zone: Ubuntu says it through timedatectl or /etc/timezone, macOS and the rest through the
# /etc/localtime link (.../zoneinfo/Asia/Dubai).
TZ_NAME=${MZ_TZ:-}
if [ -z "$TZ_NAME" ] && command -v timedatectl >/dev/null 2>&1; then TZ_NAME=$(timedatectl show -p Timezone --value 2>/dev/null || true); fi
if [ -z "$TZ_NAME" ] && [ -r /etc/timezone ]; then TZ_NAME=$(head -n 1 /etc/timezone); fi
if [ -z "$TZ_NAME" ] && [ -L /etc/localtime ]; then TZ_NAME=$(readlink /etc/localtime | sed 's#^.*zoneinfo/##'); fi
case "$TZ_NAME" in ''|*[!A-Za-z0-9_+/-]*) echo "Could not tell this machine's time zone: using UTC (set MZ_TZ to choose one)." >&2; TZ_NAME=UTC ;; esac
case "$PORT" in ''|*[!0-9]*) echo "MZ_PORT must be a number." >&2; exit 1 ;; esac

set -- run --pull=always -d --name "$NAME" --restart unless-stopped -p "$PORT:3000" -v "$VOLUME:/data" -e "TZ=$TZ_NAME"
[ "${MZ_HTTPS:-}" = off ] && set -- "$@" -e HTTPS=off
[ -f "$HERE/mission-zero.env" ] && set -- "$@" --env-file "$HERE/mission-zero.env"
set -- "$@" --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges:true "$IMAGE"

if [ "${MZ_DRY_RUN:-}" = 1 ]; then echo "$ENGINE" "$@"; exit 0; fi
"$ENGINE" rm -f "$NAME" >/dev/null 2>&1 || true
"$ENGINE" "$@"
SCHEME=https; [ "${MZ_HTTPS:-}" = off ] && SCHEME=http
echo "CxMissionZero is starting at $SCHEME://localhost:$PORT (time zone $TZ_NAME)."
echo "First start: the administrator's email and password are in: $ENGINE logs $NAME"
exit #>

# ---- Windows: PowerShell ---------------------------------------------------------------------------------------------
$ErrorActionPreference = 'Stop'
$Image = 'ghcr.io/cxsmtp/cxdetectiondatebasereminder:latest'
$Name = if ($env:MZ_NAME) { $env:MZ_NAME } else { 'mission-zero' }
$Volume = if ($env:MZ_VOLUME) { $env:MZ_VOLUME } else { 'mission-zero-data' }
$Port = if ($env:MZ_PORT) { $env:MZ_PORT } else { '3000' }
if ($Port -notmatch '^[0-9]+$') { Write-Error 'MZ_PORT must be a number.'; exit 1 }

if (Get-Command podman -ErrorAction SilentlyContinue) { $Engine = 'podman' }
elseif (Get-Command docker -ErrorAction SilentlyContinue) { $Engine = 'docker' }
else { Write-Error 'Install Podman (https://podman.io) or Docker Desktop first.'; exit 1 }

# This machine's time zone, as a name like Asia/Dubai: Windows' own (its Windows Runtime calendar gives that name);
# PowerShell 7 can also convert Windows' id ("Arabian Standard Time").
$Tz = $env:MZ_TZ
if (-not $Tz) {
  try { $Tz = [Windows.Globalization.Calendar,Windows.Globalization,ContentType=WindowsRuntime]::new().GetTimeZone() } catch { $Tz = $null }
}
if (-not $Tz) {
  try {
    $id = [System.TimeZoneInfo]::Local.Id
    if ($id -match '/') { $Tz = $id }
    else { $iana = $null; if ([System.TimeZoneInfo]::TryConvertWindowsIdToIanaId($id, [ref]$iana)) { $Tz = $iana } }
  } catch { $Tz = $null }
}
if (-not $Tz -or $Tz -notmatch '^[A-Za-z0-9_+/-]+$') {
  Write-Warning "Could not tell this machine's time zone: using UTC (set `$env:MZ_TZ to choose one)."
  $Tz = 'UTC'
}

$run = @('run', '--pull=always', '-d', '--name', $Name, '--restart', 'unless-stopped', '-p', "${Port}:3000", '-v', "${Volume}:/data", '-e', "TZ=$Tz")
if ($env:MZ_HTTPS -eq 'off') { $run += @('-e', 'HTTPS=off') }
$envFile = Join-Path $PSScriptRoot 'mission-zero.env'
if (Test-Path $envFile) { $run += @('--env-file', $envFile) }
$run += @('--read-only', '--tmpfs', '/tmp', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges:true', $Image)

if ($env:MZ_DRY_RUN -eq '1') { Write-Output "$Engine $($run -join ' ')"; exit 0 }
$ErrorActionPreference = 'Continue'
& $Engine rm -f $Name *> $null
& $Engine @run
if ($LASTEXITCODE -ne 0) { Write-Error "$Engine could not start CxMissionZero (exit $LASTEXITCODE)."; exit $LASTEXITCODE }
$scheme = if ($env:MZ_HTTPS -eq 'off') { 'http' } else { 'https' }
Write-Output "CxMissionZero is starting at ${scheme}://localhost:$Port (time zone $Tz)."
Write-Output "First start: the administrator's email and password are in: $Engine logs $Name"
