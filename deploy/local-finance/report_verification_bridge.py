"""Private Unix-socket bridge from authenticated MoneyMatter routes to Pi SMTP.

The web backend supplies its authenticated user ID, never an arbitrary destination.
The bridge resolves the current opted-in account and recipient itself and stores
only a salted code digest, expiration and bounded attempt/send history.
"""
import hashlib
import hmac
import json
import os
from pathlib import Path
import re
import secrets
import socketserver
import stat
import tempfile
import time

import report_authorization as authorization
from scoped_api import report_candidates

SOCKET = Path('/var/lib/finance-report-bridge/verification.sock')
CHALLENGES = Path('/var/lib/finance-reports/verification')
CODE_LIFETIME = 600
RESEND_DELAY = 60
SEND_WINDOW = 3600
MAX_SENDS = 5
MAX_ATTEMPTS = 5


def user_for(user_id):
    return next((user for user in report_candidates() if int(user['userId']) == user_id), None)


def state_file(user_id):
    return CHALLENGES / f'{user_id}.json'


def load_state(user_id):
    try:
        with state_file(user_id).open() as source:
            return json.load(source)
    except FileNotFoundError:
        return {}


def save_state(user_id, state):
    CHALLENGES.mkdir(parents=True, exist_ok=True, mode=0o700)
    fd, temporary = tempfile.mkstemp(prefix='.verification-', dir=CHALLENGES)
    try:
        with os.fdopen(fd, 'w') as target:
            json.dump(state, target)
        os.replace(temporary, state_file(user_id))
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)


def digest(salt, code):
    return hashlib.sha256((salt + ':' + code).encode('ascii')).hexdigest()


def status(user, state, now):
    if not user:
        return {'verified': False, 'pending': False, 'recipient': None, 'retryAfter': 0, 'error': 'notEnabled'}
    pair = authorization.identity(user)
    verified = authorization.eligible(user, authorization.load_approvals())
    challenge = state.get('challenge', {})
    history = [t for t in state.get('sent', []) if now - t < SEND_WINDOW]
    retry_after = max(0, int(max((history[-1] + RESEND_DELAY - now) if history else 0,
                                 (history[0] + SEND_WINDOW - now) if len(history) >= MAX_SENDS else 0) + 0.999))
    pending = (not verified and challenge.get('pair') == pair and challenge.get('expires', 0) > now
               and challenge.get('attempts', 0) < MAX_ATTEMPTS)
    return {'verified': verified, 'pending': pending, 'recipient': user['recipient'], 'retryAfter': retry_after}


def handle(action, user_id, code=None):
    if type(user_id) is not int or not 0 < user_id <= 2**53 - 1:
        raise ValueError('Invalid user ID')
    if action not in ('status', 'send', 'confirm'):
        raise ValueError('Invalid action')
    user = user_for(user_id)
    now = time.time()
    state = load_state(user_id)
    current = status(user, state, now)
    if action == 'status' or not user or current['verified']:
        return current
    pair = authorization.identity(user)
    if action == 'send':
        if current['retryAfter']:
            return {**current, 'error': 'rateLimited'}
        # Reserve the send budget before SMTP, including failures or ambiguous delivery.
        history = [t for t in state.get('sent', []) if now - t < SEND_WINDOW]
        state = {'sent': history + [now]}
        save_state(user_id, state)
        code = f'{secrets.randbelow(100000000):08d}'
        salt = secrets.token_hex(32)
        try:
            authorization.send_challenge(user, code)
        except Exception:
            return {**status(user, state, time.time()), 'error': 'sendFailed'}
        state['challenge'] = {'pair': pair, 'salt': salt, 'digest': digest(salt, code),
                              'expires': time.time() + CODE_LIFETIME, 'attempts': 0}
        save_state(user_id, state)
        return status(user, state, time.time())
    if not isinstance(code, str) or not re.fullmatch(r'[0-9]{8}', code):
        return {**current, 'error': 'invalidCode'}
    if not current['pending']:
        return {**current, 'error': 'expired'}
    challenge = state['challenge']
    challenge['attempts'] += 1
    save_state(user_id, state)
    if not hmac.compare_digest(challenge['digest'], digest(challenge['salt'], code)):
        result = status(user, state, time.time())
        return {**result, 'error': 'invalidCode' if result['pending'] else 'expired'}
    # Re-resolve the account and preference before committing approval.
    latest = user_for(user_id)
    if not latest or authorization.identity(latest) != pair:
        state.pop('challenge', None)
        save_state(user_id, state)
        return {**status(latest, state, time.time()), 'error': 'expired'}
    authorization.save_approval(latest)
    state.pop('challenge', None)
    save_state(user_id, state)
    return status(latest, state, time.time())


class Handler(socketserver.StreamRequestHandler):
    def handle(self):
        self.request.settimeout(3)
        try:
            line = self.rfile.readline(1025)
            if not line.endswith(b'\n') or len(line) > 1024:
                raise ValueError('Invalid request')
            request = json.loads(line)
            if not isinstance(request, dict) or set(request) - {'action', 'userId', 'code'}:
                raise ValueError('Invalid request fields')
            response = handle(request.get('action'), request.get('userId'), request.get('code'))
        except Exception:
            # Do not log secrets, codes, SMTP credentials, or raw requests.
            response = {'verified': False, 'pending': False, 'recipient': None,
                        'retryAfter': 0, 'error': 'unavailable'}
        try:
            self.wfile.write(json.dumps(response).encode('utf-8') + b'\n')
        except OSError:
            pass


def main():
    if os.geteuid() != 0:
        raise SystemExit('Run as the root-operated verification service')
    os.umask(0o077)
    directory = SOCKET.parent.lstat()
    if directory.st_uid != 0 or not stat.S_ISDIR(directory.st_mode) or stat.S_IMODE(directory.st_mode) != 0o750:
        raise SystemExit('Bridge directory must be root-owned and mode 0750')
    try:
        previous = SOCKET.lstat()
        if not stat.S_ISSOCK(previous.st_mode) or previous.st_uid != 0:
            raise SystemExit('Refusing to replace unexpected socket path')
        SOCKET.unlink()
    except FileNotFoundError:
        pass
    with socketserver.UnixStreamServer(str(SOCKET), Handler) as server:
        os.chown(SOCKET, 0, directory.st_gid)
        SOCKET.chmod(0o660)
        server.serve_forever()


if __name__ == '__main__':
    main()
