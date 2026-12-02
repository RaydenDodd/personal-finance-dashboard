#!/bin/bash
if [ -z "${BASH_VERSION:-}" ]; then exec bash "$0" "$@"; fi
set -euo pipefail
# Use bash for a live tee log without masking the deployment's exit status.
cd "$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)"
umask 077
mkdir -p private/deploy-logs
log="private/deploy-logs/deploy-frontend-$(date -u +%Y%m%dT%H%M%SZ)-$$.log"
# Outer process owns the pipeline and preserves both command and logging failures.
if [ "${1:-}" != "--logged" ]; then
  set +e
  bash "deploy/deploy-frontend.sh" --logged 2>&1 | tee "$log" | python3 deploy/concise-output.py
  statuses=("${PIPESTATUS[@]}")
  if [ "${statuses[0]}" -eq 0 ] && [ "${statuses[1]}" -eq 0 ] && [ "${statuses[2]}" -eq 0 ]; then
    printf '\033[32mPASS: frontend deployed and healthy.\033[0m\n' | tee -a "$log"
    printf 'Log: %s\n' "$log"
    exit 0
  fi
  printf '\033[31mFAIL: frontend deployment did not complete successfully. DO NOT PROCEED.\033[0m\n' | tee -a "$log"
  tail -n 20 "$log"
  printf 'Log: %s\n' "$log"
  exit 1
fi
start_seconds=$SECONDS
trap 'printf "Total deployment elapsed: %ss\\n" "$((SECONDS-start_seconds))"' EXIT
set -x
exec 9>private/prebuilt-deploy.lock
flock -n 9 || { echo 'Another prebuilt deployment is running.' >&2; exit 1; }
git diff --quiet && git diff --cached --quiet || {
  echo 'Tracked local changes exist; review them before deploying.' >&2
  exit 1
}
previous_head=$(git rev-parse HEAD)
echo 'STEP: Checking release source and artifact'
git fetch origin dev
git merge --ff-only origin/dev
commit=$(git rev-parse HEAD)
if [ "$previous_head" != "$commit" ]; then
  exec 9>&-
  exec bash deploy/deploy-frontend.sh --logged
fi
test "$commit" = "$(git rev-parse origin/dev)" || { echo 'HEAD is not origin/dev.' >&2; exit 1; }
artifact="private/frontend-$commit"
test -f "$artifact/source-commit.txt" || { echo "Missing uploaded artifact: $artifact" >&2; exit 1; }
test "$(cat "$artifact/source-commit.txt")" = "$commit" || { echo 'Artifact commit mismatch.' >&2; exit 1; }
python3 deploy/artifacts.py verify frontend "$artifact" >/dev/null
compose() { docker compose --env-file .env.pi.local -f docker-compose.pi.yml "$@"; }
compose config --quiet
service=frontend
image=personal-finance-dashboard-frontend
container=$(compose ps -q "$service")
test -n "$container" || { echo "No running $service container; use the initial deployment guide." >&2; exit 1; }
previous=$(docker inspect --format '{{.Image}}' "$container")
fingerprint=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["artifactId"])' "$artifact/artifact-manifest.json")
installed=$(docker inspect --format '{{index .Config.Labels "org.moneymatter.artifact-id"}}' "$container")
if [ "$installed" = "$fingerprint" ]; then
  test "$(docker inspect --format '{{.State.Health.Status}}' "$container")" = healthy || { echo 'Unchanged service is unhealthy; investigate before deployment.' >&2; exit 1; }
  echo 'Component inputs unchanged and service healthy; no restart needed.'
  exit 0
fi
docker tag "$previous" "$image:previous"
echo 'STEP: Building replacement image from verified artifact'
time sh deploy/build-prebuilt-frontend.sh "$artifact"
echo 'STEP: Restarting affected service and checking health'
if ! time compose up -d --no-deps --no-build --wait --wait-timeout 300 "$service"; then
  echo "Deployment failed. Previous image retained as $image:previous." >&2
  echo 'Inspect logs before rollback; an image rollback cannot reverse database migrations.' >&2
  exit 1
fi
compose ps
echo "Deployed $service from $commit; previous image retained as $image:previous."
