"""Consume per-user notifications. Reports and email remain owner-only."""
import json,subprocess
from operations import classifier_accounts,classifier_session,classify,user_scope

def redis(*args):
    return subprocess.check_output(['docker','exec','personal-finance-dashboard-redis-1','redis-cli',*args],text=True,timeout=20).strip()

def main():
    for user_id, email, session in classifier_accounts():
        key='finance:local-categorization:pending:'+str(user_id);generation=redis('GET',key)
        if not generation:continue
        with classifier_session(email, session) as api:
            status=api.request('/bank-data-providers/sync/status')
            if any(row.get('status') in ('syncing','queued') for row in status.get('accounts',[])):continue
            with user_scope(user_id): result=classify(api)
        redis('EVAL',"if redis.call('GET',KEYS[1])==ARGV[1] then return redis.call('DEL',KEYS[1]) else return 0 end",'1',key,generation)
        print(json.dumps({'userId':user_id,'postSyncCategorization':result}))
if __name__=='__main__':main()
