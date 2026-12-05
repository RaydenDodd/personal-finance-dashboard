"""Scheduled access using short-lived native sessions; no user password is saved.
Verified user identities come from the application database; report recipients
are separately gated by each user's settings. Sessions expire in 15 minutes and
are removed after each run.
"""
import base64,datetime as dt,hashlib,hmac,json,secrets,subprocess,urllib.parse,uuid
from report_authorization import eligible, load_approvals
def sql(statement):
 return subprocess.check_output(['docker','exec','personal-finance-dashboard-db-1','psql','-U','finance','-d','finance','-At','-v','ON_ERROR_STOP=1','-c',statement],text=True,timeout=15).strip()
def literal(value):return "'"+str(value).replace("'","''")+"'"
def find_classifier_user(email):
 rows=sql('SELECT u.id FROM "Users" u JOIN ba_user b ON b.id=u."authUserId" WHERE lower(b.email)='+literal(email.casefold()))
 return int(rows) if rows else None
def registered_users():
 rows=sql('SELECT COALESCE(json_agg(json_build_object(\'userId\',u.id,\'email\',b.email)),\'[]\') FROM "Users" u JOIN ba_user b ON b.id=u."authUserId" WHERE b."emailVerified"=true AND b.email IS NOT NULL')
 return json.loads(rows)
def report_candidates():
 rows=sql('SELECT COALESCE(json_agg(json_build_object(\'userId\',u.id,\'email\',b.email,\'emailVerified\',b."emailVerified",\'recipient\',COALESCE(NULLIF(s.settings->>\'weeklyTransactionEmailRecipient\',\'\'),b.email)) ORDER BY u.id),\'[]\') FROM "Users" u JOIN ba_user b ON b.id=u."authUserId" LEFT JOIN "UserSettings" s ON s."userId"=u.id WHERE b.email IS NOT NULL AND COALESCE((s.settings->>\'weeklyTransactionEmail\')::boolean,true)=true')
 return json.loads(rows)
def report_users():
 approvals=load_approvals()
 return [user for user in report_candidates() if eligible(user, approvals)]
def create_session(email, report_user_id=None):
 if report_user_id is None:
  condition=' AND b."emailVerified"=true'
 else:
  allowed=any(int(u['userId'])==int(report_user_id) and u['email'].casefold()==email.casefold() for u in report_users())
  if not allowed:raise ValueError('Report account or destination is not approved')
  condition=' AND u.id='+str(int(report_user_id))
 row=sql('SELECT json_build_object(\'authId\',b.id,\'userId\',u.id)::text FROM ba_user b JOIN "Users" u ON u."authUserId"=b.id WHERE lower(b.email)='+literal(email.lower())+condition)
 if not row:raise ValueError('User has not registered')
 user=json.loads(row);token=secrets.token_urlsafe(32);session=str(uuid.uuid4())
 secret=subprocess.check_output(['docker','exec','personal-finance-dashboard-backend-1','printenv','BETTER_AUTH_SECRET'],text=True,timeout=10).strip()
 prefix=subprocess.check_output(['docker','exec','personal-finance-dashboard-backend-1','sh','-c','printf %s "${BETTER_AUTH_COOKIE_PREFIX:-bt_auth}"'],text=True,timeout=10).strip()
 sql('INSERT INTO ba_session (id,"userId",token,"expiresAt","ipAddress","userAgent","createdAt","updatedAt") VALUES ('+','.join([literal(session),literal(user['authId']),literal(token),"NOW()+INTERVAL '15 minutes'",literal('127.0.0.1'),literal('MoneyMatter root-scheduled local classifier'), 'NOW()','NOW()'])+')')
 signed=token+'.'+base64.b64encode(hmac.new(secret.encode(),token.encode(),hashlib.sha256).digest()).decode()
 return user['userId'],session,prefix+'.session_token='+urllib.parse.quote(signed,safe='')
def remove_session(session):sql('DELETE FROM ba_session WHERE id='+literal(session))
