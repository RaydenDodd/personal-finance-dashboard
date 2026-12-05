"""Wait for Docker Compose's frontend bind address to exist before boot restore."""

import ipaddress
import json
import socket
import subprocess
import time


def main():
    config = subprocess.check_output(
        ['/usr/bin/docker', 'compose', '--env-file', '.env.pi.local',
         '-f', 'docker-compose.pi.yml', 'config', '--format', 'json'],
        text=True, timeout=15,
    )
    ports = json.loads(config)['services']['frontend'].get('ports', [])
    addresses = {ipaddress.ip_address(port['host_ip']) for port in ports if port.get('host_ip')}
    for address in sorted(addresses, key=str):
        if address.is_unspecified:
            continue
        family = socket.AF_INET6 if address.version == 6 else socket.AF_INET
        deadline = time.monotonic() + 90
        while True:
            with socket.socket(family, socket.SOCK_STREAM) as probe:
                try:
                    probe.bind((str(address), 0))
                    break
                except OSError as error:
                    if time.monotonic() >= deadline:
                        raise SystemExit(f'Finance bind address is unavailable: {address} ({error.strerror})')
            time.sleep(2)


if __name__ == '__main__':
    main()
