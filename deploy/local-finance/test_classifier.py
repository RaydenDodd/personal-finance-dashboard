import datetime as dt
import json
import os
import pathlib
import tempfile
import unittest
from unittest.mock import Mock, patch
from classifier import Classifier, bar_name_matches, merchant, predicted_transfer, spend

temp=tempfile.TemporaryDirectory()
os.environ['FINANCE_REPORT_STATE']=temp.name
import operations

CATEGORIES=[{'id':name,'name':name} for name in ['Other','Fuel','Restaurant, fast-food','Bars, alcohol','Bar, cafe','Groceries']]
CATALOG=json.loads((pathlib.Path(__file__).parent/'merchant-catalog.json').read_text())
def row(id='1',note='Chipotle',category='Restaurant, fast-food',date='2026-10-01T12:00:00Z',**extra):
    return {'id':id,'note':note,'categoryId':category,'time':date,'transactionType':'expense','transferNature':'not_transfer',
            'currencyCode':'USD','refCurrencyCode':'USD','amount':10,'refAmount':10,**extra}

class LocalClassifierTests(unittest.TestCase):
    def test_classifier_allows_native_owner_login_without_broadening_scope(self):
        with tempfile.TemporaryDirectory() as directory:
            config = pathlib.Path(directory) / 'owner.json'
            config.write_text(json.dumps({'email': 'rayden@vt.edu'}))
            with patch.dict(os.environ, {'FINANCE_OWNER_CONFIG': str(config)}), \
                 patch.object(operations, 'registered_users', return_value=[
                     {'userId': 3, 'email': 'outside@example.com'},
                 ]), patch.object(operations, 'find_classifier_user', return_value=1):
                accounts = list(operations.classifier_accounts())
        self.assertEqual([(user_id, email) for user_id, email, _ in accounts], [(1, 'rayden@vt.edu')])
        self.assertIs(type(accounts[0][2]), operations.Api)

    def test_prediction_ignores_target_label_and_payee(self):
        model=Classifier([],CATEGORIES,CATALOG)
        a=model.predict({'note':'Chipotle','categoryId':'Fuel','payeeId':'x'})
        b=model.predict({'note':'Chipotle','categoryId':'Groceries','payeeId':'y'})
        self.assertEqual(a,b)
        self.assertEqual(a['label'],'Restaurant, fast-food')
    def test_bank_mcc_and_missing_code(self):
        model=Classifier([],CATEGORIES,CATALOG)
        self.assertEqual(model.predict({'note':'New business','mcc':'5542'})['label'],'Fuel')
        self.assertFalse(model.predict({'note':'New business','mcc':'0012'})['automatic'])
    def test_barber_is_not_a_bar_hint(self):
        model=Classifier([],CATEGORIES,CATALOG)
        self.assertEqual(model.predict({'note':'A barber shop'})['method'],'abstain')
        self.assertFalse(model.predict({'note':'New tavern'})['automatic'])
    def test_flat_bar_names_preserve_digits_and_existing_review_policy(self):
        self.assertTrue(bar_name_matches('TST* 622 NORTH BLACKSBURG','622 North'))
        self.assertFalse(bar_name_matches('NORTH FACE STORE','622 North'))
        model=Classifier([],CATEGORIES,{**CATALOG,'barNames':["Sharkey's Wing & Rib Joint"]})
        result=model.predict({'note':'SHARKEYS WING AND RIB JOINT'})
        self.assertEqual(result['label'],'Bars, alcohol')
        self.assertFalse(result['automatic'])
    def test_mixed_purpose_merchants_require_review(self):
        model=Classifier([row('1','Sheetz','Fuel'),row('2','Sheetz','Fuel')],CATEGORIES,CATALOG)
        self.assertFalse(model.predict({'note':'Sheetz'})['automatic'])
    def test_confirmed_override_precedes_merchant_history_and_mcc(self):
        model=Classifier([row(note='New tavern',category='Bars, alcohol')],CATEGORIES,CATALOG,
                         [{'merchant':'New tavern','category':'Restaurant, fast-food'}])
        self.assertEqual(model.predict({'note':'New tavern','mcc':'5813'})['label'],'Restaurant, fast-food')
    def test_no_learning_from_cloud_ai(self):
        model=Classifier([row(categorizationMeta={'source':'ai'})],CATEGORIES,CATALOG)
        self.assertEqual(model.training_ids,[])
    def test_cutoff_excludes_later_labels_and_whole_holdout(self):
        rows=[row('old'),row('test',date='2026-11-10T12:00:00Z'),row('revised',categorizationMeta={'source':'manual','categorizedAt':'2026-11-18T12:00:00Z'})]
        model=operations.model(rows,CATEGORIES,dt.date(2026,11,9),False)
        self.assertEqual(model.training_ids,['old'])
    def test_feature_allowlist(self):
        self.assertNotIn('categoryId',operations.feature(row()))
        self.assertNotIn('categorizationMeta',operations.feature(row()))
    def test_pending_write_is_not_relearned_after_interruption(self):
        operations.save('applied.json',{'1':{'afterCategory':'Restaurant, fast-food','pending':True,'afterMeta':None}})
        self.assertEqual(operations.model([row()],CATEGORIES).training_ids,[])
        operations.save('applied.json',{})
    def test_pending_purchases_use_the_same_spending_filters_and_totals(self):
        rows = [
            row('posted'),
            row('transfer', isPending=True, transferNature='transfer_out_wallet'),
            row('pending', isPending=True, category='Other'),
            row('brokerage', isPending=True, note='buy 3.0 shares of TEST for $2 each'),
            row('opted-out', isPending=True, excludeFromStats=True),
            row('planned', isPending=True, isPlanned=True),
            row('out-of-range', date='2026-10-02T12:00:00Z', isPending=True),
            row('refund', transactionType='income', refundLinked=True),
            row('pending-refund', transactionType='income', refundLinked=True, isPending=True),
        ]
        summary = operations.summarize(
            rows, dt.date(2026, 10, 1), dt.date(2026, 10, 2),
            {'Restaurant, fast-food': 'Restaurant, fast-food'},
        )
        self.assertEqual(summary['grossCents'], 2000)
        self.assertEqual(summary['refundCents'], 1000)
        self.assertEqual(summary['netCents'], 1000)
        self.assertEqual(summary['dailyCents'], {'2026-10-01': 2000})
        self.assertEqual(summary['categoriesCents'], {'Restaurant, fast-food': 1000, 'Other': 1000})
        self.assertEqual(summary['purchaseIds'], ['posted', 'pending'])
        self.assertEqual(summary['purchaseIdsByCategory'], {'Restaurant, fast-food': ['posted'], 'Other': ['pending']})
        self.assertEqual(summary['pendingCount'], 1)
        self.assertEqual(summary['pendingCents'], 1000)
        self.assertEqual(summary['pendingIds'], ['pending'])
        self.assertTrue(summary['review'][0]['pending'])
        self.assertEqual(summary['excludedCount'], 5)
        text = operations.report_text({'week': summary, 'weekend': summary, 'sync': {'complete': True}})
        self.assertIn('1 pending purchase included · $10.00', text)
        self.assertIn('plannedFilter=exclude&calendarIds=posted,pending', text)
        self.assertIn('plannedFilter=exclude&calendarIds=pending', text)
    def test_week_and_weekend_boundaries(self):
        start,end=operations.previous_week(dt.date(2026,11,17))
        self.assertEqual((start,end),(dt.date(2026,11,9),dt.date(2026,11,16)))
        self.assertEqual(end-dt.timedelta(days=3),dt.date(2026,11,13))
    def test_local_midnight_and_dst(self):
        self.assertEqual(operations.local_date(row(date='2026-11-09T04:59:59Z')),dt.date(2026,11,8))
        self.assertEqual(operations.local_date(row(date='2026-11-09T05:00:00Z')),dt.date(2026,11,9))
        self.assertEqual(operations.local_date(row(date='2026-11-01T05:30:00Z')),dt.date(2026,11,1))
        self.assertEqual(operations.local_date(row(date='2026-11-01T06:30:00Z')),dt.date(2026,11,1))
    def test_missing_report_notifies_without_inventing_zero_spending(self):
        now=dt.datetime(2026,11,24,9,0,tzinfo=operations.ZONE)
        with patch.object(operations.dt,'datetime') as clock, patch.object(operations,'report_users',return_value=[{'userId':7,'email':'rayden@vt.edu','recipient':'tiggerdodd3@gmail.com'}]), patch.object(operations,'deliver',return_value={'smtpAccepted':True}) as delivery:
            clock.now.return_value=now
            operations.send()
        self.assertIn('No spending totals',delivery.call_args.args[0])
        self.assertNotIn('$0.00',delivery.call_args.args[0])
        self.assertEqual(delivery.call_args.kwargs['recipient'],'tiggerdodd3@gmail.com')

    def test_user_report_state_is_isolated(self):
        operations.save('report-test.json',{'owner':'first'})
        with operations.user_scope(1001):
            operations.save('report-test.json',{'owner':'one'})
            self.assertEqual(operations.read('report-test.json',None),{'owner':'one'})
        with operations.user_scope(1002):
            self.assertIsNone(operations.read('report-test.json',None))
            operations.save('report-test.json',{'owner':'two'})
        with operations.user_scope(1001):
            self.assertEqual(operations.read('report-test.json',None),{'owner':'one'})

    def test_prepare_all_keeps_each_users_transaction_rows_separate(self):
        users=[{'userId':101,'email':'first@example.test'},{'userId':202,'email':'second@example.test'}]
        class FakeApi:
            def __init__(self,email,report_user_id=None):
                self.email=email
                self.user_id=next(user['userId'] for user in users if user['email']==email)
            def __enter__(self):return self
            def __exit__(self,*args):pass
            def transactions(self):return [{'userId':self.user_id,'id':'tx-'+str(self.user_id)}]
        def prepare_one(api,refresh_banks=True):
            operations.save('prepared-test.json',api.transactions())
            return {'sync':{'complete':False}}
        with patch.object(operations,'report_users',return_value=users), patch.object(operations,'ScopedApi',FakeApi), patch.object(operations,'prepare',side_effect=prepare_one):
            result=operations.prepare_all()
        self.assertTrue(result['101']['prepared'])
        self.assertTrue(result['202']['prepared'])
        with operations.user_scope(101):self.assertEqual(operations.read('prepared-test.json',[]),[{'userId':101,'id':'tx-101'}])
        with operations.user_scope(202):self.assertEqual(operations.read('prepared-test.json',[]),[{'userId':202,'id':'tx-202'}])
    def test_sent_marker_suppresses_smtp(self):
        operations.save('sent-test.json',{'accepted':True})
        self.assertEqual(operations.deliver('test','test','test'),{'alreadySent':True})
    def test_report_sync_failure_is_visible(self):
        report={'sync':{'complete':False,'warning':'Connection unavailable'},'week':operations.summarize([],dt.date(2026,11,9),dt.date(2026,11,16),{}),'weekend':operations.summarize([],dt.date(2026,11,13),dt.date(2026,11,16),{})}
        self.assertIn('INCOMPLETE BANK DATA',operations.report_text(report))

class ReportReconciliationTests(unittest.TestCase):
    def purchase(self, key, note, amount, pending=False, **kwargs):
        return row(key, note, amount=amount, refAmount=amount, isPending=pending,
                   accountId=kwargs.pop('accountId', 'card'), category=kwargs.pop('category', 'dining'), **kwargs)

    def summarize(self, rows):
        return operations.summarize(rows, dt.date(2026, 9, 28), dt.date(2026, 10, 5),
                                    {'dining': 'Restaurant, fast-food'})

    def test_report_counts_settled_charge_once_and_keeps_unrelated_pending(self):
        from report_visuals import render_report
        rows = [
            self.purchase('hold', 'Garden Grill Spring Hill VA  AUTH GRANTED', 40, True, category='other'),
            self.purchase('unsettled', 'Store 123', 5, True),
            self.purchase('final', 'TST*GARDEN GRILL     Spring    HillVA', 48),
            self.purchase('refund', 'Return', 3, transactionType='income', refundLinked=True),
        ]
        data = self.summarize(rows)
        self.assertEqual(data['matchedAuthorizations'], {'hold': 'final'})
        self.assertEqual(data['matchedAuthorizationCents'], 4000)
        self.assertEqual(data['netCents'], 5000)
        self.assertEqual(data['grossCents'], 5300)
        self.assertEqual(data['pendingCents'], 500)
        self.assertEqual(data['dailyCents'], {'2026-10-01': 5300})
        self.assertEqual(data['categoriesCents'], {'Restaurant, fast-food': 5300})
        self.assertEqual(data['purchaseIdsByCategory'], {'Restaurant, fast-food': ['unsettled', 'final']})
        self.assertEqual(data['pendingIds'], ['unsettled'])
        self.assertEqual(data['review'], [])
        self.assertTrue(rows[0]['isPending'])
        report = {'week':data, 'weekend':data, 'sync':{'complete':True}}
        for body in (operations.report_text(report), render_report(report)):
            self.assertIn('calendarIds=unsettled,final', body)
            self.assertNotIn('calendarIds=hold', body)
            self.assertIn('Likely settled', body)
            self.assertIn('$40.00', body)

    def test_phone_in_place_of_city_requires_same_state_and_complete_name(self):
        final = self.purchase('final', 'The Sample Tavern  555-5551234  VA', 12)
        for suffix, count in [('Springfield VA', 1), ('Springfield MD', 0), ('#42 Springfield VA', 0)]:
            hold = self.purchase('hold', 'The Sample Tavern '+suffix+' AUTH GRANTED', 10, True)
            self.assertEqual(len(self.summarize([final, hold])['matchedAuthorizations']), count)

    def test_ambiguous_or_unrelated_pairs_stay_in_spending(self):
        hold = self.purchase('hold', 'Sample Grill VA AUTH GRANTED', 10, True)
        final = self.purchase('final', 'Sample Grill VA', 12)
        for pair in (
            [hold, final, dict(final, id='repeat')],
            [hold, final, dict(hold, id='second')],
            [hold, dict(final, accountId='other')],
            [hold, dict(final, time='2026-10-02T12:00:00Z')],
            [hold, dict(final, currencyCode='EUR')],
            [hold, dict(final, note='Sample Grill 24 VA')],
            [dict(hold, note='Sample Grill VA'), final],
            [hold, dict(final, amount=14, refAmount=14)],
            [dict(hold, categoryId='other'), dict(final, categoryId='other')],
        ):
            with self.subTest(pair=pair):
                self.assertEqual(len(self.summarize(pair)['purchaseIds']), len(pair))
        for flag in ('excludeFromStats','excludedAccount','isPlanned'):
            self.assertEqual(self.summarize([hold, dict(final, **{flag:True})])['purchaseIds'], ['hold'])

    def test_repeated_fares_never_collapse_by_amount(self):
        fares = [self.purchase(str(i), 'City Transit', 3, category='travel') for i in range(8)]
        fares.append(self.purchase('open', 'City Transit AUTH GRANTED', 3, True, category='travel'))
        self.assertEqual(self.summarize(fares)['grossCents'], 2700)
        self.assertEqual(self.summarize(fares[-2:])['grossCents'], 600)

    @patch('operations.time.sleep')
    def test_refresh_waits_for_current_run_and_only_reports_safe_details(self, sleep):
        accounts = [{'accountId':i, 'completedAt':'2099-01-01T00:00:00Z', 'status':'completed'} for i in range(3)]
        accounts[1].update(status='failed', error='Connection to M1  may need attention. Auth required')
        accounts[2].update(status='failed', error='Connection to Public may need attention. Auth required private text')
        stale = {'accounts':[dict(r, completedAt='2020-01-01T00:00:00Z') for r in accounts]}
        api = Mock()
        api.request.side_effect = [stale, {}, stale, {'accounts':accounts}]
        result = operations.refresh(api)
        self.assertFalse(result['complete'])
        self.assertIn('1 of 3', result['warning'])
        self.assertIn('M1, Public', result['warning'])
        self.assertNotIn('private text', str(result))
        self.assertEqual(sleep.call_count, 2)

    @patch('operations.time.sleep')
    def test_refresh_joins_queue_and_does_not_claim_success_for_missing_account(self, sleep):
        api = Mock()
        queued = {'accounts':[{'accountId':1, 'status':'queued'}, {'accountId':2, 'status':'queued'}]}
        done = {'accounts':[{'accountId':1, 'status':'completed','completedAt':'2099-01-01T00:00:00Z'}]}
        api.request.side_effect = [queued] + [done]*36
        result = operations.refresh(api)
        self.assertFalse(result['complete'])
        self.assertIn('Still waiting', result['warning'])
        self.assertTrue(all(c.args[0].endswith('/status') for c in api.request.call_args_list))
        api.request.side_effect = [done, {}, done]
        self.assertTrue(operations.refresh(api)['complete'])

if __name__=='__main__':unittest.main()
