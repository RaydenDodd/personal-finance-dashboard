#!/bin/sh
set -eu
cd "$(CDPATH= cd -- "$(dirname -- "$0")/../.." && pwd)"
docker compose --env-file .env.pi.local -f deploy/gateway/compose.yml ps
systemctl is-active caddy finance-ingress.service finance-gateway-backup.timer
python3 deploy/gateway/check-origin.py "$@"
