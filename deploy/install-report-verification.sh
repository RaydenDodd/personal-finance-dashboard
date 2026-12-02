#!/bin/sh
# Run on the Pi after pulling the release, before recreating the backend.
set -eu
cd "$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)"
[ "$(id -u)" = 0 ] || { echo 'Run with sudo.' >&2; exit 1; }
[ -f /etc/finance-operations/email.json ] || { echo 'Existing SMTP configuration not found.' >&2; exit 1; }
gid=29317
name=finance-report-bridge
existing=$(getent group "$gid" || true)
if [ -z "$existing" ]; then
    groupadd --system --gid "$gid" "$name"
elif [ "${existing%%:*}" != "$name" ]; then
    echo "GID $gid is already assigned to another group; stop and review." >&2
    exit 1
fi
install -d -o root -g "$gid" -m 0750 /var/lib/finance-report-bridge
install -m 0644 deploy/finance-report-verification.service /etc/systemd/system/finance-report-verification.service
systemctl daemon-reload
systemctl enable finance-report-verification.service
systemctl restart finance-report-verification.service
# Wait for the service's socket, not for any SMTP transaction.
for i in 1 2 3 4 5 6 7 8 9 10; do
    if [ -S /var/lib/finance-report-bridge/verification.sock ] && systemctl is-active --quiet finance-report-verification.service; then
        echo 'Report verification bridge is active. No email sent.'
        exit 0
    fi
    sleep 1
done
systemctl status finance-report-verification.service --no-pager || true
exit 1
