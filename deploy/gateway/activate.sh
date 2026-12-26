#!/bin/sh
# The shared tunnel supersedes direct TLS. Never install or reload a retired site.
set -eu
cd "$(CDPATH= cd -- "$(dirname -- "$0")/../.." && pwd)"
umask 077
python3 - <<'PY'
from pathlib import Path
import json,sqlite3
proof=Path('private/pwa-security/release-checks.json')
if not proof.exists() or proof.stat().st_mode & 0o077:
 raise SystemExit('Private release verification is missing or has unsafe permissions; public finance remains staged.')
evidence=json.loads(proof.read_text())
for key in ['ownerEnrollmentVerified','mfaTestsPassed','edgeTestsPassed','failClosedPassed','privateMcpFreshAuthPassed','publicAndPrivateAuthPassed','mobileBrowserTestsPassed']:
 if evidence.get(key) is not True: raise SystemExit('Required security verification is incomplete; public finance remains staged.')
db=sqlite3.connect('file:private/finance-gateway/state/db.sqlite3?mode=ro',uri=True)
if db.execute('SELECT COUNT(*) FROM totp_configurations WHERE username=?',('rayden',)).fetchone()[0] != 1:
 raise SystemExit('Real owner authenticator enrollment is missing; public finance remains staged.')
PY
python3 deploy/gateway/check-origin.py --check-retired
echo 'Enrollment and current routing verified. Networking owns ingress activation. No routes were changed.'

