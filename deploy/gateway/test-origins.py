"""Nonsecret fixtures for domain staging. Does not require Docker."""
from pathlib import Path
import runpy
import unittest

HERE = Path(__file__).parent
profile = runpy.run_path(str(HERE / 'stage-origins.py'))
old, new = profile['OLD'], profile['NEW']
private = 'http://localhost:8095'
baseline = (f'BETTER_AUTH_URL={private}\nFINANCE_PUBLIC_ORIGIN={old}\nMCP_BASE_URL={old}\n'
            f'ALLOWED_ORIGINS={private},{old},http://localhost:8110\nMCP_READ_ONLY=false\n')


class Origins(unittest.TestCase):
    def test_only_public_hosts_change(self):
        self.assertEqual(profile['public_profile'](baseline), baseline.replace(old, new))

    def test_profile_drift_rejected(self):
        for text in (baseline * 2, baseline.replace(old, new, 1), baseline.replace('MCP_BASE_URL=', 'UNRELATED='),
                     baseline.replace(old, old + '.invalid'), baseline + 'EXTRA=' + old):
            with self.assertRaises(ValueError):
                profile['public_profile'](text)

    def test_preserves_private_yaml_and_separate_policies(self):
        template = (HERE / 'configuration.yml').read_text()
        before, _, section, after = template.split('    - domain: moneymatter.raydendodd.com')
        legacy = before + 'session:\n' + section.split('session:\n', 1)[1] + 'regulation:\n' + after.split('regulation:\n', 1)[1]
        source = legacy.replace('level: warn', 'level: info').replace('/state/notifications.txt', '/state/custom.txt')
        result = profile['gateway'](source, template)
        self.assertEqual(result, template.replace('level: warn', 'level: info').replace('/state/notifications.txt', '/state/custom.txt'))
        self.assertIn('default_policy: deny', result)
        self.assertEqual(result.count('policy: two_factor'), 5)
        self.assertNotIn('domain: raydendodd.com', result)
        self.assertIn('domain: travel.raydendodd.com\n      subject: user:rayden\n      policy: two_factor\nsession:', result)
        for changed in (source.replace('user:makaela', 'user:another'), source.replace('deny', 'bypass'), result):
            with self.assertRaises(ValueError):
                profile['gateway'](changed, template)


if __name__ == '__main__':
    unittest.main()
