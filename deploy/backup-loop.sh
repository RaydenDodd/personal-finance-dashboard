#!/bin/sh
set -eu
umask 077
mkdir -p /backups
chmod 700 /backups

backup_once() {
  # Docker can restart both containers together at boot, outside Compose's startup ordering.
  if ! pg_isready -q -t 5; then
    echo 'PostgreSQL is not ready for backup' >&2
    return 1
  fi
  stamp=$(date -u +%Y%m%dT%H%M%SZ) || return 1
  temporary=$(mktemp "/backups/.finance-${stamp}.XXXXXX") || return 1
  destination="/backups/finance-${stamp}.dump"
  # A function called in an if condition cannot rely on set -e for validation.
  if pg_dump --format=custom --no-owner --no-acl --file="$temporary" &&
    pg_restore --list "$temporary" >/dev/null &&
    mv "$temporary" "$destination"; then
    echo "Database backup completed at $stamp"
  else
    rm -f "$temporary"
    echo 'Database backup failed; existing backups retained' >&2
    return 1
  fi
}

prune_old_backups() {
  find /backups -maxdepth 1 -type f -name 'finance-*.dump' -mtime "+${BACKUP_RETENTION_DAYS:-30}" -delete
}

if [ "${1:-}" = once ]; then
  backup_once || exit 1
  prune_old_backups
  exit
fi

retry=15
while :; do
  if backup_once; then
    prune_old_backups || echo 'Could not prune old backups' >&2
    retry=15
    sleep 86400
  else
    echo "Scheduled backup will retry in $retry seconds" >&2
    sleep "$retry"
    retry=$((retry * 2))
    if [ "$retry" -gt 900 ]; then retry=900; fi
  fi
done
