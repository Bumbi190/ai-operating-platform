begin;
create table public.vimelo_scope_members (
 id uuid primary key default gen_random_uuid(), project_id uuid not null references public.projects(id),
 owner_id uuid not null references auth.users(id), email text not null check(length(email) between 3 and 254 and email=lower(trim(email))),
 display_name text not null check(length(display_name) between 1 and 40), created_at timestamptz not null default clock_timestamp(), revoked_at timestamptz
);
create unique index vimelo_scope_one_seat on public.vimelo_scope_members(project_id) where revoked_at is null;
create table public.vimelo_scope_invites (
 digest text primary key check(digest ~ '^[0-9a-f]{64}$'), member_id uuid not null references public.vimelo_scope_members(id),
 created_at timestamptz not null default clock_timestamp(), expires_at timestamptz not null, consumed_at timestamptz, revoked_at timestamptz
);
create table public.vimelo_scope_sessions (
 digest text primary key check(digest ~ '^[0-9a-f]{64}$'), member_id uuid not null references public.vimelo_scope_members(id),
 created_at timestamptz not null default clock_timestamp(), expires_at timestamptz not null, revoked_at timestamptz, minute_bucket timestamptz, attempts integer not null default 0
);
create table public.vimelo_scope_redeem_budget(singleton boolean primary key check(singleton), minute_bucket timestamptz not null, attempts integer not null);
do $$declare t text; begin foreach t in array array['vimelo_scope_members','vimelo_scope_invites','vimelo_scope_sessions','vimelo_scope_redeem_budget'] loop
 execute format('alter table public.%I enable row level security',t); execute format('alter table public.%I force row level security',t);
 execute format('revoke all on public.%I from public, anon, authenticated, service_role',t);
 execute format('grant select,insert,update on public.%I to service_role',t);
end loop; end$$;
create function public.vimelo_scope_owner_valid(p_owner uuid) returns boolean language sql stable security invoker set search_path='' as $$
 select exists(select 1 from public.omnira_organization_memberships where user_id=p_owner and role='owner' and revoked_at is null)
$$;
create function public.vimelo_scope_project_valid(p_project uuid,p_owner uuid) returns boolean language sql stable security invoker set search_path='' as $$
 select public.vimelo_scope_owner_valid(p_owner) and exists(select 1 from public.projects where id=p_project and id='bfe68a52-7ccf-4c8e-8304-2e0414b69e36' and owner_id=p_owner and slug='vimelo')
 and not exists(select 1 from public.project_lifecycle where project_id=p_project and state<>'active')
$$;
create function public.vimelo_scope_issue(p_owner uuid,p_email text,p_display_name text,p_invite_hash text) returns jsonb language plpgsql security invoker set search_path='' as $$
declare v_project uuid; v_member public.vimelo_scope_members%rowtype; v_now timestamptz; v_exp timestamptz;
begin
 if current_setting('transaction_isolation')<>'read committed' then return '{"ok":false}';end if;
 if not public.vimelo_scope_owner_valid(p_owner) or p_invite_hash !~ '^[0-9a-f]{64}$' or p_email<>lower(trim(p_email)) or length(p_email)>254 or p_email!~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' or length(trim(p_display_name)) not between 1 and 40 then return '{"ok":false}'; end if;
 select id into strict v_project from public.projects where id='bfe68a52-7ccf-4c8e-8304-2e0414b69e36' and owner_id=p_owner and slug='vimelo' for update;
 perform 1 from public.omnira_organization_memberships where user_id=p_owner and role='owner' and revoked_at is null for share;

 if not public.vimelo_scope_project_valid(v_project,p_owner) then return '{"ok":false}'; end if;
 select * into v_member from public.vimelo_scope_members where project_id=v_project and revoked_at is null for update;
 if found and (v_member.email<>p_email or v_member.owner_id<>p_owner) then return '{"ok":false}'; end if;
 v_now:=clock_timestamp(); v_exp:=v_now+interval '24 hours';
 if v_member.id is null then insert into public.vimelo_scope_members(project_id,owner_id,email,display_name) values(v_project,p_owner,p_email,trim(p_display_name)) returning * into v_member;
 else update public.vimelo_scope_members set display_name=trim(p_display_name) where id=v_member.id; end if;
 update public.vimelo_scope_invites set revoked_at=v_now where member_id=v_member.id and revoked_at is null;
 update public.vimelo_scope_sessions set revoked_at=v_now where member_id=v_member.id and revoked_at is null;
 insert into public.vimelo_scope_invites(digest,member_id,expires_at) values(p_invite_hash,v_member.id,v_exp);
 return jsonb_build_object('ok',true,'memberId',v_member.id,'expiresAt',v_exp);
exception when no_data_found or too_many_rows then return '{"ok":false}';
end$$;
create function public.vimelo_scope_redeem(p_invite_hash text,p_session_hash text) returns jsonb language plpgsql security invoker set search_path='' as $$
declare v_member public.vimelo_scope_members%rowtype; v_invite public.vimelo_scope_invites%rowtype; v_project uuid; v_member_id uuid; v_now timestamptz; v_exp timestamptz; v_count integer; v_bucket timestamptz;
begin
 if current_setting('transaction_isolation')<>'read committed' then return '{"ok":false}';end if;
 if p_invite_hash !~ '^[0-9a-f]{64}$' or p_session_hash !~ '^[0-9a-f]{64}$' then return '{"ok":false}'; end if;
 v_bucket:=date_trunc('minute',clock_timestamp());
 insert into public.vimelo_scope_redeem_budget(singleton,minute_bucket,attempts) values(true,v_bucket,1)
 on conflict(singleton) do update set attempts=case when vimelo_scope_redeem_budget.minute_bucket=excluded.minute_bucket then least(vimelo_scope_redeem_budget.attempts+1,61) else 1 end,minute_bucket=excluded.minute_bucket returning attempts into v_count;
 if v_count>60 then return '{"ok":false,"rateLimited":true}'; end if;
 select m.project_id,m.id into v_project,v_member_id from public.vimelo_scope_members m join public.vimelo_scope_invites i on i.member_id=m.id where i.digest=p_invite_hash;
 if not found then return '{"ok":false}'; end if;
 perform 1 from public.projects where id=v_project for update;
 select * into v_member from public.vimelo_scope_members where id=v_member_id for update;
 perform 1 from public.omnira_organization_memberships where user_id=v_member.owner_id and role='owner' and revoked_at is null for share;

 select * into v_invite from public.vimelo_scope_invites where digest=p_invite_hash and member_id=v_member_id for update;
 v_now:=clock_timestamp();
 if not found or v_invite.revoked_at is not null or v_invite.consumed_at is not null or v_invite.expires_at<=v_now or v_member.revoked_at is not null or not public.vimelo_scope_project_valid(v_project,v_member.owner_id) then return '{"ok":false}'; end if;
 v_exp:=v_now+interval '7 days';
 insert into public.vimelo_scope_sessions(digest,member_id,expires_at) values(p_session_hash,v_member.id,v_exp);
 update public.vimelo_scope_invites set consumed_at=v_now where digest=p_invite_hash;
 return jsonb_build_object('ok',true,'expiresAt',v_exp);
end$$;
create function public.vimelo_scope_authorize_locked(p_session_hash text) returns jsonb language plpgsql security invoker set search_path='' as $$
declare v_member public.vimelo_scope_members%rowtype; v_session public.vimelo_scope_sessions%rowtype; v_member_id uuid; v_project uuid; v_now timestamptz; v_bucket timestamptz; v_count integer;
begin
 if current_setting('transaction_isolation')<>'read committed' then return '{"ok":false}';end if;
 if p_session_hash !~ '^[0-9a-f]{64}$' then return '{"ok":false}'; end if;
 select m.project_id,m.id into v_project,v_member_id from public.vimelo_scope_members m join public.vimelo_scope_sessions s on s.member_id=m.id where s.digest=p_session_hash;
 if not found then return '{"ok":false}'; end if;
 perform 1 from public.projects where id=v_project for update;
 select * into v_member from public.vimelo_scope_members where id=v_member_id for update;
 perform 1 from public.omnira_organization_memberships where user_id=v_member.owner_id and role='owner' and revoked_at is null for share;

 select * into v_session from public.vimelo_scope_sessions where digest=p_session_hash and member_id=v_member_id for update;
 v_now:=clock_timestamp(); v_bucket:=date_trunc('minute',v_now);
 if not found or v_session.revoked_at is not null or v_session.expires_at<=v_now or v_member.revoked_at is not null or not public.vimelo_scope_project_valid(v_project,v_member.owner_id) then return '{"ok":false}'; end if;
 update public.vimelo_scope_sessions set minute_bucket=v_bucket,attempts=case when minute_bucket=v_bucket then least(attempts+1,61) else 1 end where digest=p_session_hash returning attempts into v_count;
 if v_count>60 then return '{"ok":false,"rateLimited":true}'; end if;
 return jsonb_build_object('ok',true,'memberId',v_member.id,'ownerId',v_member.owner_id,'projectId',v_project,'displayName',v_member.display_name,'expiresAt',v_session.expires_at);
end$$;
create function public.vimelo_scope_session(p_session_hash text) returns jsonb language sql security invoker set search_path='' as $$select public.vimelo_scope_authorize_locked(p_session_hash)$$;
create function public.vimelo_scope_logout(p_session_hash text) returns jsonb language plpgsql security invoker set search_path='' as $$
begin update public.vimelo_scope_sessions set revoked_at=clock_timestamp() where digest=p_session_hash and revoked_at is null; return '{"ok":true}'; end$$;
create function public.vimelo_scope_revoke(p_owner uuid,p_member_id uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare v_project uuid; v_now timestamptz;
begin
 if not public.vimelo_scope_owner_valid(p_owner) then return '{"ok":false}'; end if;
 select p.id into v_project from public.projects p join public.vimelo_scope_members m on m.project_id=p.id where m.id=p_member_id and m.owner_id=p_owner and p.owner_id=p_owner and p.id='bfe68a52-7ccf-4c8e-8304-2e0414b69e36' and p.slug='vimelo' for update of p;
 if not found then return '{"ok":false}'; end if;
 perform 1 from public.vimelo_scope_members where id=p_member_id and owner_id=p_owner for update;
 v_now:=clock_timestamp();
 update public.vimelo_scope_members set revoked_at=coalesce(revoked_at,v_now) where id=p_member_id;
 update public.vimelo_scope_invites set revoked_at=coalesce(revoked_at,v_now) where member_id=p_member_id;
 update public.vimelo_scope_sessions set revoked_at=coalesce(revoked_at,v_now) where member_id=p_member_id;
 return '{"ok":true}';
end$$;
do $$declare f regprocedure;begin foreach f in array array[
 'public.vimelo_scope_owner_valid(uuid)'::regprocedure,'public.vimelo_scope_project_valid(uuid,uuid)'::regprocedure,
 'public.vimelo_scope_issue(uuid,text,text,text)'::regprocedure,'public.vimelo_scope_redeem(text,text)'::regprocedure,
 'public.vimelo_scope_authorize_locked(text)'::regprocedure,'public.vimelo_scope_session(text)'::regprocedure,
 'public.vimelo_scope_logout(text)'::regprocedure,'public.vimelo_scope_revoke(uuid,uuid)'::regprocedure] loop
 execute format('revoke all on function %s from public,anon,authenticated',f); execute format('grant execute on function %s to service_role',f);
end loop; end$$;
commit;