#!/bin/sh
# ----------------------------------------------------------------------------------------------------------------------
# Start CxMissionZero in a container on a Mac.
#
#   In Terminal:     sh start-mz.command                    (no permission to change)
#   By double-click: once, in Terminal:  chmod +x start-mz.command; xattr -d com.apple.quarantine start-mz.command
#                    (a downloaded file is neither runnable nor trusted until then), then double-click it in Finder.
#
# It uses Podman, or Docker when Podman is not installed, and starts Podman's machine or Docker Desktop when they are
# not running; pulls the latest CxMissionZero; replaces a running "mission-zero" container (its data stays in the
# "mission-zero-data" volume); and sets the time zone from this Mac's own, so CxMissionZero's schedules and reports run
# on its clock. With mission-zero.env next to this file, its settings are used too. Its last two lines are the
# administrator's username and password. Optional, set first (MZ_PORT=8443 sh start-mz.command):
#   MZ_PORT=3000         the port on this Mac
#   MZ_TZ=Asia/Dubai     a time zone, instead of this Mac's
#   MZ_HTTPS=off         plain http (HTTPS with a self-signed certificate is the default)
#   MZ_NAME, MZ_VOLUME   another container name or data volume (a second instance)
#   MZ_DRY_RUN=1         print the command, run nothing
#
# Windows and Ubuntu: start-mz.cmd does the same (its second half is this file's; keep the two in step, a test does).
# ----------------------------------------------------------------------------------------------------------------------
set -eu
IMAGE=ghcr.io/cxsmtp/cxdetectiondatebasereminder:latest
NAME=${MZ_NAME:-mission-zero}
VOLUME=${MZ_VOLUME:-mission-zero-data}
PORT=${MZ_PORT:-3000}
HERE=$(cd "$(dirname "$0")" && pwd)
# Opened from Finder, the shell may not have the folders Podman, Homebrew and Docker Desktop install into.
PATH=$PATH:/opt/podman/bin:/opt/homebrew/bin:/usr/local/bin:/Applications/Docker.app/Contents/Resources/bin
export PATH

if command -v podman >/dev/null 2>&1; then ENGINE=podman
elif command -v docker >/dev/null 2>&1; then ENGINE=docker
else echo "Install Podman Desktop (https://podman.io) or Docker Desktop first." >&2; exit 1
fi

# This Mac's time zone: the /etc/localtime link (/var/db/timezone/zoneinfo/Asia/Dubai).
TZ_NAME=${MZ_TZ:-}
if [ -z "$TZ_NAME" ] && [ -L /etc/localtime ]; then TZ_NAME=$(readlink /etc/localtime | sed 's#^.*zoneinfo/##'); fi
case "$TZ_NAME" in ''|*[!A-Za-z0-9_+/-]*) echo "Could not tell this Mac's time zone: using UTC (set MZ_TZ to choose one)." >&2; TZ_NAME=UTC ;; esac
case "$PORT" in ''|*[!0-9]*) echo "MZ_PORT must be a number." >&2; exit 1 ;; esac

set -- run --pull=always -d --name "$NAME" --restart unless-stopped -p "$PORT:3000" -v "$VOLUME:/data" -e "TZ=$TZ_NAME"
if [ "${MZ_HTTPS:-}" = off ]; then set -- "$@" -e HTTPS=off; fi
if [ -f "$HERE/mission-zero.env" ]; then set -- "$@" --env-file "$HERE/mission-zero.env"; fi
set -- "$@" --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges:true "$IMAGE"

if [ "${MZ_DRY_RUN:-}" = 1 ]; then echo "$ENGINE" "$@"; exit 0; fi

# On a Mac, Podman runs in its own small machine (made once, the first time) and Docker in Docker Desktop: start them.
if ! "$ENGINE" info >/dev/null 2>&1; then
  if [ "$ENGINE" = podman ]; then
    if [ -z "$(podman machine list --format '{{.Name}}' 2>/dev/null)" ]; then podman machine init || true; fi
    podman machine start || true
  else
    open -a Docker 2>/dev/null || true
    echo "Waiting for Docker Desktop to start..."
    i=0; while [ "$i" -lt 60 ] && ! docker info >/dev/null 2>&1; do i=$((i + 1)); sleep 2; done
  fi
fi
if ! "$ENGINE" info >/dev/null 2>&1; then echo "$ENGINE is not running: start Podman Desktop or Docker Desktop, then run this again." >&2; exit 1; fi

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
