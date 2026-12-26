#!/usr/bin/env python3
"""Prepare private candidates from rollback copies. Never overwrite or print live settings."""
import os
from pathlib import Path
import re
import sys

OLD = 'https://raydenfinance.duckdns.org'
NEW = 'https://moneymatter.raydendodd.com'
RETIRED = OLD.removeprefix('https://')
OLD_RULES = ''.join(f'    - domain: {RETIRED}\n      subject: user:{user}\n      policy: two_factor\n'
                    for user in ('rayden', 'makaela'))
OLD_COOKIE = (f'    - domain: {RETIRED}\n      authelia_url: {OLD}/authelia\n'
              f'      default_redirection_url: {OLD}/dashboard\n')


def public_profile(source):
    result = source
    for key in ('FINANCE_PUBLIC_ORIGIN', 'MCP_BASE_URL', 'ALLOWED_ORIGINS'):
        entries = re.findall(rf'^{key}=(.*)$', result, re.M)
        if len(entries) != 1:
            raise ValueError(f'Expected one {key} setting')
        values = entries[0].split(',')
        if values.count(OLD) != 1 or NEW in values or (key != 'ALLOWED_ORIGINS' and len(values) != 1):
            raise ValueError(f'Unexpected {key} baseline')
        values[values.index(OLD)] = NEW
        result = re.sub(rf'^{key}=.*$', lambda _: key + '=' + ','.join(values), result, flags=re.M)
    if OLD in result:
        raise ValueError('Review an additional reference to the old origin before cutover')
    return result


def gateway(source, template):
    # Keep the private notifier, buffers, bind address, factor storage and session settings.
    # Never parse or serialize the rest of the private YAML.
    if RETIRED in template or source.count('\naccess_control:\n  default_policy: deny\n  rules:\n') != 1:
        raise ValueError('Unexpected Authelia policy')
    states = set()
    for begin, end, legacy in [('  rules:\n', 'session:\n', OLD_RULES),
                               ('  cookies:\n', 'regulation:\n', OLD_COOKIE)]:
        def section(text):
            if text.count('\n' + begin) != 1 or text.count('\n' + end) != 1:
                raise ValueError('Unexpected Authelia structure')
            block, marker, _ = text.split('\n' + begin)[1].partition('\n' + end)
            if not marker or not block:
                raise ValueError('Unexpected Authelia section')
            return block + '\n'

        current, target = section(source), section(template)
        if current not in (legacy, legacy + target):
            raise ValueError('Unrecognized gateway baseline')
        states.add(current == legacy)
        source = source.replace('\n' + begin + current + end, '\n' + begin + target + end, 1)
    if len(states) != 1 or RETIRED in source:
        raise ValueError('Unexpected remaining or mixed gateway settings')
    return source


def main(stage):
    os.umask(0o077)
    rollback = stage / 'rollback'
    env = public_profile((rollback / 'env.pi.local').read_text())
    config = gateway((rollback / 'configuration.yml').read_bytes().decode(),
                     Path(__file__).with_name('configuration.yml').read_text())
    candidate = stage / 'candidate'
    candidate.mkdir(mode=0o700)
    for name, value in [('env.pi.local', env), ('configuration.yml', config)]:
        with (candidate / name).open('xb') as out:
            out.write(value.encode())
    print('Prepared private candidates. No active settings changed.')


if __name__ == '__main__':
    main(Path(sys.argv[1]).resolve(strict=True))
