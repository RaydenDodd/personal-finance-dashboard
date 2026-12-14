#!/bin/sh
# Run from the Docker host. Only the script is mounted, with no database or host backup directory.
set -eu
cd "$(dirname "$0")"
docker run --rm -i --pull=never --network none --read-only --user 1000:1000 \
  --tmpfs /tmp:exec,mode=1777 --tmpfs /backups:uid=1000,gid=1000,mode=0700 \
  -v "$PWD/backup-loop.sh:/loop.sh:ro" --entrypoint /bin/sh postgres:16-alpine -es <<'TEST'
set -u
export PATH="/tmp:$PATH"
echo existing > /backups/finance-previous.dump
touch -t 202001010000 /backups/finance-expired.dump
cat >/tmp/pg_isready <<'EOF'
#!/bin/sh
n=$(cat /tmp/count)
echo $((n+1)) > /tmp/count
test "$n" -ge 8
EOF
cat >/tmp/pg_dump <<'EOF'
#!/bin/sh
for arg do
  case "$arg" in --file=*) echo fixture > "${arg#--file=}" ;; esac
done
test "$(cat /tmp/count)" -ne 9
EOF
cat >/tmp/pg_restore <<'EOF'
#!/bin/sh
test "$1" = --list && test "$(cat "$2")" = fixture && test "$(cat /tmp/count)" -ne 10
EOF
cat >/tmp/sleep <<'EOF'
#!/bin/sh
echo "$1" >> /tmp/delays
if [ "$1" = 86400 ]; then exit 42; fi
test "$(cat /tmp/count)" -le 10 || exit 43
EOF
chmod +x /tmp/pg_* /tmp/sleep

# Deployment must fail immediately on database, dump and validation errors.
for n in 0 8 9; do
  echo "$n" >/tmp/count
  if sh /loop.sh once >/tmp/once.log 2>&1; then exit 1; fi
  test ! -e /tmp/delays
  test "$(ls -A /backups | wc -l)" -eq 2
  test -f /backups/finance-expired.dump
done
echo 'PASS: one-shot failures preserve prior dumps and never publish partial files'

# Start before Postgres, reach the retry cap, then fail a dump and its next validation.
echo 0 >/tmp/count
status=0
sh /loop.sh >/tmp/scheduled.log 2>&1 || status=$?
test "$status" -eq 42
test "$(xargs </tmp/delays)" = "15 30 60 120 240 480 900 900 900 900 86400"
test "$(grep -c 'Database backup completed' /tmp/scheduled.log)" -eq 1
test "$(cat /backups/finance-previous.dump)" = existing
test ! -e /backups/finance-expired.dump
test "$(cat /backups/finance-2*.dump)" = fixture
test "$(ls -A /backups | wc -l)" -eq 2
echo 'PASS: scheduled retries, validated recovery, retention and daily cadence'
TEST
