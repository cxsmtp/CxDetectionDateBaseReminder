:<<"::END-OF-WINDOWS-PART"
@echo off
rem ---------------------------------------------------------------------------------------------------------------------
rem Start CxMissionZero in a container: one file for Windows, macOS and Ubuntu. Nothing to install, no permission to change.
rem
rem   Windows:          start-mz.cmd     in cmd;   .\start-mz.cmd   in PowerShell;   or double-click it
rem   macOS and Ubuntu: sh start-mz.cmd
rem
rem It uses Podman, or Docker when Podman is not installed; pulls the latest CxMissionZero; replaces a running
rem "mission-zero" container (its data stays in the "mission-zero-data" volume); and sets the time zone from this
rem machine's own, so CxMissionZero's schedules and reports run on its clock. With mission-zero.env next to this file,
rem its settings are used too. Then it shows the administrator's sign-in from CxMissionZero's log. Optional, set first:
rem   MZ_PORT=3000         the port on this machine
rem   MZ_TZ=Asia/Dubai     a time zone, instead of this machine's
rem   MZ_HTTPS=off         plain http (HTTPS with a self-signed certificate is the default)
rem   MZ_NAME, MZ_VOLUME   another container name or data volume (a second instance)
rem   MZ_DRY_RUN=1         print the command, run nothing
rem In cmd: set MZ_PORT=8443   In PowerShell: $env:MZ_PORT='8443'   On macOS and Ubuntu: MZ_PORT=8443 sh start-mz.cmd
rem
rem How one file serves both: cmd skips the first line (a label) and stops at "exit /b" below; sh reads everything up
rem to the END-OF-WINDOWS-PART line as text it ignores, and runs the part after it. Keep this file's line endings LF.
rem ---------------------------------------------------------------------------------------------------------------------
setlocal EnableExtensions DisableDelayedExpansion
set "IMAGE=ghcr.io/cxsmtp/cxdetectiondatebasereminder:latest"
set "NAME=mission-zero"
if defined MZ_NAME set "NAME=%MZ_NAME%"
set "VOLUME=mission-zero-data"
if defined MZ_VOLUME set "VOLUME=%MZ_VOLUME%"
set "PORT=3000"
if defined MZ_PORT set "PORT=%MZ_PORT%"
echo %PORT%| findstr /r /x "[0-9][0-9]*" >nul
if errorlevel 1 (echo MZ_PORT must be a number. 1>&2& exit /b 1)

set "ENGINE="
where docker >nul 2>&1
if not errorlevel 1 set "ENGINE=docker"
where podman >nul 2>&1
if not errorlevel 1 set "ENGINE=podman"
if not defined ENGINE (echo Install Podman Desktop from https://podman.io, or Docker Desktop, first. 1>&2& exit /b 1)

rem This machine's time zone as a name like Asia/Dubai: Windows gives it through its Windows Runtime calendar
rem (Windows PowerShell, part of Windows 10 and 11, reads it); PowerShell 7 can also convert Windows' own id.
set "TZNAME=%MZ_TZ%"
if not defined TZNAME for /f "usebackq delims=" %%z in (`powershell -NoProfile -NonInteractive -Command "$z=$null; try { $z=[Windows.Globalization.Calendar,Windows.Globalization,ContentType=WindowsRuntime]::new().GetTimeZone() } catch {}; if (-not $z) { try { $o=$null; if ([TimeZoneInfo]::TryConvertWindowsIdToIanaId([TimeZoneInfo]::Local.Id, [ref]$o)) { $z=$o } } catch {} }; if ($z -match '^[A-Za-z0-9_+/-]+$') { $z }" 2^>nul`) do set "TZNAME=%%z"
if not defined TZNAME (echo Could not tell this machine's time zone: using UTC. Set MZ_TZ to choose one. 1>&2& set "TZNAME=UTC")

set RUNARGS=run --pull=always -d --name "%NAME%" --restart unless-stopped -p "%PORT%:3000" -v "%VOLUME%:/data" -e "TZ=%TZNAME%"
if /i "%MZ_HTTPS%"=="off" set RUNARGS=%RUNARGS% -e HTTPS=off
if exist "%~dp0mission-zero.env" set RUNARGS=%RUNARGS% --env-file "%~dp0mission-zero.env"
set RUNARGS=%RUNARGS% --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges:true %IMAGE%

if "%MZ_DRY_RUN%"=="1" echo %ENGINE% %RUNARGS%
if "%MZ_DRY_RUN%"=="1" exit /b 0

rem Podman on Windows runs in its own small machine: start it when it is not running.
%ENGINE% info >nul 2>&1
if errorlevel 1 if "%ENGINE%"=="podman" podman machine start
%ENGINE% info >nul 2>&1
if errorlevel 1 (echo %ENGINE% is not running. Start Podman Desktop or Docker Desktop; with Podman alone, run once: podman machine init 1>&2& exit /b 1)

%ENGINE% rm -f "%NAME%" >nul 2>&1
%ENGINE% %RUNARGS%
if errorlevel 1 (echo %ENGINE% could not start CxMissionZero. 1>&2& exit /b 1)
set "SCHEME=https"
if /i "%MZ_HTTPS%"=="off" set "SCHEME=http"
echo CxMissionZero is starting at %SCHEME%://localhost:%PORT% (time zone %TZNAME%).
echo Waiting for the administrator's sign-in in its log...

rem Wait until the log says the sign-in is ready, up to about 90 seconds.
set "READY="
for /l %%i in (1,1,90) do if not defined READY (
  %ENGINE% logs "%NAME%" 2>&1 | findstr /l /c:"[access]" /c:"Sign in with:" >nul && set "READY=1"
  if not defined READY ping -n 2 127.0.0.1 >nul
)
if not defined READY echo The sign-in is not in the log yet. See it with: %ENGINE% logs %NAME%

rem The administrator: from the first start's "Email:" line, or a later start's "an administrator is ..." line.
set "ADMINUSER=admin@mission-zero.local"
for /f "tokens=2" %%e in ('%ENGINE% logs "%NAME%" 2^>^&1 ^| findstr /l /c:"Email:"') do set "ADMINUSER=%%e"
for /f "tokens=11" %%e in ('%ENGINE% logs "%NAME%" 2^>^&1 ^| findstr /l /c:"an administrator is"') do set "ADMINUSER=%%e"
if "%ADMINUSER:~-1%"=="." set "ADMINUSER=%ADMINUSER:~0,-1%"
rem The generated password: kept in /data until the administrator chooses their own (letters, digits and dashes only).
set "ADMINPASS="
for /f "delims=" %%p in ('%ENGINE% exec "%NAME%" cat /data/first-admin-password.txt 2^>nul') do set "ADMINPASS=%%p"

echo The whole log: %ENGINE% logs %NAME%
echo.
echo Username: %ADMINUSER%
if defined ADMINPASS echo Password: %ADMINPASS%   (to see it again: %ENGINE% exec %NAME% cat /data/first-admin-password.txt)
if not defined ADMINPASS echo Password: the one the administrator chose at first sign-in. Lost it? %ENGINE% exec %NAME% node scripts/reset-admin.mjs
exit /b 0
::END-OF-WINDOWS-PART
# ---- macOS and Ubuntu: sh ---------------------------------------------------------------------------------------------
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
if [ "${MZ_HTTPS:-}" = off ]; then set -- "$@" -e HTTPS=off; fi
if [ -f "$HERE/mission-zero.env" ]; then set -- "$@" --env-file "$HERE/mission-zero.env"; fi
set -- "$@" --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges:true "$IMAGE"

if [ "${MZ_DRY_RUN:-}" = 1 ]; then echo "$ENGINE" "$@"; exit 0; fi

# Podman on macOS runs in its own small machine: start it when it is not running.
if ! "$ENGINE" info >/dev/null 2>&1 && [ "$ENGINE" = podman ]; then podman machine start || true; fi
if ! "$ENGINE" info >/dev/null 2>&1; then echo "$ENGINE is not running or cannot be reached (Docker: start Docker Desktop, or add yourself to the docker group; Podman on macOS: podman machine init, once)." >&2; exit 1; fi

"$ENGINE" rm -f "$NAME" >/dev/null 2>&1 || true
"$ENGINE" "$@"
SCHEME=https; if [ "${MZ_HTTPS:-}" = off ]; then SCHEME=http; fi
echo "CxMissionZero is starting at $SCHEME://localhost:$PORT (time zone $TZ_NAME)."
echo "Waiting for the administrator's sign-in in its log..."

# Wait until the log says the sign-in is ready, up to about 90 seconds.
i=0; READY=
while [ "$i" -lt 90 ]; do
  if "$ENGINE" logs "$NAME" 2>&1 | grep -q -F -e '[access]' -e 'Sign in with:'; then READY=1; break; fi
  i=$((i + 1)); sleep 1
done
if [ -z "$READY" ]; then echo "The sign-in is not in the log yet. See it with: $ENGINE logs $NAME"; fi

# The administrator: from the first start's "Email:" line, or a later start's "an administrator is ..." line.
ADMIN_USER=$("$ENGINE" logs "$NAME" 2>&1 | sed -n 's/^ *Email: *\([^ ]*\).*$/\1/p; s/^.*an administrator is \([^ ]*\)\. Lost.*$/\1/p' | tail -n 1 || true)
if [ -z "$ADMIN_USER" ]; then ADMIN_USER=admin@mission-zero.local; fi
# The generated password: kept in /data until the administrator chooses their own.
ADMIN_PASS=$("$ENGINE" exec "$NAME" cat /data/first-admin-password.txt 2>/dev/null || true)

echo "The whole log: $ENGINE logs $NAME"
echo
echo "Username: $ADMIN_USER"
if [ -n "$ADMIN_PASS" ]; then echo "Password: $ADMIN_PASS   (to see it again: $ENGINE exec $NAME cat /data/first-admin-password.txt)"
else echo "Password: the one the administrator chose at first sign-in. Lost it? $ENGINE exec $NAME node scripts/reset-admin.mjs"; fi
