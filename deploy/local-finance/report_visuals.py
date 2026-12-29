"""Email-safe presentation only; financial totals and stored category colors are unchanged."""
import datetime as dt
import html
import json
from pathlib import Path
import re
from urllib.parse import urlencode

COLORS = json.loads((Path(__file__).resolve().parents[2] / 'packages/shared/src/financial-colors.json').read_text())['colors']

def purchases_url(data, transaction_ids=None):
    query = {
        'start': data['from'], 'end': data['through'], 'transactionType': 'expense',
        'transferFilter': 'exclude', 'plannedFilter': 'exclude',
    }
    ids = data.get('purchaseIds') if transaction_ids is None else transaction_ids
    if ids is not None:
        query['calendarIds'] = ','.join(map(str, ids)) or 'none'
    return 'https://moneymatter.raydendodd.com/transactions?' + urlencode(query, safe=',')

def pending_summary(data):
    count = data['pendingCount']
    if 'pendingCents' not in data:
        return f'{count} pending purchases excluded'
    label = 'purchase' if count == 1 else 'purchases'
    return f'{count} pending {label} included · ${data["pendingCents"] / 100:,.2f}'

def render_report(report):
    esc = lambda value: html.escape(str(value), quote=True)
    money = lambda cents: f'${cents / 100:,.2f}'
    styles = report.get('categoryStyles', {})
    def category_color(name):
        color = styles.get(name, {}).get('color', '')
        return color if re.fullmatch(r'#[0-9a-fA-F]{6}', color) else COLORS['deductions']
    blocks = []
    for state, title in [('sync', 'Incomplete bank data'), ('classifier', 'Classification incomplete')]:
        if report.get(state, {}).get('complete') is False:
            blocks.append(f'<p style="padding:14px;border-left:4px solid {COLORS["liabilities"]};background:#29221c"><b>{title}</b><br>{esc(report[state].get("warning", "Review required"))}</p>')
    for key, title in [('week', 'Your full week'), ('weekend', 'Friday–Sunday')]:
        data = report[key]
        categories = sorted(data['categoriesCents'].items(), key=lambda pair: -pair[1])
        maximum = max([amount for _, amount in categories] + [1])
        bars = []
        for name, amount in categories:
            label = esc(name)
            ids = data.get('purchaseIdsByCategory', {}).get(name)
            if ids:
                url = esc(purchases_url(data, ids))
                label = f'<a href="{url}" style="color:#f5f5f5">{label}</a>'
            color = category_color(name)
            bars.append(f'<tr><td style="padding:10px 0;width:65%"><span style="color:{color}">●</span> {label}<div style="margin-top:6px;background:#333;height:8px;border-radius:4px"><div style="width:{max(1, amount/maximum*100):.2f}%;height:8px;background:{color};border-radius:4px"></div></div></td><td style="text-align:right;padding-left:12px">{money(amount)}</td></tr>')
        daily = data.get('dailyCents', {})
        daily_chart = ''
        if daily:
            first = dt.date.fromisoformat(data['from']); last = dt.date.fromisoformat(data['through'])
            days = [first + dt.timedelta(days=i) for i in range((last-first).days+1)]
            peak = max([daily.get(str(day), 0) for day in days] + [1])
            cells = ''.join(f'<td style="vertical-align:bottom;text-align:center;width:{100/len(days):.1f}%"><div style="font-size:10px;padding-bottom:6px">{money(daily.get(str(day),0))}</div><div style="margin:0 5px;height:{max(2, daily.get(str(day),0)/peak*90):.0f}px;background:{COLORS["deductions"]};border-radius:4px 4px 0 0"></div><div style="font-size:11px;padding-top:7px;color:#bbb">{day.strftime("%a")}</div></td>' for day in days)
            daily_chart = f'<h3 style="font-size:14px">Purchases by day</h3><table role="presentation" style="width:100%;table-layout:fixed"><tr>{cells}</tr></table>'
        notices = ''.join(f'<p style="font-size:12px;color:#ccc">{esc(warning)}</p>' for warning in data.get('warnings', []))
        pending = esc(pending_summary(data))
        if data.get('pendingIds'):
            pending = f'<a href="{esc(purchases_url(data, data["pendingIds"]))}" style="color:#c8b9ff">{pending}</a>'
        view_url = esc(purchases_url(data))
        blocks.append(f'<section style="background:#201f1d;border:1px solid #393735;border-radius:14px;padding:20px;margin:18px 0"><h2 style="margin:0;font-size:20px">{title}</h2><p style="color:#bbb;font-size:12px">{esc(data["from"])} → {esc(data["through"])} · Eastern</p><div style="font-size:12px;color:#bbb">NET SPENDING</div><div style="font-size:36px;font-weight:700;margin:5px 0 14px">{money(data["netCents"])}</div><table role="presentation" style="width:100%"><tr><td>Purchases<br><b>{money(data["grossCents"])}</b></td><td style="text-align:right">Linked refunds<br><b style="color:{COLORS["income"]}">{money(data["refundCents"])}</b></td></tr></table>{daily_chart}<h3 style="font-size:14px;margin-top:24px">Where it went</h3><table role="presentation" style="width:100%">{"".join(bars) or "<tr><td>No purchases.</td></tr>"}</table><p style="font-size:12px;color:#bbb">{pending} · {data["excludedCount"]} other records excluded</p>{notices}<p><a href="{view_url}" style="display:inline-block;background:#7864bc;color:white;text-decoration:none;padding:12px 16px;border-radius:10px">View purchases</a></p></section>')
    review = report['week'].get('review', [])
    rows = ''.join(f'<tr><td style="padding:8px 0;border-bottom:1px solid #393735">{esc(row["merchant"])}{" (pending)" if row.get("pending") else ""}<br><small style="color:#bbb">{esc(row["date"])} · {esc(row.get("suggestion", "Review needed"))}</small></td><td style="text-align:right">{money(row["amountCents"])}</td></tr>' for row in review[:12])
    review_html = f'<h2 style="font-size:20px">Categorization checkup · {len(review)}</h2><table role="presentation" style="width:100%">{rows}</table>' if review else '<p>✓ All included purchases have a category.</p>'
    return f'<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;background:#131211;color:#f5f5f5;font-family:Arial,sans-serif"><div style="max-width:640px;margin:auto;padding:22px 14px"><h1 style="font-size:26px;margin-bottom:6px">MoneyMatter spending checkup</h1><p style="color:#bbb;font-size:13px">A full-week recap, plus your Friday–Sunday weekend. The weekend is included in the week, not added to it.</p>{"".join(blocks)}{review_html}<p style="color:#aaa;font-size:12px;line-height:1.6">Transfers, credit-card payments and recognized investment movements are excluded. Category colors match your MoneyMatter categories. Pending purchases may change or disappear before posting. Late postings and refunds can change the totals.</p></div></body></html>'
