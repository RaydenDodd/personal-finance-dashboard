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
        with patch.object(scoped_api, 'sql', return_value=json.dumps([registered[0], registered[2]])):
            recipients = scoped_api.report_users()
        self.assertEqual(
            recipients,
            [registered[0], registered[2]],
        )


if __name__ == '__main__':
    unittest.main()
