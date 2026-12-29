"""Local classifier and per-user weekly transaction reports."""
import argparse
import contextlib
from scoped_api import create_session, find_classifier_user, remove_session, registered_users, report_users
import collections
import csv
import datetime as dt
import email.message
import hashlib
import http.cookiejar
import json
import os
import pathlib
import re
import smtplib
import ssl
import time
import urllib.request
from decimal import Decimal
from zoneinfo import ZoneInfo
from classifier import Classifier, VERSION, merchant, predicted_transfer, spend

ZONE = ZoneInfo('America/New_York')
HERE = pathlib.Path(__file__).resolve().parent
STATE = pathlib.Path(os.environ.get('FINANCE_REPORT_STATE', '/var/lib/finance-reports'))
STATE.mkdir(parents=True, exist_ok=True, mode=0o700)
os.umask(0o077)

def save(name, value):
    target = STATE/name
    temp = target.with_suffix(target.suffix+'.tmp')
    temp.write_text(json.dumps(value, indent=2))
    temp.replace(target)

def read(name, default):
    target = STATE/name
    return json.loads(target.read_text()) if target.exists() else default

def local_date(row):
    return dt.datetime.fromisoformat(row['time'].replace('Z','+00:00')).astimezone(ZONE).date()

def feature(row):
    # Explicit allowlist prevents reference labels, payee defaults and rule metadata leaking into prediction.
    return {key:row.get(key) for key in ('id','note','merchant','mcc')}

def cents(row):
    if row.get('refCurrencyCode') == 'USD':
        amount = row['refAmount']
    elif row.get('currencyCode') == 'USD':
        amount = row['amount']
    else:
        raise ValueError('Missing verified USD amount')
    return int((Decimal(str(amount))*100).quantize(Decimal('1')))

class Api:
    def __init__(self):
        self.base = os.environ.get('FINANCE_API_BASE','http://192.168.0.32:8095')+'/api/v1'
        self.opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
    def request(self,path,data=None,method=None,timeout=45):
        req=urllib.request.Request(self.base+path, method=method,
            data=json.dumps(data).encode() if data is not None else None,
            headers={'Content-Type':'application/json','Origin':'http://localhost:8095'})
        with self.opener.open(req,timeout=timeout) as response:
            raw=response.read()
            value=json.loads(raw) if raw else None
            return value.get('response',value) if isinstance(value,dict) else value
    def __enter__(self):
        path=os.environ.get('FINANCE_OWNER_CONFIG','/etc/finance-operations/owner.json')
        credentials=json.loads(pathlib.Path(path).read_text())
        self.request('/auth/sign-in/email',{key:credentials[key] for key in ('email','password')})
        return self

    def session_email(self):
        session = self.request('/auth/get-session')
        return (session or {}).get('user', {}).get('email', '').casefold()
    def __exit__(self,*args):
        try:self.request('/auth/sign-out',{})
        except Exception:pass
    def transactions(self):
        rows=[]
        accounts=self.request('/accounts')
        excluded={a['id'] for a in accounts if a.get('excludeFromStats') or a.get('accountCategory') == 'investment'}
        for offset in range(0,20000,500):
            result=self.request(f'/transactions?limit=500&offset={offset}&includeSplits=true&includeGroups=true&includeTags=true')
            batch=result if isinstance(result,list) else result['transactions']
            for row in batch:
                row['merchant']=row.get('merchantName') or row.get('note')
                row['excludedAccount']=row.get('accountId') in excluded
            rows.extend(batch)
            if len(batch)<500:return rows
        raise RuntimeError('Unexpected transaction count; pagination incomplete')

class ScopedApi(Api):
    def __init__(self, email, report_user_id=None):
        super().__init__(); self.email=email; self.session=None; self.report_user_id=report_user_id
    def __enter__(self):
        self.user_id,self.session,cookie=create_session(self.email, report_user_id=self.report_user_id)
        self.opener.addheaders=[('Cookie',cookie)]
        session=self.request('/auth/get-session')
        if self.email.lower() not in json.dumps(session).lower():
            remove_session(self.session);raise RuntimeError('Classifier session identity mismatch')
        return self
    def __exit__(self,*args):
        try: super().__exit__(*args)
        finally: remove_session(self.session)

@contextlib.contextmanager
def user_scope(user_id):
    global STATE
    previous=STATE
    if user_id != 1:
        STATE=previous/('user-'+str(user_id)); STATE.mkdir(exist_ok=True,mode=0o700)
    try: yield
    finally: STATE=previous

def matches_rule(row, rule):
    for item in rule['conditions']['items']:
        field=item['field'];op=item['operator'];v=item['value']
        if field=='transactionType': matched=row.get('transactionType')==v
        elif field in ('note','merchant'):
            text=str(row.get('note') or '').lower();terms=[str(x).lower() for x in v]
            matched=any((text==t if op=='equals_any' else text.startswith(t) if op=='starts_with_any' else text.endswith(t) if op=='ends_with_any' else t in text) for t in terms)
            if op=='not_contains_any':matched=not matched
            if op=='is_empty':matched=not text
        elif field=='amount':
            if item['currency'].get('mode')=='specific' and row.get('currencyCode')!=item['currency'].get('code'):return False
            amount=abs(float(row['amount']));lo=v.get('min',0);hi=v.get('max',float('inf'))
            matched=amount>=lo if op=='gte' else amount<=hi if op=='lte' else amount==lo if op=='equals' else lo<=amount<=hi
        else:return False  # Native evaluator remains authoritative for unsupported conditions.
        if not matched:return False
    return rule['conditions']['match']=='all'

def apply_saved_rules(api, rows, categories):
    other=next(c['id'] for c in categories if c['name']=='Other');changed=0
    rules=api.request('/automations')
    for rule in rules:
        if not rule.get('isEnabled'):continue
        ids=[r['id'] for r in rows if r.get('categoryId')==other and spend(r) and not r.get('isPending') and not r.get('splits') and matches_rule(r,rule)]
        for offset in range(0,len(ids),40):
            result=api.request('/automations/'+rule['id']+'/apply',{'transactionIds':ids[offset:offset+40]})
            changed+=result.get('appliedCount',result.get('data',{}).get('appliedCount',0))
        if ids:rows=api.transactions()
    return changed

def classifier_accounts():
    # Keep the existing household scope separate from report subscriptions.
    household = {'rayden@vt.edu', 'mhen9535@gmail.com'}
    verified = {
        user['email'].casefold(): (user['userId'], user['email'], ScopedApi(user['email']))
        for user in registered_users() if user['email'].casefold() in household
    }
    config = pathlib.Path(os.environ.get('FINANCE_OWNER_CONFIG', '/etc/finance-operations/owner.json'))
    if config.exists():
        owner_email = json.loads(config.read_text())['email'].casefold()
        if owner_email in household and owner_email not in verified:
            owner = find_classifier_user(owner_email)
            if owner is not None:
                verified[owner_email] = (owner, owner_email, Api())
    if len(verified) < len(household):
        print('Classifier skipped household accounts without verified email or configured owner login.', flush=True)
    return verified.values()

@contextlib.contextmanager
def classifier_session(email, session):
    with session as api:
        if api.session_email() != email.casefold():
            raise RuntimeError('Classifier session identity mismatch')
        yield api

def classify_all():
    results={}
    for user_id, email, session in classifier_accounts():
        with classifier_session(email, session) as api:
            with user_scope(user_id): results[str(user_id)]=classify(api)
    return results

def model(rows,categories,cutoff=None,overrides=True,held_merchants=None):
    applied=read('applied.json',{})
    training=[]
    for row in rows:
        prior=applied.get(row['id'])
        if prior and prior['afterCategory']==row.get('categoryId') and (prior.get('pending') or prior.get('afterMeta')==row.get('categorizationMeta')):
            continue
        if held_merchants and merchant(row) in held_merchants:continue
        if cutoff:
            if local_date(row)>=cutoff:continue
            categorized=(row.get('categorizationMeta') or {}).get('categorizedAt')
            if categorized and dt.datetime.fromisoformat(categorized.replace('Z','+00:00')).astimezone(ZONE).date()>=cutoff:
                continue
        training.append(row)
    catalog=json.loads((HERE/'merchant-catalog.json').read_text())
    confirmed=read('confirmed-merchants.json',[]) if overrides else []
    return Classifier(training,categories,catalog,confirmed)

def classify(api):
    rows=api.transactions();categories=api.request('/categories')
    rules_applied=apply_saved_rules(api,rows,categories)
    if rules_applied:rows=api.transactions()
    predictor=model(rows,categories)
    other=next(c['id'] for c in categories if c['name']=='Other')
    threshold=dt.datetime.now(ZONE).date()-dt.timedelta(days=45)
    applied=read('applied.json',{});review=[];changed=0
    for row in rows:
        if not spend(row) or row.get('isPending') or local_date(row)<threshold:continue
        if row.get('categoryId')!=other:continue
        guess=predictor.predict(feature(row))
        review.append({'id':row['id'],'date':str(local_date(row)),'merchant':row.get('note'),**guess})
        protected=(row.get('categorizationMeta') or {}).get('source') in ('manual','user_rule','payee_rule','subscription_rule')
        if protected or row.get('payeeLocked') or row.get('splits') or predicted_transfer(row) or not guess['automatic']:continue
        latest=api.request('/transactions/'+row['id'])
        if isinstance(latest,list):latest=latest[0]
        if latest.get('categoryId')!=other or latest.get('categorizationMeta')!=row.get('categorizationMeta') or latest.get('payeeLocked'):continue
        # Persist the before-image and exclusion marker before any write.
        applied[row['id']]={'beforeCategory':other,'beforeMeta':row.get('categorizationMeta'),
            'afterCategory':guess['categoryId'],'afterMeta':None,'pending':True,'method':guess['method'],'at':dt.datetime.now(dt.timezone.utc).isoformat()}
        save('applied.json',applied)
        api.request('/transactions/'+row['id'],{'categoryId':guess['categoryId']},'PUT')
        actual=api.request('/transactions/'+row['id'])
        if isinstance(actual,list):actual=actual[0]
        if actual['categoryId']!=guess['categoryId']:raise RuntimeError('Categorization readback failed')
        applied[row['id']]['afterMeta']=actual.get('categorizationMeta');applied[row['id']]['pending']=False;save('applied.json',applied)
        changed+=1
    save('latest-review.json',{'at':dt.datetime.now(dt.timezone.utc).isoformat(),'version':VERSION,'trainingRows':len(predictor.training_ids),'predictions':review,'changed':changed})
    return {'changed':changed,'rulesApplied':rules_applied,'reviewed':len(review),'trainingRows':len(predictor.training_ids)}

def previous_week(today):
    end=today-dt.timedelta(days=today.weekday())
    return end-dt.timedelta(days=7),end

AUTHORIZATION = re.compile(r'\s+AUTH GRANTED\s*$', re.I)
PHONE_SUFFIX = re.compile(r'^(.+?)\s+(\d{3}-\d{7})\s+([A-Z]{2})$', re.I)

def merchant_descriptor(note):
    # Keep store numbers. The bank may pad or concatenate city and state,
    # and add a payment processor prefix only on the settled transaction.
    text = re.sub(r'^\s*(?:TST|SQ)\s*\*\s*', '', note, flags=re.I)
    return ''.join(c for c in text.casefold() if c.isalnum())

def matches_authorization(hold, posted):
    note = hold.get('note') or ''
    if not AUTHORIZATION.search(note):
        return False
    original = AUTHORIZATION.sub('', note).strip()
    final = (posted.get('note') or '').strip()
    key = merchant_descriptor(original)
    if len(key) < 6:
        return False
    if key == merchant_descriptor(final):
        return True
    # A card statement may replace the city with a phone number. Require
    # the full merchant name, a location in the same state and no store ID.
    phone = PHONE_SUFFIX.fullmatch(final)
    if not phone:
        return False
    name, _, state = phone.groups()
    return (len(name.split()) >= 2 and len(merchant_descriptor(name)) >= 10
            and bool(re.fullmatch(re.escape(name) + r"\s+[A-Za-z.' -]+\s+" + state, original, re.I)))

def matched_holds(purchases, names):
    """Report only. Never settle a ledger row or collapse repeated charges."""
    groups = collections.defaultdict(list)
    for row, day, amount in purchases:
        if row.get('accountId') and row.get('currencyCode') == 'USD' and amount > 0:
            groups[row['accountId'], day].append((row, amount))
    matched = {}
    for group in groups.values():
        holds = [(r, n) for r, n in group if r.get('isPending')]
        posted = [(r, n) for r, n in group if not r.get('isPending')]
        for hold, amount in holds:
            candidates = [(r, n) for r, n in posted if matches_authorization(hold, r)]
            if len(candidates) != 1:
                continue
            charge, final = candidates[0]
            if sum(matches_authorization(r, charge) for r, _ in holds) != 1:
                continue
            # Allow a tip only at dining merchants. Equal-price repeat
            # purchases such as transit fares are not evidence of settlement.
            dining = any(names.get(r.get('categoryId')) in ('Restaurant, fast-food', 'Cafe', 'Bars, alcohol')
                         or r.get('mcc') in ('5812', '5813', '5814')
                         or re.search(r'\b(?:tst\*|restaurant\b|cafe\b|tavern\b|bistro\b|cuisine\b)',
                                      r.get('note') or '', re.I) for r in (hold, charge))
            if dining and amount < final and final * 100 <= amount * 130:
                matched[hold['id']] = charge['id']
    return matched

def summarize(rows,start,end,names):
    totals=collections.Counter();unclassified=[];excluded=0;warnings=[];refunds=0
    seen=collections.Counter();daily=collections.Counter()
    purchases_by_category = collections.defaultdict(list)
    purchase_ids = []
    pending_ids = []
    pending_cents = 0
    purchases = []
    for row in rows:
        day = local_date(row)
        if not start<=day<end:continue
        pending = row.get('isPending', False)
        if row.get('excludeFromStats'):
            excluded += 1
            continue
        if not pending and row.get('transactionType')=='income' and row.get('refundLinked') and row.get('transferNature')=='not_transfer':
            refunds+=cents(row);continue
        if not spend(row) or predicted_transfer(row):excluded+=1;continue
        try: amount=cents(row)
        except ValueError:warnings.append('A purchase has no verified USD amount');continue
        purchases.append((row, day, amount))
    matches = matched_holds(purchases, names)
    matched_cents = 0
    for row, day, amount in purchases:
        pending = row.get('isPending', False)
        if pending and row['id'] in matches:
            matched_cents += amount
            continue
        category = names.get(row.get('categoryId'), 'Other')
        purchase_ids.append(row['id'])
        purchases_by_category[category].append(row['id'])
        if pending:
            pending_ids.append(row['id'])
            pending_cents += amount
        seen[(row.get('accountId'),row['time'],row.get('note'),amount)]+=1
        totals[category] += amount
        daily[str(day)] += amount
        if category == 'Other':
            unclassified.append({'date':str(day),'merchant':row.get('note') or 'Unknown merchant','amountCents':amount,'id':row['id'],'pending':pending})
    gross=sum(totals.values())
    if matches:
        warnings.append(f'Likely settled authorizations excluded from spending: {len(matches)} '
                        f'(${matched_cents / 100:,.2f}). The posted charges are included.')
    duplicate_groups=sum(count>1 for count in seen.values())
    if duplicate_groups:warnings.append(f'{duplicate_groups} groups have identical account, timestamp, description and amount; review possible duplicates. No records were removed.')
    return {'from':str(start),'through':str(end-dt.timedelta(days=1)),'grossCents':gross,'refundCents':refunds,
            'netCents':gross-refunds,'dailyCents':dict(daily),'categoriesCents':dict(totals),
            'purchaseIds':purchase_ids,'purchaseIdsByCategory':dict(purchases_by_category),
            'pendingCount':len(pending_ids),'pendingCents':pending_cents,'pendingIds':pending_ids,
            'matchedAuthorizations':matches,'matchedAuthorizationCents':matched_cents,
            'review':unclassified,'excludedCount':excluded,'warnings':warnings}

def refresh(api):
    path = '/bank-data-providers/sync/'
    started = dt.datetime.now(dt.timezone.utc)
    initial = api.request(path+'status').get('accounts', [])
    joining = any(a.get('status') in ('queued', 'syncing') for a in initial)
    if not joining:
        api.request(path+'trigger', {})
    # Don't mistake the previous run's failures for the new job's result.
    cutoff = started - dt.timedelta(minutes=5) if joining else started
    expected = {a['accountId'] for a in initial}
    for _ in range(36):
        time.sleep(5)
        accounts = api.request(path+'status').get('accounts', [])
        expected.update(a['accountId'] for a in accounts)
        finished = [a for a in accounts if a.get('status') in ('completed', 'failed')
                    and a.get('completedAt')
                    and dt.datetime.fromisoformat(a['completedAt'].replace('Z', '+00:00')) >= cutoff]
        if expected and {a['accountId'] for a in finished} == expected:
            break
    failed = [a for a in finished if a['status'] == 'failed']
    count = len(expected)
    completed = len(finished) - len(failed)
    result = {'complete': bool(count) and completed == count, 'accountCount': count,
              'completedCount': completed, 'checkedAt': dt.datetime.now(dt.timezone.utc).isoformat()}
    if not result['complete']:
        # Never copy free-form provider messages, account identifiers or URLs into mail.
        auth = [str(a.get('error') or '') for a in failed if 'auth required' in str(a.get('error')).lower()]
        providers = sorted({m[1] for error in auth
                            if (m := re.match(r'^Connection to (Public|M1)\s+may need attention\b', error))})
        parts = [f'{completed} of {count} accounts synced.' if count else 'No bank sync results available.']
        if auth:
            label = ' (' + ', '.join(providers) + ')' if providers else ''
            parts.append(f'Reauthorization needed in SimpleFIN for {len(auth)} account(s){label}.')
        if len(failed) > len(auth):
            parts.append(f'Other sync failures: {len(failed) - len(auth)}.')
        if len(finished) < count:
            parts.append(f'Still waiting after three minutes: {count - len(finished)}.')
        result['warning'] = ' '.join(parts + ['Totals reflect available transactions and may be incomplete.'])
    return result

def prepare(api,refresh_banks=True):
    try:
        status=refresh(api) if refresh_banks else {'complete':False,'warning':'Preview only: no fresh bank sync requested'}
    except Exception:
        status={'complete':False,'warning':'Bank sync could not be refreshed. Totals reflect available transactions and may be incomplete.'}
    try:
        classification={'complete':True,**classify(api)}
    except Exception:
        classification={'complete':False,'warning':'Automatic categorization did not finish. Review uncategorized purchases in the app.'}
    rows=api.transactions();categories=api.request('/categories');names={c['id']:c['name'] for c in categories}
    start,end=previous_week(dt.datetime.now(ZONE).date())
    report={'preparedAt':dt.datetime.now(dt.timezone.utc).isoformat(),'week':summarize(rows,start,end,names),
            'weekend':summarize(rows,end-dt.timedelta(days=3),end,names),'sync':status,'classifier':classification,
            'categoryStyles':{c['name']:{'color':c.get('color'), 'icon':c.get('icon')} for c in categories}}
    suggestions={p['id']:p for p in read('latest-review.json',{}).get('predictions',[])}
    for item in report['week']['review']:
        guess=suggestions.get(item['id'],{})
        item['suggestion']=guess.get('label','Review needed')
        item['reason']=guess.get('reason','')
    save('report-'+str(start)+'.json',report)
    return report

def prepare_all(refresh_banks=True):
    results={}
    for user in report_users():
        user_id=int(user['userId'])
        try:
            with ScopedApi(user['email'], report_user_id=user_id) as api:
                if int(api.user_id) != user_id:
                    raise RuntimeError('Scoped session user does not match the report recipient')
                with user_scope(user_id):
                    report=prepare(api,refresh_banks=refresh_banks)
                    results[str(user_id)]={'prepared':True,'email':user['email'],'sync':report['sync'],
                                           'classificationComplete':report.get('classifier',{}).get('complete')}
        except Exception as error:
            results[str(user_id)]={'prepared':False,'email':user['email'],'error':str(error)}
    return results

def report_text(report):
    from report_visuals import pending_summary, purchases_url

    money=lambda value:f'${value/100:,.2f}'
    lines=['MoneyMatter spending checkup','', 'All dates are Eastern time.']
    if not report['sync']['complete']:lines+=['', 'INCOMPLETE BANK DATA: '+report['sync']['warning']]
    if report.get('classifier',{}).get('complete') is False:
        lines+=['','CLASSIFICATION INCOMPLETE: '+report['classifier']['warning']]
    for title,key in [('Full week','week'),('Friday–Sunday weekend','weekend')]:
        data=report[key]
        lines+=['',f'{title}: {data["from"]} through {data["through"]}',
                'Purchases: '+money(data['grossCents']),'Linked refunds: '+money(data['refundCents']),
                'Net spending: '+money(data['netCents'])]
        lines += [f'  {name}: {money(value)}' for name,value in sorted(data['categoriesCents'].items(),key=lambda p:-p[1])]
        lines += [pending_summary(data), f'View purchases: {purchases_url(data)}']
        if data.get('pendingIds'):
            lines.append(f'View pending purchases: {purchases_url(data, data["pendingIds"])}')
        lines += data['warnings']
    review=report['week']['review']
    lines+=['',f'Categorization checkup: {len(review)} purchases still in Other.']
    for row in review:
        status = ' (pending)' if row.get('pending') else ''
        lines.append(f'{row["date"]} — {row["merchant"]}{status}: {money(row["amountCents"])}; suggestion: {row.get("suggestion","Review needed")}')
    lines+=['',
            'Transfers, credit-card payments and recognized investment movements are excluded. Existing splits and manual categories are preserved.',
            'Pending purchases may change or disappear before posting. Late bank postings or future refunds can change the totals.']
    return '\n'.join(lines)

def deliver(text,subject,key,html=None,recipient=None,recipient_verified=False):
    marker=STATE/('sent-'+key+'.json')
    if marker.exists():return {'alreadySent':True}
    config=json.loads(pathlib.Path('/etc/finance-operations/email.json').read_text())
    recipient=recipient or config.get('to')
    verified=recipient_verified or (recipient and recipient.lower() in {user['email'].lower() for user in registered_users()})
    if not recipient or not verified or not config.get('password'):
        raise RuntimeError('Email configuration incomplete or recipient is not a verified opted-in user')
    message=email.message.EmailMessage()
    message['From']=config['from'];message['To']=recipient;message['Subject']=subject
    message['Message-ID']='<'+hashlib.sha256(key.encode()).hexdigest()+'@raydenfinance.duckdns.org>'
    message.set_content(text)
    if html:message.add_alternative(html,subtype='html')
    # A pending marker prevents duplicate mail after a crash with uncertain SMTP acceptance.
    pending=STATE/('sending-'+key+'.json')
    if pending.exists():raise RuntimeError('Prior send outcome uncertain; inspect SMTP before retry')
    save(pending.name,{'at':dt.datetime.now(dt.timezone.utc).isoformat()})
    try:
        with smtplib.SMTP_SSL(config['host'],int(config.get('port',465)),context=ssl.create_default_context(),timeout=45) as server:
            server.login(config['username'],config['password'].replace(' ',''))
            server.send_message(message)
        save(marker.name,{'acceptedAt':dt.datetime.now(dt.timezone.utc).isoformat(),'recipient':recipient})
        pending.unlink()
    except Exception:
        # Retain pending marker rather than risk duplicate delivery.
        raise RuntimeError('SMTP delivery failed or outcome uncertain; inspect credentials and send state') from None
    return {'smtpAccepted':True}

def send_test_report(user_id):
    """Send a read-only preview to one approved report destination; separate delivery markers."""
    import uuid
    from report_visuals import render_report
    user=next((u for u in report_users() if int(u['userId'])==user_id), None)
    if not user:raise RuntimeError('Report account or destination is not approved')
    with ScopedApi(user['email'], report_user_id=user_id) as api:
        if int(api.user_id)!=user_id:raise RuntimeError('Report account identity mismatch')
        rows=api.transactions();categories=api.request('/categories')
        names={c['id']:c['name'] for c in categories}
        start,end=previous_week(dt.datetime.now(ZONE).date())
        report={'week':summarize(rows,start,end,names),
                'weekend':summarize(rows,end-dt.timedelta(days=3),end,names),
                'sync':{'complete':False,'warning':'Test report using currently available data; no fresh bank sync.'},
                'categoryStyles':{c['name']:{'color':c.get('color'),'icon':c.get('icon')} for c in categories}}
    current=next((u for u in report_users() if int(u['userId'])==user_id),None)
    if not current or current['email']!=user['email'] or current['recipient']!=user['recipient']:
        raise RuntimeError('Report approval or destination changed')
    with user_scope(user_id):
        return deliver(report_text(report),'TEST - MoneyMatter weekly report','test-'+uuid.uuid4().hex,
                       html=render_report(report),recipient=user['recipient'],recipient_verified=True)


def send():
    now=dt.datetime.now(ZONE)
    if now.weekday()!=1 or now.hour!=9:raise RuntimeError('Weekly mail is restricted to Tuesday 09:00-09:59 Eastern')
    start,_=previous_week(now.date());results={}
    from report_visuals import render_report
    for user in report_users():
        user_id=int(user['userId'])
        try:
            with user_scope(user_id):
                report=read('report-'+str(start)+'.json',None)
                age=(dt.datetime.now(dt.timezone.utc)-dt.datetime.fromisoformat(report['preparedAt']).replace(tzinfo=dt.timezone.utc)).total_seconds() if report else None
                # Preserve the original owner marker so a deploy/retry cannot resend a report
                # that the previous single-recipient job already accepted.
                key=str(start) if user_id == 1 else f'{user_id}-{start}'
                if not report or age>3600:
                    result=deliver('The weekly and Friday–Sunday report could not be prepared with recent data. No spending totals are being presented. Check MoneyMatter at https://moneymatter.raydendodd.com/dashboard and review bank synchronization. This notice replaces this week\'s report; no duplicate report will be sent automatically.', 'MoneyMatter spending report unavailable — '+str(start),key,recipient=user.get('recipient') or user['email'],recipient_verified=True)
                else:
                    result=deliver(report_text(report),'MoneyMatter weekly and weekend spending — '+str(start),key,html=render_report(report),recipient=user.get('recipient') or user['email'],recipient_verified=True)
                results[str(user_id)]={'email':user['email'],**result}
        except Exception as error:
            results[str(user_id)]={'email':user['email'],'error':str(error)}
    if any('error' in result for result in results.values()):raise RuntimeError(json.dumps(results))
    return results

def evaluate(api,start,end):
    rows=api.transactions();categories=api.request('/categories');names={c['id']:c['name'] for c in categories}
    test=[r for r in rows if start<=local_date(r)<end and spend(r) and not r.get('isPending') and not predicted_transfer(r)]
    predictor=model(rows,categories,cutoff=start,overrides=False)
    assert not set(predictor.training_ids)&{r['id'] for r in test}
    # Freeze predictions before reading reference labels or computing accuracy.
    predictions={r['id']:predictor.predict(feature(r)) for r in test}
    save('blind-predictions.json',predictions)
    unseen_model=model(rows,categories,cutoff=start,overrides=False,held_merchants={merchant(r) for r in test})
    unseen={r['id']:unseen_model.predict(feature(r)) for r in test}
    output=[]
    for row in sorted(test,key=lambda r:r['time']):
        prediction=predictions[row['id']];target=names.get(row.get('categoryId'),'Other')
        output.append({'Date':str(local_date(row)),'Merchant':row.get('note') or '', 'Amount USD':cents(row)/100,
            'Bank MCC':row.get('mcc') or '', 'Target label':target,'Predicted label':prediction['label'],
            'Match':prediction['label']==target,'Method':prediction['method'],'Model score':prediction['score'],
            'Auto eligible':prediction['automatic'],'Reason':prediction['reason'],
            'Unseen merchant prediction':unseen[row['id']]['label'],'Transaction ID':row['id']})
    matched=sum(r['Match'] for r in output);automatic=[r for r in output if r['Auto eligible']]
    summary={'start':str(start),'through':str(end-dt.timedelta(days=1)),'testRows':len(test),
        'trainingRows':len(predictor.training_ids),'matches':matched,'accuracy':matched/len(test) if test else None,
        'autoEligible':len(automatic),'autoMatches':sum(r['Match'] for r in automatic),
        'unseenMerchantMatches':sum(r['Unseen merchant prediction']==r['Target label'] for r in output),
        'abstentions':sum(r['Method']=='abstain' for r in output),'version':VERSION,
        'labelPolicy':'Saved reference labels; not independently adjudicated truth. Holdout labels, current payee defaults, post-cutoff corrections and overrides excluded from training.',
        'trainingIds':predictor.training_ids,'rows':output}
    save('evaluation.json',summary)
    with (STATE/'classification-validation.csv').open('w',newline='',encoding='utf-8-sig') as file:
        if output:
            writer=csv.DictWriter(file,fieldnames=output[0].keys());writer.writeheader()
            for row in output:
                writer.writerow({key: ("'"+value if isinstance(value,str) and value.startswith(('=','+','-','@')) else value) for key,value in row.items()})
    return {k:v for k,v in summary.items() if k not in ('rows','trainingIds')}

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('mode',choices=['classify','prepare','preview','send','evaluate','test-email','test-report'])
    parser.add_argument('--start',default='2026-11-09');parser.add_argument('--end',default='2026-11-16')
    parser.add_argument('--user-id',type=int)
    args=parser.parse_args()
    if args.mode=='test-report':
        if args.user_id is None:parser.error('test-report requires --user-id')
        result=send_test_report(args.user_id)
    elif args.mode=='send':result=send()
    elif args.mode=='test-email':result=deliver('MoneyMatter report delivery is configured. Weekly and Friday–Sunday spending reports will be sent Tuesdays at 9 AM Eastern. Classification runs locally on the Pi; no cloud AI service is used.','MoneyMatter reporting — delivery check','setup-2026-11-18')
    elif args.mode=='classify':result=classify_all()
    elif args.mode in ('prepare','preview'):result=prepare_all(refresh_banks=args.mode=='prepare')
    else:
        with Api() as api: result=evaluate(api,dt.date.fromisoformat(args.start),dt.date.fromisoformat(args.end))
    if args.mode in ('prepare', 'preview'):
        outcomes = list(result.values())
        print(json.dumps({
            'prepared': sum(row['prepared'] for row in outcomes),
            'failed': sum(not row['prepared'] for row in outcomes),
            'bankSyncIncomplete': sum(row.get('sync', {}).get('complete') is False for row in outcomes),
            'classificationIncomplete': sum(row.get('classificationComplete') is False for row in outcomes),
        }), flush=True)
        if any(not row['prepared'] for row in outcomes):
            raise SystemExit(1)
    else:
        print(json.dumps(result))
