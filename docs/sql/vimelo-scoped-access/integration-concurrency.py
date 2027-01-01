"""Local synthetic Postgres container only. Never production."""
from concurrent.futures import ThreadPoolExecutor
import subprocess, time
NAME='vimelo-rodde-combined-fixture-0101'
def sql(q):
    r=subprocess.run(['docker','exec',NAME,'psql','-U','postgres','-qAt','-v','ON_ERROR_STOP=1','-c',q],capture_output=True,text=True,check=True)
    return r.stdout.strip()
def role(q):return sql('set role service_role;'+q)
o='11111111-1111-4111-8111-111111111111'
p='bfe68a52-7ccf-4c8e-8304-2e0414b69e36'
m=role(f"select public.vimelo_scope_issue('{o}','concurrent@example.test','Concurrent',repeat('0',64))->>'memberId';")


with ThreadPoolExecutor(max_workers=2) as ex:
    result=list(ex.map(lambda d:role(f"select public.vimelo_scope_redeem(repeat('0',64),repeat('{d}',64))->>'ok';"),['8','9']))
assert sorted(result)==['false','true'],result
winner=['8','9'][result.index('true')]
lead=role(f"select id from public.vimelo_weekly_leads where project_id='{p}' order by slot limit 1;")
# A transaction authorized before revoke holds a lock. Revoke must wait and afterwards
# no new read/write can pass. The worklist version is captured in that transaction.
with ThreadPoolExecutor(max_workers=2) as ex:
    q1=f"begin; set role service_role; select public.vimelo_scope_weekly_progress(repeat('{winner}',64),'{lead}',4,'waiting','Fiktivt parallellt steg','','owner')->>'status'; select pg_sleep(2); commit;"
    first=ex.submit(sql,q1)
    # Lock acquisition probe confirms the project row is currently shared-locked by write.
    for _ in range(20):
        if sql(f"select exists(select 1 from pg_stat_activity where query like '%pg_sleep(2)%' and wait_event='PgSleep')")=='t':
            break
        time.sleep(.1)
    else: raise AssertionError('writer did not acquire transaction lock')
    start=time.monotonic()
    revoked=ex.submit(role,f"select public.vimelo_scope_revoke('{o}','{m}')->>'ok';")
    assert 'saved' in first.result()
    assert revoked.result()=='true'
    elapsed=time.monotonic()-start
assert elapsed>.25,elapsed
assert role(f"select public.vimelo_scope_weekly_review(repeat('{winner}',64),'{lead}',false,5)->>'ok';")=='false'
assert role(f"select public.vimelo_scope_weekly_read(repeat('{winner}',64))->>'ok';")=='false'
print('Concurrent one-use redemption and transaction/revoke serialization passed')
