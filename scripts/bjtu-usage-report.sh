#!/bin/sh
# Server-side helper for scripts/fetch-usage-report.ps1.
# Installed by root at /usr/local/sbin/bjtu-usage-report; bjtu-maint may run it
# through sudo -n -u bjtu-npc. It can do exactly two things: generate the six
# aggregate files into a fresh /tmp/bjtu-usage.* directory, or delete one of
# those directories again.
set -eu

app=${APP_DIR:-/opt/bjtu-npc/current}
db=${DB:-/var/lib/bjtu-npc/playthroughs.sqlite}

case "${1:-}" in
  --clean)
    [ "$#" -eq 2 ] || exit 2
    case "$2" in
      /tmp/bjtu-usage.*) rm -rf -- "$2"; exit 0 ;;
      *) echo 'refusing to delete outside /tmp/bjtu-usage.*' >&2; exit 2 ;;
    esac
    ;;
  '')
    umask 077
    # Only prune reports older than an hour: deleting fresh ones broke a second
    # run that was still downloading from the first run's directory.
    find /tmp -maxdepth 1 -name 'bjtu-usage.*' -type d -mmin +60 -exec rm -rf -- {} + 2>/dev/null || true
    out=$(mktemp -d /tmp/bjtu-usage.XXXXXX)
    "$app/node" "$app/scripts/usage-report.js" "$db" "$out" >/dev/null
    chmod 755 "$out"
    chmod 644 "$out"/*
    printf '%s\n' "$out"
    ;;
  *)
    echo 'usage: bjtu-usage-report [--clean /tmp/bjtu-usage.XXXXXX]' >&2
    exit 2
    ;;
esac
