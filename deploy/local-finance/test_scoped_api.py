import json
import unittest
from unittest.mock import patch

import scoped_api


class ReportRecipientTests(unittest.TestCase):
    def test_report_recipients_are_discovered_from_verified_users_and_preferences(self):
        registered = [
            {'userId': 11, 'email': 'first@example.test'},
            {'userId': 22, 'email': 'second@example.test'},
            {'userId': 33, 'email': 'third@example.test'},
        ]
        for user in registered:
            user.update(recipient=user['email'], emailVerified=True)
        with patch.object(scoped_api, 'load_approvals', return_value=[]), patch.object(scoped_api, 'sql', return_value=json.dumps([registered[0], registered[2]])) as query:
            recipients = scoped_api.report_users()
        self.assertEqual(
            recipients,
            [registered[0], registered[2]],
        )
        query.assert_called_once()
        self.assertIn("weeklyTransactionEmailRecipient", query.call_args.args[0])
        self.assertIn("COALESCE(NULLIF", query.call_args.args[0])

    def test_unverified_account_or_changed_custom_destination_is_not_eligible(self):
        from report_authorization import identity
        first = {'userId': 1, 'email': 'one@example.test', 'recipient': 'custom@example.test', 'emailVerified': False}
        second = {'userId': 2, 'email': 'two@example.test', 'recipient': 'two@example.test', 'emailVerified': True}
        changed = dict(first, recipient='other@example.test')
        with patch.object(scoped_api, 'report_candidates', return_value=[first, second]), patch.object(scoped_api, 'load_approvals', return_value=[identity(first)]):
            self.assertEqual(scoped_api.report_users(), [first, second])
        with patch.object(scoped_api, 'report_candidates', return_value=[changed, second]), patch.object(scoped_api, 'load_approvals', return_value=[identity(first)]):
            self.assertEqual(scoped_api.report_users(), [second])
        with patch.object(scoped_api, 'report_candidates', return_value=[dict(first, emailVerified=True)]), patch.object(scoped_api, 'load_approvals', return_value=[]):
            self.assertEqual(scoped_api.report_users(), [])

    def test_unapproved_report_session_is_denied_before_sql(self):
        with patch.object(scoped_api, 'report_users', return_value=[]), patch.object(scoped_api, 'sql') as query:
            with self.assertRaises(ValueError):
                scoped_api.create_session('one@example.test', report_user_id=1)
            query.assert_not_called()


if __name__ == '__main__':
    unittest.main()
