#!/usr/bin/env python3
"""Isolated Caddy rehearsal. All three listeners are loopback fixtures, no live cookies or users."""
import http.client
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import socket
import subprocess
import tempfile
import threading
import time
import unittest

HOST = 'moneymatter.raydendodd.com'
AUTH = '/api/authz/forward-auth'
BASE = Path(__file__).parent


class Fixture(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def do_GET(self):
        self.server.requests.append((self.path, self.headers))
        if self.server.auth and self.path == AUTH:
            if self.headers.get('Cookie') == '__Secure-my_finances_gateway=test; app=test':
                self.send_response(200)
            elif self.headers.get('Cookie') == 'offline=1':
                self.send_response(503)
            else:
                self.send_response(302)
                self.send_header('Location', 'https://' + HOST + '/authelia/')
        else:
            self.send_response(200 if self.server.auth else 201)
        self.end_headers()

    do_POST = do_GET


class Tunnel(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        fixtures = []
        for auth in (True, False):
            server = ThreadingHTTPServer(('127.0.0.1', 0), Fixture)
            server.auth, server.requests = auth, []
            threading.Thread(target=server.serve_forever, daemon=True).start()
            cls.addClassCleanup(server.server_close)
            cls.addClassCleanup(server.shutdown)
            fixtures.append(server)
        cls.auth, cls.app = fixtures
        with socket.socket() as sock:
            sock.bind(('127.0.0.1', 0))
            cls.port = sock.getsockname()[1]
        tmp = tempfile.TemporaryDirectory()
        cls.addClassCleanup(tmp.cleanup)
        path = Path(tmp.name) / 'Caddyfile'
        site = (BASE / 'finance-tunnel.caddy').read_text()
        site = site.replace(':9080 {', f':{cls.port} {{').replace('127.0.0.1:9091', f'127.0.0.1:{cls.auth.server_port}')
        site = site.replace('192.168.0.32:8095', f'127.0.0.1:{cls.app.server_port}')
        path.write_text('{\n admin off\n persist_config off\n auto_https off\n}\n' + site)
        proc = subprocess.Popen(['caddy', 'run', '--config', str(path)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        cls.addClassCleanup(proc.wait, 5)
        cls.addClassCleanup(proc.terminate)
        for _ in range(100):
            if proc.poll() is not None:
                raise RuntimeError('Isolated Caddy could not start')
            try:
                socket.create_connection(('127.0.0.1', cls.port), 0.2).close()
                return
            except OSError:
                time.sleep(0.05)
        raise RuntimeError('Isolated Caddy did not start in time')

    def request(self, path, status, cookie='app=untrusted', host=HOST, method='GET'):
        self.auth.requests.clear()
        self.app.requests.clear()
        conn = http.client.HTTPConnection('127.0.0.1', self.port, timeout=4)
        self.addCleanup(conn.close)
        conn.request(method, path, headers={'Host': host, 'Cookie': cookie, 'Remote-User': 'forged',
            'X-Forwarded-Host': 'bad.invalid', 'X-Forwarded-Proto': 'http', 'X-Bt-Auth-Origin': 'forged',
            'X-Finance-Gateway-Authorized': 'true', 'Authorization': 'Bearer fixture'})
        response = conn.getresponse()
        response.read()
        self.assertEqual(response.status, status, path)
        if status != 201:
            self.assertEqual(self.app.requests, [], path)
        if host == HOST:
            self.assertIn('no-store', response.getheader('Cache-Control', ''), path)
        for _, headers in self.app.requests + self.auth.requests:
            self.assertEqual(headers.get('Host'), HOST)
            self.assertEqual(headers.get('X-Forwarded-Proto'), 'https')
            self.assertEqual(headers.get('X-Forwarded-Host'), HOST)
            self.assertEqual(headers.get('X-Forwarded-Port'), '443')
            for key in ('Remote-User', 'X-Bt-Auth-Origin', 'X-Finance-Gateway-Authorized'):
                self.assertNotIn(key, headers)
        for _, headers in self.auth.requests:
            self.assertNotIn('Authorization', headers)
        return response

    def test_mfa_and_consent(self):
        for url in ('/personal-finance?x=1', '/authorize?client_id=test', '/api/v1/auth/oauth2/authorize',
                    '/api/v1/auth/oauth2/consent', '/oauth/authorize', '/auth/callback', '/sign-in'):
            with self.subTest(url=url):
                response = self.request(url, 302)
                self.assertEqual(response.getheader('Location'), 'https://' + HOST + '/authelia/')
                self.assertEqual(self.auth.requests[0][0], AUTH)
                self.assertEqual(self.auth.requests[0][1].get('X-Forwarded-Uri'), url)
        response = self.request('/api/v1/accounts?max=1', 401, method='POST')
        self.assertEqual(response.getheader('X-Finance-Authentication'), 'required')
        self.assertEqual(self.auth.requests[0][1].get('X-Forwarded-Method'), 'POST')
        for url in ('/api/v1/accounts', '/personal-finance'):
            self.request(url, 503, 'offline=1')
            self.request(url, 201, '__Secure-my_finances_gateway=test; app=test')
            self.assertEqual(self.app.requests[0][1].get('Cookie'), 'app=test')

    def test_exact_machine_paths(self):
        for url in ('/mcp', '/mcp/', '/mcp?key=1', '/token', '/register', '/.well-known/oauth-protected-resource',
                    '/.well-known/oauth-protected-resource/mcp', '/.well-known/oauth-authorization-server',
                    '/.well-known/oauth-authorization-server/api/v1/auth', '/api/v1/auth/oauth2/token',
                    '/api/v1/auth/oauth2/register', '/api/v1/auth/oauth2/revoke', '/api/v1/auth/oauth2/introspect',
                    '/.well-known/oauth-authorization-server/mcp', '/api/v1/auth/.well-known/jwks.json'):
            with self.subTest(url=url):
                self.request(url, 201)
                self.assertEqual(self.auth.requests, [])
                path, headers = self.app.requests[0]
                self.assertEqual(path, url)
                self.assertNotIn('Cookie', headers)
                self.assertEqual(headers.get('Authorization'), 'Bearer fixture')

    def test_private_routes(self):
        for path in ('/mcp/foo', '/%6dcp', '/MCP', '/api/v1/auth/oauth2/other', '/.well-known/private',
                     '/authelia/api/authz/forward-auth', '/authelia/api/health', '/.env', '/private/dump.sql'):
            with self.subTest(path=path):
                self.request(path, 404)
                self.assertEqual(self.auth.requests, [])
        self.request('/mcp', 421, host=HOST + ':9080')
        self.request('/mcp', 200, host='bad.invalid')
        self.assertEqual(self.auth.requests, [])

    def test_portal_and_logout(self):
        response = self.request('/authelia', 308)
        self.assertEqual(response.getheader('Location'), 'https://' + HOST + '/authelia/')
        self.request('/authelia/', 200)
        self.assertEqual(self.auth.requests[0][0], '/authelia/')
        response = self.request('/authelia/api/logout', 200, method='POST')
        cookies = response.headers.get_all('Set-Cookie', [])
        self.assertEqual(len(cookies), 21)
        self.assertTrue(all('Max-Age=0' in c and 'Domain=' not in c for c in cookies))


if __name__ == '__main__':
    unittest.main()
