begin;
-- Apply after the two proposal schemas in one reviewed migration gate.
alter table public.vimelo_weekly_leads add column assigned_member_id uuid references public.vimelo_scope_members(id),
 add constraint vimelo_assignment_exact check(assigned_user_id is null or assigned_member_id is null);
alter table public.vimelo_weekly_lead_events alter column actor_user_id drop not null,
 add column actor_member_id uuid references public.vimelo_scope_members(id),
 add column assigned_member_id uuid references public.vimelo_scope_members(id),
 add constraint vimelo_actor_exact check((actor_user_id is null)<>(actor_member_id is null)),
 add constraint vimelo_event_assignment_exact check(assigned_user_id is null or assigned_member_id is null);
grant update(assigned_member_id) on public.vimelo_weekly_leads to service_role;
alter table public.vimelo_weekly_leads force row level security;
alter table public.vimelo_weekly_lead_events force row level security;
create function public.vimelo_weekly_active_member(p_project uuid,p_owner uuid) returns uuid language sql stable security invoker set search_path='' as $$
 select id from public.vimelo_scope_members where project_id=p_project and owner_id=p_owner and revoked_at is null
$$;
create function public.vimelo_scope_weekly_read(p_session_hash text) returns jsonb language plpgsql security invoker set search_path='' as $$
declare s jsonb;
begin
 s:=public.vimelo_scope_authorize_locked(p_session_hash);
 if s->>'ok'<>'true' then return s;end if;
 return jsonb_build_object('ok',true,'view',public.vimelo_weekly_leads_read((s->>'projectId')::uuid,(s->>'ownerId')::uuid));
end$$;
create function public.vimelo_scope_weekly_events(p_session_hash text,p_id uuid,p_before int) returns jsonb language plpgsql security invoker set search_path='' as $$
declare s jsonb; h jsonb;
begin
 s:=public.vimelo_scope_authorize_locked(p_session_hash);
 if s->>'ok'<>'true' then return s;end if;
 h:=public.vimelo_weekly_lead_events_read((s->>'projectId')::uuid,(s->>'ownerId')::uuid,p_id,p_before);
 if h is null then return '{"ok":false}';end if;
 return jsonb_build_object('ok',true,'history',h);
end$$;
create function public.vimelo_scope_weekly_review(p_session_hash text,p_id uuid,p_reviewed boolean,p_expected int) returns jsonb language plpgsql security invoker set search_path='' as $$
declare s jsonb; p uuid; m uuid; r public.vimelo_weekly_leads;
begin
 s:=public.vimelo_scope_authorize_locked(p_session_hash);
 if s->>'ok'<>'true' then return s;end if;
 p:=(s->>'projectId')::uuid; m:=(s->>'memberId')::uuid;
 perform public.vimelo_weekly_owner(p,(s->>'ownerId')::uuid,false);
 if p_id is null or p_reviewed is null or p_expected is null or p_expected not between 1 and 2147483646 then return '{"status":"invalid"}';end if;
 select * into r from public.vimelo_weekly_leads where project_id=p and id=p_id;
 if not found then return '{"status":"not_found"}';end if;
 if (r.reviewed_at is not null)=p_reviewed then return '{"status":"unchanged"}';end if;
 if r.version<>p_expected or r.version>=2147483646 then return '{"status":"conflict"}';end if;
 update public.vimelo_weekly_leads set reviewed_at=case when p_reviewed then clock_timestamp() else null end,version=version+1 where project_id=p and id=p_id and version=p_expected returning * into r;
 if not found then return '{"status":"conflict"}';end if;
 insert into public.vimelo_weekly_lead_events(project_id,lead_id,version,actor_member_id,kind,status,reviewed,note,next_action,assigned_user_id,assigned_member_id)
 values(p,r.id,r.version,m,case when p_reviewed then 'review' else 'reopen' end,r.status,r.reviewed_at is not null,'',r.next_action,r.assigned_user_id,r.assigned_member_id);
 return '{"status":"saved"}';
end$$;
create function public.vimelo_scope_weekly_progress(p_session_hash text,p_id uuid,p_expected int,p_status text,p_note text,p_next_action text,p_assignee text) returns jsonb language plpgsql security invoker set search_path='' as $$
declare s jsonb;p uuid;m uuid;o uuid;r public.vimelo_weekly_leads;
begin
 s:=public.vimelo_scope_authorize_locked(p_session_hash);
 if s->>'ok'<>'true' then return s;end if;
 p:=(s->>'projectId')::uuid;m:=(s->>'memberId')::uuid;o:=(s->>'ownerId')::uuid;
 perform public.vimelo_weekly_owner(p,o,false);
 if p_id is null or p_expected is null or p_expected not between 1 and 2147483646 or not public.vimelo_weekly_status(p_status) or
 not public.vimelo_weekly_progress_text(p_note,500,false) or not public.vimelo_weekly_progress_text(p_next_action,250,true) or p_assignee is null or p_assignee not in('owner','collaborator','unassigned') then return '{"status":"invalid"}';end if;
 update public.vimelo_weekly_leads set status=p_status,next_action=btrim(p_next_action),assigned_user_id=case when p_assignee='owner' then o else null end,
 assigned_member_id=case when p_assignee='collaborator' then m else null end,version=version+1 where project_id=p and id=p_id and version=p_expected and version<2147483646 returning * into r;
 if not found then if exists(select 1 from public.vimelo_weekly_leads where project_id=p and id=p_id) then return '{"status":"conflict"}';end if;return '{"status":"not_found"}';end if;
 insert into public.vimelo_weekly_lead_events(project_id,lead_id,version,actor_member_id,kind,status,reviewed,note,next_action,assigned_user_id,assigned_member_id)
 values(p,r.id,r.version,m,'progress',r.status,r.reviewed_at is not null,btrim(p_note),r.next_action,r.assigned_user_id,r.assigned_member_id);
 return '{"status":"saved"}';
end$$;
revoke all on function public.vimelo_weekly_active_member(uuid,uuid),public.vimelo_scope_weekly_read(text),public.vimelo_scope_weekly_events(text,uuid,int),public.vimelo_scope_weekly_review(text,uuid,boolean,int),public.vimelo_scope_weekly_progress(text,uuid,int,text,text,text,text) from public,anon,authenticated;
grant execute on function public.vimelo_weekly_active_member(uuid,uuid),public.vimelo_scope_weekly_read(text),public.vimelo_scope_weekly_events(text,uuid,int),public.vimelo_scope_weekly_review(text,uuid,boolean,int),public.vimelo_scope_weekly_progress(text,uuid,int,text,text,text,text) to service_role;
-- Owner projections and writes use the same event ledger (definitions below).

create or replace function public.vimelo_weekly_row(r public.vimelo_weekly_leads,p_owner uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('id',r.id,'weekStart',r.week_start,'slot',r.slot,'companyName',r.company_name,'orgnr',r.orgnr,
  'websiteUrl',coalesce(r.website_url,''),'sourceUrl',r.source_url,'industry',r.industry,'observation',r.observation,
  'sourceKind',r.source_kind,'createdAt',r.created_at,'reviewedAt',r.reviewed_at,'version',r.version,
  'status',r.status,'nextAction',r.next_action,'assignee',case when r.assigned_user_id=p_owner then 'owner' when r.assigned_member_id=public.vimelo_weekly_active_member(r.project_id,p_owner) then 'collaborator' else 'unassigned' end)
$$;
create or replace function public.vimelo_weekly_log_event(r public.vimelo_weekly_leads,p_actor uuid,p_kind text,p_note text) returns void
language sql security invoker set search_path='' as $$
 insert into public.vimelo_weekly_lead_events(project_id,lead_id,version,actor_user_id,kind,status,reviewed,note,next_action,assigned_user_id,assigned_member_id)
 values(r.project_id,r.id,r.version,p_actor,p_kind,r.status,r.reviewed_at is not null,p_note,r.next_action,r.assigned_user_id,r.assigned_member_id)
$$;
create or replace function public.vimelo_weekly_leads_progress(p_project uuid,p_owner uuid,p_id uuid,p_expected integer,p_status text,p_note text,p_next_action text,p_assignee text) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare r public.vimelo_weekly_leads;begin
 perform public.vimelo_weekly_owner(p_project,p_owner,true);
 if p_id is null or p_expected is null or p_expected not between 1 and 2147483646 or not public.vimelo_weekly_status(p_status) or
  not public.vimelo_weekly_progress_text(p_note,500,false) or not public.vimelo_weekly_progress_text(p_next_action,250,true) or
  p_assignee is null or p_assignee not in('owner','unassigned','collaborator') or (p_assignee='collaborator' and public.vimelo_weekly_active_member(p_project,p_owner) is null) then raise exception 'INVALID_PROGRESS' using errcode='22023';end if;
 update public.vimelo_weekly_leads set status=p_status,next_action=btrim(p_next_action),
  assigned_user_id=case when p_assignee='owner' then p_owner else null end,assigned_member_id=case when p_assignee='collaborator' then public.vimelo_weekly_active_member(p_project,p_owner) else null end,version=version+1
 where project_id=p_project and id=p_id and version=p_expected and version<2147483646 returning * into r;
 if not found then
  if exists(select 1 from public.vimelo_weekly_leads where project_id=p_project and id=p_id) then return jsonb_build_object('status','conflict');end if;
  return jsonb_build_object('status','not_found');
 end if;
 perform public.vimelo_weekly_log_event(r,p_owner,'progress',btrim(p_note));
 return jsonb_build_object('status','saved');
end$$;
create or replace function public.vimelo_weekly_lead_events_read(p_project uuid,p_owner uuid,p_id uuid,p_before integer default null) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare v jsonb;begin
 perform public.vimelo_weekly_owner(p_project,p_owner,false);
 if p_id is null or (p_before is not null and p_before not between 1 and 2147483646) then raise exception 'INVALID_CURSOR' using errcode='22023';end if;
 if not exists(select 1 from public.vimelo_weekly_leads where project_id=p_project and id=p_id) then return null;end if;
 with page as (select * from public.vimelo_weekly_lead_events where project_id=p_project and lead_id=p_id and (p_before is null or version<p_before) order by version desc limit 21),
 first_twenty as(select * from page order by version desc limit 20)
 select jsonb_build_object('leadId',p_id,
  'events',coalesce((select jsonb_agg(jsonb_build_object('version',e.version,'occurredAt',e.occurred_at,'actorRole',case when e.actor_user_id=p_owner then 'owner' when e.actor_member_id is not null then 'scoped_member' else 'previous_owner' end,
   'kind',e.kind,'status',e.status,'reviewed',e.reviewed,'note',e.note,'nextAction',e.next_action,'assignee',case when e.assigned_user_id=p_owner then 'owner' when e.assigned_member_id is not null then 'collaborator' else 'unassigned' end) order by e.version desc) from first_twenty e),'[]'::jsonb),
  'nextBefore',case when (select count(*) from page)>20 then (select min(version) from first_twenty) else null end) into v;
 return v;
end$$;
create or replace function public.vimelo_weekly_owner(p_project uuid,p_owner uuid,p_write boolean default false) returns void
language plpgsql security invoker set search_path='' as $$
begin
 if current_setting('transaction_isolation')<>'read committed' then raise exception 'FORBIDDEN' using errcode='42501';end if;
 if p_project is distinct from 'bfe68a52-7ccf-4c8e-8304-2e0414b69e36'::uuid or p_owner is null then raise exception 'FORBIDDEN' using errcode='42501';end if;
 if p_write then
   -- Serialize the (single) project's weekly cap and lock the project against ownership changes.
   perform pg_advisory_xact_lock(hashtext('vimelo_weekly_leads'),hashtext(p_project::text));
 end if;
 perform 1 from public.projects where id=p_project and owner_id=p_owner and slug='vimelo' for update;
 if not found or not public.vimelo_scope_project_valid(p_project,p_owner) then raise exception 'FORBIDDEN' using errcode='42501';end if;
end$$;
create function public.vimelo_scope_active_seat(p_owner uuid) returns jsonb language sql stable security invoker set search_path='' as $$
 select case when not public.vimelo_scope_owner_valid(p_owner) then '{"ok":false}'::jsonb else jsonb_build_object('ok',true,'member',
 (select jsonb_build_object('id',m.id,'displayName',m.display_name) from public.vimelo_scope_members m where m.owner_id=p_owner and m.project_id='bfe68a52-7ccf-4c8e-8304-2e0414b69e36' and m.revoked_at is null and public.vimelo_scope_project_valid(m.project_id,p_owner))) end
$$;
revoke all on function public.vimelo_scope_active_seat(uuid) from public,anon,authenticated;
grant execute on function public.vimelo_scope_active_seat(uuid) to service_role;

commit;