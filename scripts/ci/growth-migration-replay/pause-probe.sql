begin;
insert into auth.users(id,email) values ('10000000-0000-4000-8000-000000000001','fixture@example.invalid');
insert into public.projects(id,owner_id,name,slug) values
 ('10000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001','Probe A','growth-probe-a'),
 ('10000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000001','Probe B','growth-probe-b');
do $check$
declare target constant uuid := '10000000-0000-4000-8000-000000000002';
        other constant uuid := '10000000-0000-4000-8000-000000000003';
        absent constant uuid := '10000000-0000-4000-8000-000000000004';
        timestamp_before constant timestamptz := '2026-01-01 00:00:00+00';
        changed integer;
begin
  set local role service_role;
  changed := public.set_project_execution_paused(target,true,'fixture-first');
  reset role;
  if changed is distinct from 1
  then raise exception 'pause did not report one modified row'; end if;
  if not exists(select 1 from public.projects where id=target and execution_paused and paused_at is not null and paused_reason='fixture-first')
  then raise exception 'pause state was not recorded (paused=%, reason=%, timestamp recorded=%)',
    (select execution_paused from public.projects where id=target),
    (select paused_reason from public.projects where id=target),
    (select paused_at is not null from public.projects where id=target); end if;
  update public.projects set paused_at=timestamp_before where id=target;
  set local role service_role;
  changed := public.set_project_execution_paused(target,true,'fixture-second');
  reset role;
  if changed is distinct from 1
  then raise exception 'repeat pause did not report one modified row'; end if;
  if not exists(select 1 from public.projects where id=target and execution_paused and paused_at=timestamp_before and paused_reason='fixture-second')
  then raise exception 'repeat pause changed the original timestamp'; end if;
  set local role service_role;
  changed := public.set_project_execution_paused(absent,true,'fixture-no-target');
  reset role;
  if changed is distinct from 0
  then raise exception 'absent project should report zero modified rows'; end if;
  if exists(select 1 from public.projects where id=other and (execution_paused or paused_at is not null or paused_reason is not null))
  then raise exception 'pause altered an unrelated project'; end if;
  set local role service_role;
  changed := public.set_project_execution_paused(target,false);
  reset role;
  if changed is distinct from 1
  then raise exception 'resume did not report one modified row'; end if;
  if not exists(select 1 from public.projects where id=target and not execution_paused and paused_at is null and paused_reason is null)
  then raise exception 'resume did not clear pause state'; end if;
end
$check$;
rollback;