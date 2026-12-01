import pathlib
import unittest


DEPLOY = pathlib.Path(__file__).resolve().parents[2] / 'deploy'


class FinanceJobUnitTests(unittest.TestCase):
    def test_report_preparation_waits_a_bounded_time_for_the_shared_lock(self):
        service = (DEPLOY / 'finance-report-prepare.service').read_text()
        start = next(line for line in service.splitlines() if line.startswith('ExecStart='))

        self.assertIn('/usr/bin/flock -w 900 ', start)
        self.assertIn('/var/lib/finance-reports/pipeline.lock', start)
        self.assertNotIn('/usr/bin/flock -n ', start)
        self.assertIn('TimeoutStartSec=1800', service)


if __name__ == '__main__':
    unittest.main()
