"""Root-operated approval of exact account/destination pairs for local reports."""
import email.message
import getpass
import hmac
import json
import os
from pathlib import Path
import secrets
import smtplib
import ssl
import stat
import tempfile

APPROVALS = Path('/etc/finance-operations/report-recipients.json')
SMTP_CONFIG = Path('/etc/finance-operations/email.json')


def identity(user):
    return {'userId': int(user['userId']), 'email': user['email'].casefold(),
            'recipient': user['recipient'].casefold()}


def load_approvals(path=None):
    path = APPROVALS if path is None else path
    try:
        with path.open() as source:
            info = os.fstat(source.fileno())
            if info.st_uid != 0 or stat.S_IMODE(info.st_mode) != 0o600:
                raise RuntimeError('Report approval file must be root-owned, mode 0600')
            entries = json.load(source)
    except FileNotFoundError:
        return []
    if not isinstance(entries, list):
        raise RuntimeError('Invalid report approval file')
    return entries


def eligible(user, approvals):
    pair = identity(user)
    # Native verification proves ownership only of the account address itself.
    return (user.get('emailVerified') is True and pair['email'] == pair['recipient']) or pair in approvals


def save_approval(user):
    # Serialize the CLI and web service so concurrent approvals cannot erase one another.
    import fcntl
    lock = APPROVALS.with_name('report-recipients.lock')
    fd = os.open(lock, os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW, 0o600)
    with os.fdopen(fd, 'r+') as lock_file:
        fcntl.flock(lock_file, fcntl.LOCK_EX)
        entries = [entry for entry in load_approvals() if entry['userId'] != int(user['userId'])]
        entries.append(identity(user))
        fd, temporary = tempfile.mkstemp(prefix='.report-recipients-', dir=APPROVALS.parent)
        try:
            with os.fdopen(fd, 'w') as target:
                json.dump(entries, target, indent=2)
            os.replace(temporary, APPROVALS)
        finally:
            if os.path.exists(temporary):
                os.unlink(temporary)


def send_challenge(user, code):
    config = json.loads(SMTP_CONFIG.read_text())
    message = email.message.EmailMessage()
    message['From'] = config['from']
    message['To'] = user['recipient']
    message['Subject'] = 'MoneyMatter report recipient verification'
    message.set_content('Your MoneyMatter report confirmation code is '+code+'.\n'
                        'Enter it in MoneyMatter Settings > Email reports, or provide it to your '
                        'administrator for a manual verification you requested. Do not share it '
                        'with anyone else. No financial data is included.')
    with smtplib.SMTP_SSL(config['host'], int(config.get('port', 465)),
                          context=ssl.create_default_context(), timeout=45) as server:
        server.login(config['username'], config['password'].replace(' ', ''))
        refused = server.send_message(message)
        if refused:
            raise RuntimeError('SMTP recipient refused')


def main():
    import argparse
    from scoped_api import report_candidates
    parser = argparse.ArgumentParser(description='Approve a report recipient without changing login verification')
    parser.add_argument('user_id', type=int)
    args = parser.parse_args()
    if os.geteuid() != 0:
        raise SystemExit('Run this administrative command with sudo')
    user = next((u for u in report_candidates() if int(u['userId']) == args.user_id), None)
    if not user:
        raise SystemExit('No opted-in account with that ID')
    print(f"Account {user['email']} -> report destination {user['recipient']}")
    if input('Confirm the account owner authorizes this destination (type YES): ') != 'YES':
        raise SystemExit('Not approved')
    code = f'{secrets.randbelow(100000000):08d}'
    send_challenge(user, code)
    print('SMTP accepted the confirmation message; check the intended inbox.')
    for _ in range(3):
        entered = getpass.getpass('Enter the eight-digit inbox code: ')
        if hmac.compare_digest(entered, code):
            current = next((u for u in report_candidates() if int(u['userId']) == args.user_id), None)
            if not current or identity(current) != identity(user):
                raise SystemExit('Account or destination changed; restart verification')
            save_approval(current)
            print('Report destination approved. Login verification is unchanged.')
            return
        print('Incorrect code')
    raise SystemExit('Verification failed; nothing approved')


if __name__ == '__main__':
    main()
