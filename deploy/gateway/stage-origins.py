#!/usr/bin/env python3
"""Prepare private candidates from rollback copies. Never overwrite or print live settings."""
import os
from pathlib import Path
import re
import sys

OLD = 'https://raydenfinance.duckdns.org'
NEW = 'https://moneymatter.raydendodd.com'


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
    if source.count('  default_policy: deny\n') != 1:
        raise ValueError('Expected a default-deny Authelia policy')
    for begin, end in [('  rules:\n', 'session:\n'), ('  cookies:\n', 'regulation:\n')]:
        if source.count(begin) != 1 or source.count('\n' + end) != 1:
            raise ValueError('Unexpected Authelia structure')
        current = source.split(begin, 1)[1].split(end, 1)[0]
        updated = template.split(begin, 1)[1].split(end, 1)[0]
        if not current.strip() or current.strip() != updated.split('    - domain: moneymatter.', 1)[0].strip():
            raise ValueError('Live finance rules or cookie settings differ from expected baseline')
        source = source.replace(begin + current + end, begin + updated + end, 1)
    return source


def main(stage):
    os.umask(0o077)
    rollback = stage / 'rollback'
    env = public_profile((rollback / 'env.pi.local').read_text())
    config = gateway((rollback / 'configuration.yml').read_text(), Path(__file__).with_name('configuration.yml').read_text())
    candidate = stage / 'candidate'
    candidate.mkdir(mode=0o700)
    for name, value in [('env.pi.local', env), ('configuration.yml', config)]:
        with (candidate / name).open('x') as out:
            out.write(value)
    print('Prepared private candidates. No active settings changed.')


if __name__ == '__main__':
    main(Path(sys.argv[1]).resolve(strict=True))
