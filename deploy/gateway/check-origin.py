#!/usr/bin/env python3
"""Anonymous ingress probes. No login, session credentials, tokens or redirect following."""
import argparse
import http.client
from http.cookies import SimpleCookie
import json
import socket
import ssl
from urllib.parse import urlsplit


def require(condition, message):
    if not condition:
        raise SystemExit(message)


def check(legacy=False, gateway_only=False, public=False):
    host = 'raydenfinance.duckdns.org' if legacy else 'moneymatter.raydendodd.com'
    origin = 'https://' + host
    issuer = origin + '/api/v1/auth'

    def probe(path, expected, method='GET'):
        conn = http.client.HTTPConnection('127.0.0.1', 9080, timeout=8)
        if public:
            conn = http.client.HTTPSConnection(host, timeout=12)
        elif legacy:
            raw = socket.create_connection(('127.0.0.1', 443), timeout=8)
            conn.sock = ssl.create_default_context().wrap_socket(raw, server_hostname=host)
        try:
            conn.request(method, path, headers={'Host': host, 'Remote-User': 'forged',
                'X-Bt-Auth-Origin': 'https://bad.invalid', 'X-Forwarded-Host': 'bad.invalid',
                'X-Finance-Gateway-Authorized': 'true', 'Accept': 'text/html, application/json'})
            response = conn.getresponse()
            require(response.status in expected, f'{path} returned unexpected HTTP {response.status}')
            return response.headers, response.read(65536)
        finally:
            conn.close()

    headers, portal = probe('/authelia/', [200])
    require(portal and 'text/html' in headers.get('Content-Type', ''), 'Missing portal')
    if not legacy:
        headers, _ = probe('/authelia', [308])
        require(headers.get('Location') == origin + '/authelia/', 'Incorrect portal redirect')
    for path in ('/personal-finance', '/auth/callback', '/oauth/authorize', '/authorize',
                 '/api/v1/auth/oauth2/authorize', '/api/v1/auth/oauth2/consent'):
        headers, _ = probe(path, [302, 303])
        dest = urlsplit(headers.get('Location', ''))
        require(dest.scheme == 'https' and dest.netloc == host and dest.path.rstrip('/') == '/authelia',
                'Wrong gateway redirect for ' + path)
        if path == '/personal-finance':
            cookies = SimpleCookie()
            for value in headers.get_all('Set-Cookie', []):
                cookies.load(value)
            cookie = cookies.get('__Secure-my_finances_gateway')
            require(cookie and cookie['domain'].lstrip('.') == host and cookie['secure'] and cookie['httponly'],
                    'Gateway cookie checks failed')
    headers, _ = probe('/api/v1/accounts', [401])
    require(headers.get('X-Finance-Authentication') == 'required', 'API MFA marker missing')
    for path in ('/.env', '/private/dump.sql', '/authelia/api/authz/forward-auth', '/mcp/admin'):
        probe(path, [404])
    print(host, 'portal, cookie scope, consent, API and private routes passed')
    for path in ('/mcp', '/mcp/'):
        headers, _ = probe(path, [401], 'POST')
        challenge = headers.get('WWW-Authenticate', '')
        require(challenge.startswith('Bearer '), 'Missing MCP bearer challenge')
        if not gateway_only:
            require(origin + '/.well-known/oauth-protected-resource' in challenge, 'Wrong MCP resource metadata')
    if gateway_only:
        print('Anonymous MCP denied. Issuer validation deliberately deferred until public profile switch.')
        return
    for suffix in ('', '/mcp'):
        _, data = probe('/.well-known/oauth-protected-resource' + suffix, [200])
        doc = json.loads(data)
        require(doc['resource'] == origin + '/mcp' and doc['authorization_servers'] == [issuer], 'Wrong resource')
    for suffix in ('', '/mcp', '/api/v1/auth'):
        _, data = probe('/.well-known/oauth-authorization-server' + suffix, [200])
        doc = json.loads(data)
        require(doc['issuer'] == issuer and 'S256' in doc['code_challenge_methods_supported'], 'Incorrect issuer or PKCE')
        for field, route in [('authorization', 'authorize'), ('token', 'token'), ('registration', 'register'),
                             ('revocation', 'revoke'), ('introspection', 'introspect')]:
            require(doc[field + '_endpoint'] == issuer + '/oauth2/' + route, 'Wrong endpoint for ' + field)
    print('Bearer challenges, resource, issuer, PKCE and OAuth endpoints passed')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--public', action='store_true')
    parser.add_argument('--legacy', action='store_true')
    parser.add_argument('--gateway-only', action='store_true')
    check(**vars(parser.parse_args()))
