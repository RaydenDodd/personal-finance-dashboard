import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import report_verification_bridge as bridge


class VerificationBridgeTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.first = {'userId': 1, 'email': 'first@example.test', 'recipient': 'custom@example.test', 'emailVerified': False}
        self.second = {'userId': 2, 'email': 'second@example.test', 'recipient': 'second@example.test', 'emailVerified': False}
        self.users = [self.first, self.second]
        self.approvals = []
        self.now = 10000
        for context in [
            patch.object(bridge, 'CHALLENGES', Path(self.temp.name)),
            patch.object(bridge, 'report_candidates', side_effect=lambda: self.users),
            patch.object(bridge.time, 'time', side_effect=lambda: self.now),
            patch.object(bridge.secrets, 'randbelow', return_value=12345678),
            patch.object(bridge.authorization, 'load_approvals', side_effect=lambda: self.approvals),
            patch.object(bridge.authorization, 'save_approval', side_effect=lambda u: self.approvals.append(bridge.authorization.identity(u))),
        ]:
            context.start()
            self.addCleanup(context.stop)
        self.smtp = patch.object(bridge.authorization, 'send_challenge').start()
        self.addCleanup(patch.stopall)

    @unittest.skipUnless(os.name == "posix", "Unix socket requires Linux/macOS")
    def test_private_socket_protocol(self):
        import json
        import socket
        import socketserver
        import threading
        path = str(Path(self.temp.name) / 'test.sock')
        with socketserver.UnixStreamServer(path, bridge.Handler) as server:
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            try:
                with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as client:
                    client.settimeout(2)
                    client.connect(path)
                    client.sendall(b'{"action":"status","userId":1}\n')
                    with client.makefile('rb') as reply:
                        status = json.loads(reply.readline())
                    self.assertEqual(status['recipient'], self.first['recipient'])
                    self.assertFalse(status['verified'])
                with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as client:
                    client.settimeout(2)
                    client.connect(path)
                    client.sendall(b'{"action":"send","userId":1,"recipient":"evil@example.test"}\n')
                    with client.makefile('rb') as reply:
                        self.assertEqual(json.loads(reply.readline())['error'], 'unavailable')
                self.smtp.assert_not_called()
            finally:
                server.shutdown()
                thread.join(timeout=2)

    def test_send_confirm_and_persistence(self):
        self.assertFalse(bridge.handle('status', 1)['verified'])
        self.assertTrue(bridge.handle('send', 1)['pending'])
        self.smtp.assert_called_once_with(self.first, '12345678')
        self.assertNotIn('12345678', bridge.state_file(1).read_text())
        self.assertTrue(bridge.handle('confirm', 1, '12345678')['verified'])
        self.assertTrue(bridge.handle('status', 1)['verified'])
        self.assertFalse(bridge.handle('status', 2)['verified'])

    def test_code_cannot_verify_another_user(self):
        bridge.handle('send', 1)
        self.assertEqual(bridge.handle('confirm', 2, '12345678')['error'], 'expired')
        self.assertFalse(self.approvals)

    def test_destination_change_invalidates_challenge_and_approval(self):
        bridge.handle('send', 1)
        self.first['recipient'] = 'different@example.test'
        self.assertEqual(bridge.handle('confirm', 1, '12345678')['error'], 'expired')
        self.now += 61
        bridge.handle('send', 1)
        self.assertTrue(bridge.handle('confirm', 1, '12345678')['verified'])
        self.first['recipient'] = 'third@example.test'
        self.assertFalse(bridge.handle('status', 1)['verified'])

    def test_expiry_and_attempt_limit(self):
        bridge.handle('send', 1)
        for _ in range(5):
            bridge.handle('confirm', 1, '00000000')
        self.assertFalse(bridge.handle('confirm', 1, '12345678')['verified'])
        self.now += 61
        bridge.handle('send', 1)
        self.now += 601
        self.assertEqual(bridge.handle('confirm', 1, '12345678')['error'], 'expired')

    def test_resend_budget_survives_destination_changes(self):
        bridge.handle('send', 1)
        self.assertEqual(bridge.handle('send', 1)['error'], 'rateLimited')
        for i in range(4):
            self.now += 61
            self.first['recipient'] = f'destination{i}@example.test'
            self.assertTrue(bridge.handle('send', 1)['pending'])
        self.now += 61
        self.assertEqual(bridge.handle('send', 1)['error'], 'rateLimited')
        self.assertEqual(self.smtp.call_count, 5)

    def test_opt_out_and_failed_smtp(self):
        self.users.remove(self.first)
        self.assertEqual(bridge.handle('send', 1)['error'], 'notEnabled')
        self.smtp.assert_not_called()
        self.users.append(self.first)
        self.smtp.side_effect = RuntimeError('SMTP failure')
        self.assertEqual(bridge.handle('send', 1)['error'], 'sendFailed')
        self.assertFalse(bridge.handle('status', 1)['pending'])
        self.assertEqual(bridge.handle('send', 1)['error'], 'rateLimited')

    def test_existing_root_approval_and_native_same_address(self):
        self.approvals.append(bridge.authorization.identity(self.first))
        self.assertTrue(bridge.handle('status', 1)['verified'])
        self.second['emailVerified'] = True
        self.assertTrue(bridge.handle('status', 2)['verified'])
        self.second['recipient'] = 'custom@example.test'
        self.assertFalse(bridge.handle('status', 2)['verified'])


if __name__ == '__main__':
    unittest.main()
