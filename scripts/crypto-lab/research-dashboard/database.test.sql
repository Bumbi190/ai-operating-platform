\set ON_ERROR_STOP on
create role anon;
create role authenticated;
create role service_role bypassrls;
create schema auth;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('app.test_uid',true),'')::uuid $$;
grant usage on schema auth to authenticated;
grant execute on function auth.uid() to authenticated;
insert into auth.users values ('11111111-1111-4111-8111-111111111111'),('22222222-2222-4222-8222-222222222222');
\i /test/migration.sql
insert into public.crypto_research_devices(owner_id,token_sha256) values ('11111111-1111-4111-8111-111111111111',repeat('a',64)),('22222222-2222-4222-8222-222222222222',repeat('b',64));
set role service_role;
do $$
declare t timestamptz:=now()-interval '10 minutes'; p jsonb;
begin
 p:=jsonb_build_object('schemaVersion',1,'mode','PAPER_ONLY','phase','INTERIM_OOS','asOf',t,'profitabilityVerified',false,'formalForwardClosed',0,'stale',false);
 if not public.crypto_research_accept_snapshot(repeat('a',64),t,p) then raise exception 'first upload'; end if;
 if not public.crypto_research_accept_snapshot(repeat('a',64),t,p) then raise exception 'identical retry'; end if;
 if public.crypto_research_accept_snapshot(repeat('a',64),t,p||jsonb_build_object('extra',true)) then raise exception 'conflicting retry'; end if;
 if public.crypto_research_accept_snapshot(repeat('a',64),t-interval '1 minute',p||jsonb_build_object('asOf',t-interval '1 minute')) then raise exception 'older upload'; end if;
 if public.crypto_research_accept_snapshot(repeat('c',64),t,p) then raise exception 'unknown token'; end if;
 if public.crypto_research_accept_snapshot(repeat('b',64),t,p||jsonb_build_object('mode','LIVE')) then raise exception 'LIVE'; end if;
 if not public.crypto_research_accept_snapshot(repeat('b',64),t,p) then raise exception 'second owner'; end if;
end $$;
reset role;
set role authenticated;
select set_config('app.test_uid','11111111-1111-4111-8111-111111111111',false);
do $$ begin
 if (select count(*) from public.crypto_research_snapshots)<>1 then raise exception 'owner isolation'; end if;
 if exists(select from public.crypto_research_snapshots where owner_id='22222222-2222-4222-8222-222222222222') then raise exception 'foreign row'; end if;
 if has_table_privilege('authenticated','public.crypto_research_snapshots','INSERT') then raise exception 'user write'; end if;
 if has_function_privilege('authenticated','public.crypto_research_accept_snapshot(text,timestamptz,jsonb)','EXECUTE') then raise exception 'user rpc'; end if;
 if has_table_privilege('authenticated','public.crypto_research_devices','SELECT') then raise exception 'token hash read'; end if;
end $$;
reset role;
do $$ begin
 if has_table_privilege('anon','public.crypto_research_snapshots','SELECT') then raise exception 'anon read'; end if;
end $$;
select 'database isolation and retry checks passed' as result;
