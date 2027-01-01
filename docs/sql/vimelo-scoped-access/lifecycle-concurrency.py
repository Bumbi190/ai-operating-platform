"""Absent-lifecycle regression at actual privilege shape, local synthetic container only."""
import subprocess,time
from concurrent.futures import ThreadPoolExecutor
NAME='vimelo-rodde-combined-fixture-0101'
P='bfe68a52-7ccf-4c8e-8304-2e0414b69e36'
O='11111111-1111-4111-8111-111111111111'
def sql(q):
    r=subprocess.run(['docker','exec',NAME,'psql','-U','postgres','-qAt','-v','ON_ERROR_STOP=1','-c',q],capture_output=True,text=True,check=True)
    return r.stdout.strip()
def role(q):return sql('set role service_role;'+q)
assert sql("select has_table_privilege('service_role','public.project_lifecycle','SELECT') and not has_table_privilege('service_role','public.project_lifecycle','UPDATE');")=='t'
sql(f"delete from public.project_lifecycle where project_id='{P}';")
m=role(f"select public.vimelo_scope_issue('{O}','archive-fixture@example.test','Archive Fixture',repeat('7',64))->>'memberId';")
assert m
assert role("select public.vimelo_scope_redeem(repeat('7',64),repeat('7',64))->>'ok';")=='true'
read="select public.vimelo_scope_weekly_read(repeat('7',64))->>'ok';"
assert role(read)=='true'
def started():
    for _ in range(25):
        if sql("select exists(select 1 from pg_stat_activity where query like '%phase-sleep%' and wait_event='PgSleep')")=='t':return
        time.sleep(.1)
    raise AssertionError('first transaction did not reach phase sleep')
def reset():
    sql(f"delete from public.project_lifecycle where project_id='{P}';")
    assert role(read)=='true'
for mode in ['canonical','direct-fk']:
    writer=f"select public.fixture_lifecycle_change('{P}','archived');" if mode=='canonical' else f"insert into public.project_lifecycle(project_id,state) values('{P}','archived');"
    prefix='set role service_role;' if mode=='canonical' else ''
    reset()
    # Writer gets project/FK lock first. Authorization must wait then see archived.
    with ThreadPoolExecutor(max_workers=2) as ex:
        first=ex.submit(sql,f"begin;{prefix}{writer}select pg_sleep(2) /*phase-sleep*/;commit;")
        started();start=time.monotonic();second=ex.submit(role,read)
        first.result();assert second.result()=='false',(mode,'writer-first')
        assert time.monotonic()-start>.25,(mode,'writer-first did not block')
    reset()
    # Guest gets project FOR UPDATE first, then writer must wait. Guest action
    # already authorized is allowed to commit; all following actions are denied.
    with ThreadPoolExecutor(max_workers=2) as ex:
        first=ex.submit(sql,f"begin;set role service_role;{read}select pg_sleep(2) /*phase-sleep*/;commit;")
        started();start=time.monotonic();second=ex.submit(sql,prefix+writer)
        assert 'true' in first.result()
        second.result();assert time.monotonic()-start>.25,(mode,'guest-first did not block')
    assert role(read)=='false',(mode,'post archive')
    print(mode, 'absent row: insertion-first and guest-first passed')
reset()
# Snapshot isolation must not allow stale absence after lock wait.
assert sql("begin isolation level repeatable read;set role service_role;select public.vimelo_scope_weekly_read(repeat('7',64))->>'ok';commit;")=='false'
assert role(f"select public.vimelo_scope_revoke('{O}','{m}')->>'ok';")=='true'
print('Read committed requirement, lifecycle SELECT-only and scope revocation passed')
