import unittest
from html.parser import HTMLParser
from urllib.parse import parse_qs, urlparse
from report_visuals import render_report, purchases_url, COLORS

class ReportLinks(HTMLParser):
    def __init__(self, report_html):
        super().__init__()
        self.filters = []
        self.feed(report_html)

    def handle_starttag(self, tag, attrs):
        if tag == 'a':
            url = urlparse(dict(attrs)['href'])
            if url.path == '/transactions':
                self.filters.append({key: values[0] for key, values in parse_qs(url.query).items()})

class ReportVisualTests(unittest.TestCase):
    def report(self):
        data={'from':'2026-11-16','through':'2026-11-22','grossCents':12345,'refundCents':2000,'netCents':10345,'categoriesCents':{'Food <&>':12345},'dailyCents':{'2026-11-17':12345},'pendingCount':2,'excludedCount':3,'review':[{'date':'2026-11-17','merchant':'<script>','amountCents':500}], 'warnings':[]}
        return {'week':data,'weekend':{**data,'from':'2026-11-20'},'sync':{'complete':False,'warning':'Bank delayed'},'classifier':{'complete':True},'categoryStyles':{'Food <&>':{'color':'#C14F3B'}}}
    def test_preserves_totals_and_category_colors(self):
        report=self.report();output=render_report(report)
        self.assertIn('$103.45',output);self.assertIn('#C14F3B',output)
        self.assertEqual(report['week']['netCents'],10345)
        self.assertIn('weekend is included in the week',output)
        self.assertIn('Bank delayed',output);self.assertIn('Purchases by day',output)
    def test_escapes_text_and_rejects_css_injection(self):
        report=self.report();report['categoryStyles']['Food <&>']['color']='red;position:fixed'
        output=render_report(report)
        self.assertNotIn('<script>',output);self.assertNotIn('position:fixed',output)
        self.assertIn('&lt;script&gt;',output);self.assertIn('Food &lt;&amp;&gt;',output)
    def test_existing_cached_reports_without_daily_data_remain_supported(self):
        report=self.report();report.pop('categoryStyles');report['week'].pop('dailyCents')
        output = render_report(report)
        self.assertIn('$103.45', output)
        self.assertIn('2 pending purchases excluded', output)
        self.assertNotIn('calendarIds', ReportLinks(output).filters[0])
        self.assertEqual(COLORS['savings'],'#3B82F6')

    def test_week_weekend_and_category_links_use_the_included_purchases(self):
        report = self.report()
        report['week'].update(purchaseIds=['posted', 'pending'], pendingIds=['pending'],
                              pendingCents=2345, pendingCount=1,
                              purchaseIdsByCategory={'Food <&>': ['posted']})
        report['weekend'].update(purchaseIds=[], pendingIds=[], pendingCents=0, pendingCount=0)
        output = render_report(report)
        self.assertIn('1 pending purchase included · $23.45', output)
        filters = ReportLinks(output).filters
        self.assertEqual([f['calendarIds'] for f in filters], ['posted', 'pending', 'posted,pending', 'none'])
        self.assertEqual([f['start'] for f in filters], ['2026-11-16'] * 3 + ['2026-11-20'])
        self.assertTrue(all(f['end'] == '2026-11-22' and f['transactionType'] == 'expense'
                            and f['transferFilter'] == 'exclude' and f['plannedFilter'] == 'exclude' for f in filters))
        self.assertIn('calendarIds=none', purchases_url(report['weekend']))

if __name__=='__main__':unittest.main()
