\set ON_ERROR_STOP on
create role anon;
create role authenticated;
create role service_role bypassrls;
create schema auth;
create table auth.users(id uuid primary key);
create table public.projects(id uuid primary key,owner_id uuid references auth.users(id));
create table public.agents(id uuid primary key,project_id uuid references public.projects(id));
grant usage on schema public to anon,authenticated,service_role;
alter default privileges in schema public grant all on tables to anon,authenticated,service_role;
\i /migration.sql
insert into auth.users values ('10000000-0000-4000-8000-000000000001'),('10000000-0000-4000-8000-000000000002');
insert into public.projects values ('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001'),('20000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000002');
insert into public.agents values ('30000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001'),('30000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000002');
do $$begin
 if exists(select 1 from public.agent_studio_responsibilities) then raise exception 'not empty';end if;
 if not exists(select 1 from pg_class where oid='public.agent_studio_responsibilities'::regclass and relrowsecurity and relforcerowsecurity) then raise exception 'RLS missing';end if;
 if exists(select 1 from pg_policies where tablename='agent_studio_responsibilities') then raise exception 'unexpected policy';end if;
 if exists(select 1 from unnest(array['anon','authenticated']) r where has_table_privilege(r,'public.agent_studio_responsibilities','SELECT,INSERT,UPDATE,DELETE,TRUNCATE')) then raise exception 'client grant';end if;
 if not has_column_privilege('service_role','public.agent_studio_responsibilities','id','SELECT') or has_column_privilege('service_role','public.agent_studio_responsibilities','private_source_refs','SELECT') or has_table_privilege('service_role','public.agent_studio_responsibilities','INSERT,UPDATE,DELETE,TRUNCATE') then raise exception 'service boundary';end if;
 if exists(select 1 from unnest(array['anon','authenticated','service_role']) r where has_function_privilege(r,'public.agent_studio_responsibility_scope_guard()','EXECUTE')) then raise exception 'trigger execute';end if;
end$$;
insert into public.agent_studio_responsibilities(id,owner_id,project_id,native_agent_id,role_key,role_label,responsibility,evidence,private_source_refs,reviewed_at)
values ('40000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001','fixture','Reviewed fixture','Existing responsibility','[{"kind":"external"}]',array['fixture-reference'],now());
do $$begin
 begin update public.agent_studio_responsibilities set owner_id='10000000-0000-4000-8000-000000000002';raise exception 'immutable update allowed';exception when insufficient_privilege then null;end;
 begin update public.agent_studio_responsibilities set project_id='20000000-0000-4000-8000-000000000002';raise exception 'cross-owner project allowed';exception when insufficient_privilege then null;end;
 begin update public.agent_studio_responsibilities set native_agent_id='30000000-0000-4000-8000-000000000002';raise exception 'cross-project agent allowed';exception when insufficient_privilege then null;end;
end$$;
set role service_role;
select count(id)=1 as service_read from public.agent_studio_responsibilities;
do $$begin begin perform private_source_refs from public.agent_studio_responsibilities;raise exception 'private ref read allowed';exception when insufficient_privilege then null;end;end$$;
do $$begin begin update public.agent_studio_responsibilities set role_label='unauthorized';raise exception 'service write allowed';exception when insufficient_privilege then null;end;end$$;
reset role;
select 'PASS isolated empty migration, RLS/FORCE, grants, owner/project/agent checks and read-only service role' as receipt;
