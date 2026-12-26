#!/usr/bin/env bash
# Run from the verified active MoneyMatter release, after the Caddy/MFA rehearsal.
set -euo pipefail
umask 077
stage=$(realpath "${1:?Pass the private staging directory}")
scripts=$(dirname "$(realpath "$0")")
envfile=$(realpath .env.pi.local)
exec 9>private/prebuilt-deploy.lock
flock -n 9 || { echo 'Finance deployment already running'; exit 1; }
compose() { docker compose --env-file .env.pi.local -p personal-finance-dashboard -f docker-compose.pi.yml "$@"; }
cmp -s "$stage/rollback/env.pi.local" "$envfile"
cmp -s "$stage/candidate/configuration.yml" private/finance-gateway/configuration.yml
test "$(stat -c %a "$envfile")" = 600
python3 - "$scripts" "$stage" <<'PY'
import runpy, sys
from pathlib import Path
scripts, stage = map(Path, sys.argv[1:])
profile = runpy.run_path(str(scripts / 'stage-origins.py'))
if profile['public_profile']((stage / 'rollback/env.pi.local').read_text()) != (stage / 'candidate/env.pi.local').read_text():
    raise SystemExit('Candidate differs from the approved origin-only change')
PY
python3 "$scripts/check-origin.py" --gateway-only
for service in backend investment-worker frontend; do
  cid=$(compose ps -q "$service")
  test -n "$cid"
  test "$(docker inspect -f '{{.State.Health.Status}}' "$cid")" = healthy
  test "$(docker inspect -f '{{.Image}}' "$cid")" = "$(docker image inspect "$(docker inspect -f '{{.Config.Image}}' "$cid")" -f '{{.Id}}')"
  test "$(compose config --hash "$service" | awk '{print $2}')" = "$(docker inspect -f '{{index .Config.Labels "com.docker.compose.config-hash"}}' "$cid")"
done
log="$stage/profile-$(date -u +%Y%m%dT%H%M%SZ).log"
compose run --rm --no-deps backup once >>"$log" 2>&1
echo 'Pre-switch backup passed'
change_profile() {
  compose stop investment-worker >>"$log" 2>&1
  install -m 600 "$1" "$envfile.next"
  mv -fT "$envfile.next" "$envfile"
  compose config --quiet >>"$log" 2>&1
  for service in backend investment-worker frontend; do
    compose up --no-deps --no-build --pull never --wait --wait-timeout 300 -d "$service" >>"$log" 2>&1
    test "$(docker inspect -f '{{.State.Health.Status}}' "$(compose ps -q "$service")")" = healthy
    echo "$service healthy"
  done
}
rollback() {
  trap - EXIT
  echo 'Internal verification failed. Restoring the previous app profile.'
  change_profile "$stage/rollback/env.pi.local"
  python3 "$scripts/check-origin.py" --legacy
}
trap rollback EXIT
change_profile "$stage/candidate/env.pi.local"
python3 "$scripts/check-origin.py"
python3 "$scripts/check-origin.py" --legacy --gateway-only
cmp -s "$envfile" "$stage/candidate/env.pi.local"
trap - EXIT
echo 'Public origin active and verified locally.'
