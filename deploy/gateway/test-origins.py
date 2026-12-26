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
        expected = template.split('notifier:')[0].replace('level: warn', 'level: info') + (
            "notifier:\n  smtp:\n    password: 'dummy # data !'  # keep exactly\r\n")
        before, _, section, after = expected.split('    - domain: moneymatter.raydendodd.com')
        legacy = (before + profile['OLD_RULES'] + 'session:\n' + section.split('session:\n')[1]
                  + profile['OLD_COOKIE'] + 'regulation:\n' + after.split('regulation:\n')[1])
        source = expected.replace('  rules:\n', '  rules:\n' + profile['OLD_RULES']).replace(
            '  cookies:\n', '  cookies:\n' + profile['OLD_COOKIE'])
        self.assertEqual(profile['gateway'](legacy, template), expected)
        result = profile['gateway'](source, template)
        self.assertEqual(result, expected)
        self.assertNotIn('duckdns', result)
        self.assertIn('default_policy: deny', result)
        self.assertEqual(result.count('policy: two_factor'), 3)
        self.assertNotIn('domain: raydendodd.com', result)
        self.assertIn('domain: travel.raydendodd.com\n      subject: user:rayden\n      policy: two_factor\nsession:', result)
        for changed in (source.replace('user:makaela', 'user:another'), source.replace('deny', 'bypass'), result,
                        source.replace('policy: two_factor', 'policy: one_factor'),
                        source.replace('/dashboard', '/changed'), source + '\n  rules:\n',
                        source + old, source.replace('  cookies:', '  invalid:')):
            with self.assertRaises(ValueError):
                profile['gateway'](changed, template)


if __name__ == '__main__':
    unittest.main()
