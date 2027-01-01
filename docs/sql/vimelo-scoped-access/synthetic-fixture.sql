create role anon; create role authenticated; create role service_role bypassrls;
create schema auth;
create table auth.users(id uuid primary key);
create table public.projects(id uuid primary key,owner_id uuid references auth.users,slug text);
create table public.project_lifecycle(project_id uuid primary key references public.projects,state text);
create table public.omnira_organization_memberships(user_id uuid primary key references auth.users,role text,revoked_at timestamptz);
grant usage on schema auth to service_role; grant select on auth.users to service_role;
grant select,update on public.projects,public.omnira_organization_memberships to service_role;
grant select on public.project_lifecycle to service_role;
insert into auth.users values ('11111111-1111-4111-8111-111111111111'),('22222222-2222-4222-8222-222222222222');
insert into public.projects values ('bfe68a52-7ccf-4c8e-8304-2e0414b69e36','11111111-1111-4111-8111-111111111111','vimelo'), ('44444444-4444-4444-8444-444444444444','11111111-1111-4111-8111-111111111111','familje-stunden');
insert into public.omnira_organization_memberships values ('11111111-1111-4111-8111-111111111111','owner',null),('22222222-2222-4222-8222-222222222222','collaborator',null);
-- Fixture-only analogue of canonical lifecycle writer: project lock before row insertion.
create function public.fixture_lifecycle_change(p_project uuid,p_state text) returns void language plpgsql security definer set search_path='' as $$
begin
 perform 1 from public.projects where id=p_project for update;
 insert into public.project_lifecycle(project_id,state) values(p_project,p_state) on conflict(project_id) do update set state=excluded.state;
end$$;
revoke all on function public.fixture_lifecycle_change(uuid,text) from public,anon,authenticated;
grant execute on function public.fixture_lifecycle_change(uuid,text) to service_role;
\ir schema-proposal.sql

do $$declare t text; f regprocedure;begin foreach t in array array['vimelo_scope_members','vimelo_scope_invites','vimelo_scope_sessions','vimelo_scope_redeem_budget'] loop
 if has_table_privilege('authenticated','public.'||t,'SELECT') or has_table_privilege('anon','public.'||t,'SELECT') then raise exception 'table ACL';end if;
end loop;
foreach f in array array['public.vimelo_scope_issue(uuid,text,text,text)'::regprocedure,'public.vimelo_scope_redeem(text,text)'::regprocedure,'public.vimelo_scope_session(text)'::regprocedure,'public.vimelo_scope_revoke(uuid,uuid)'::regprocedure,'public.vimelo_scope_authorize_locked(text)'::regprocedure,'public.vimelo_scope_logout(text)'::regprocedure] loop
 if has_function_privilege('anon',f,'execute') or has_function_privilege('authenticated',f,'execute') then raise exception 'function ACL';end if;
end loop; end$$;
set role service_role;
do $$declare owner uuid:='11111111-1111-4111-8111-111111111111'; other uuid:='22222222-2222-4222-8222-222222222222'; proj uuid:='bfe68a52-7ccf-4c8e-8304-2e0414b69e36'; m uuid; r jsonb;begin
 r:=public.vimelo_scope_issue(other,'guest@example.test','Guest',repeat('a',64));if r->>'ok'<>'false' then raise exception 'nonowner';end if;
 r:=public.vimelo_scope_issue(owner,'guest@example.test','Guest',repeat('a',64)); if r->>'ok'<>'true' then raise exception 'issue %',r;end if;m:=(r->>'memberId')::uuid;
 r:=public.vimelo_scope_issue(owner,'different@example.test','Different',repeat('b',64));if r->>'ok'<>'false' then raise exception 'second seat';end if;
 r:=public.vimelo_scope_redeem(repeat('z',64),repeat('1',64));if r->>'ok'<>'false' then raise exception 'malformed';end if;
 r:=public.vimelo_scope_redeem(repeat('e',64),repeat('1',64));if r->>'ok'<>'false' then raise exception 'wrong token';end if;
 r:=public.vimelo_scope_redeem(repeat('a',64),repeat('1',64));if r->>'ok'<>'true' then raise exception 'redeem %',r;end if;
 r:=public.vimelo_scope_redeem(repeat('a',64),repeat('2',64));if r->>'ok'<>'false' then raise exception 'replay';end if;
 r:=public.vimelo_scope_session(repeat('1',64));if r->>'projectId'<>proj::text or r->>'memberId'<>m::text or r->>'ownerId'<>owner::text then raise exception 'scope %',r;end if;
 if public.vimelo_scope_session(repeat('1',64))->>'ok'<>'true' then raise exception 'refresh';end if;
 if public.vimelo_scope_session(repeat('2',64))->>'ok'<>'false' then raise exception 'wrong session';end if;
 if public.vimelo_scope_revoke(other,m)->>'ok'<>'false' then raise exception 'nonowner revoke';end if;
 perform public.fixture_lifecycle_change(proj,'archived');
 if public.vimelo_scope_session(repeat('1',64))->>'ok'<>'false' then raise exception 'archived project';end if;
 perform public.fixture_lifecycle_change(proj,'active');
 r:=public.vimelo_scope_issue(owner,'guest@example.test','Guest',repeat('b',64)); if r->>'memberId'<>m::text then raise exception 'reissue';end if;
 if public.vimelo_scope_session(repeat('1',64))->>'ok'<>'false' then raise exception 'old session active';end if;
 update public.vimelo_scope_invites set expires_at=clock_timestamp()-interval '1 minute' where digest=repeat('b',64);
 if public.vimelo_scope_redeem(repeat('b',64),repeat('2',64))->>'ok'<>'false' then raise exception 'expired link';end if;
 r:=public.vimelo_scope_issue(owner,'guest@example.test','Guest',repeat('c',64));
 if public.vimelo_scope_redeem(repeat('c',64),repeat('3',64))->>'ok'<>'true' then raise exception 'new redemption';end if;
 for i in 1..61 loop r:=public.vimelo_scope_session(repeat('3',64)); end loop;
 if r->>'rateLimited'<>'true' then raise exception 'session rate limit';end if;
 perform public.vimelo_scope_logout(repeat('3',64)); if public.vimelo_scope_session(repeat('3',64))->>'ok'<>'false' then raise exception 'logout';end if;
 r:=public.vimelo_scope_issue(owner,'guest@example.test','Guest',repeat('d',64));
 if public.vimelo_scope_redeem(repeat('d',64),repeat('4',64))->>'ok'<>'true' then raise exception 'final redemption';end if;
 if public.vimelo_scope_revoke(owner,m)->>'ok'<>'true' or public.vimelo_scope_session(repeat('4',64))->>'ok'<>'false' then raise exception 'revoke';end if;
 for i in 1..61 loop r:=public.vimelo_scope_redeem(repeat('e',64),repeat('5',64)); end loop;
 if r->>'rateLimited'<>'true' then raise exception 'redeem rate';end if;
end$$;
reset role;
do $$begin if (select count(*) from auth.users)<>2 or (select count(*) from public.omnira_organization_memberships)<>2 then raise exception 'no new global accounts';end if;end$$;
select 'synthetic ACL lifecycle assertions passed' as result;
