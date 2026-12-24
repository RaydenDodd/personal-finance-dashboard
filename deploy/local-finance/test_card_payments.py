"""A transfer must not become a purchase while the credit card statement catches up."""
import datetime as dt
import os
import sys
import tempfile
import unittest
from unittest.mock import patch

from classifier import predicted_transfer, spend

with tempfile.TemporaryDirectory() as state, patch.dict(os.environ, {'FINANCE_REPORT_STATE': state}), patch.dict(sys.modules):
    import operations


def expense(key, note, pending=False):
    return {
        'id': key, 'note': note, 'isPending': pending, 'transactionType': 'expense',
        'transferNature': 'not_transfer', 'categoryId': 'misc', 'currencyCode': 'USD',
        'amount': 12, 'time': '2026-01-09T12:00:00Z',
    }


class CardPaymentTests(unittest.TestCase):
    def test_unpaired_card_payments_are_not_purchase_or_training_rows(self):
        for note in ('Transfer To Credit Card -1234', 'Transfer to Credit Card TRF TO SHARES', 'Transfer to Credit Card'):
            with self.subTest(note=note):
                for pending in (False, True):
                    row = expense('transfer', note, pending)
                    self.assertTrue(predicted_transfer(row))
                    self.assertFalse(spend(row))

    def test_reports_exclude_only_the_payment_even_before_the_card_side_arrives(self):
        rows = [
            expense('payment', 'Transfer To Credit Card -1234'),
            expense('pending-payment', 'TRANSFER TO CREDIT CARD -4321', pending=True),
            expense('bill', 'Payment to Internet Company'),
            expense('shop', 'Transfer To Credit Card Shop'),
        ]
        for start in (dt.date(2026, 1, 5), dt.date(2026, 1, 9)):
            with self.subTest(start=start):
                summary = operations.summarize(rows, start, dt.date(2026, 1, 12), {'misc': 'Other'})
                self.assertEqual([row['id'] for row in summary['review']], ['bill', 'shop'])
                self.assertEqual(summary['categoriesCents'], {'Other': 2400})
                self.assertEqual(summary['pendingCount'], 0)
                self.assertEqual(summary['grossCents'], 2400)

    def test_reinvested_distributions_are_not_household_purchases(self):
        accounts = [{'id': 'retirement', 'accountCategory': 'investment'}, {'id': 'card', 'accountCategory': 'credit-card'}]
        rows = [dict(expense(account['id'], 'Fund'), accountId=account['id']) for account in accounts]
        api = operations.Api()
        with patch.object(api, 'request', side_effect=[accounts, rows]):
            loaded = api.transactions()
        self.assertEqual([row['id'] for row in loaded if spend(row)], ['card'])
