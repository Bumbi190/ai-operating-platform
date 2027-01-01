-- PROPOSAL ONLY: explicitly reviewed VIMELO-only schema, not a registered migration.
-- Must register through the project's migration workflow before approved deployment.
-- No discovery, CRM promotion, email, contact, provider or project-stop mutation.
begin;
create function public.vimelo_weekly_monday(p_at timestamptz) returns date
language sql stable security invoker set search_path='' as $$
 select date_trunc('week',p_at at time zone 'Europe/Stockholm')::date
$$;
create function public.vimelo_weekly_orgnr(v text) returns boolean
language plpgsql immutable security invoker set search_path='' as $$
declare s int:=0;n int;i int;begin
 if v is null or v !~ '^5[0-9]{9}$' or substring(v,3,1)::int<2 then return false;end if;
 for i in 1..10 loop n:=substring(v,i,1)::int*case when i%2=1 then 2 else 1 end;s:=s+n/10+n%10;end loop;
 return s%10=0;
end$$;
create function public.vimelo_weekly_name(v text) returns text
language sql immutable security invoker set search_path='' as $$
 select btrim(regexp_replace(regexp_replace(replace(regexp_replace(translate(lower(v),'åäöéèêëáàâãíìîïóòôõúùûüçñ','aaoeeeeaaaaiiiioooouuuucn'),'[[:space:]]+(aktiebolag|ab)[.]?$',''),'&',' och '),'[^a-z0-9]+',' ','g'),'[[:space:]]+',' ','g'))
$$;
create function public.vimelo_weekly_domain(v text) returns text
language sql immutable security invoker set search_path='' as $$
 select nullif(regexp_replace(lower(substring(v from '^https://([^/]+)')),'^www[.]',''),'')
$$;
create function public.vimelo_weekly_url(v text) returns boolean
language sql immutable security invoker set search_path='' as $$
 select coalesce(length(v) between 9 and 500 and v ~ '^https://([a-z0-9]([a-z0-9-]*[a-z0-9])?[.])+[a-z]{2,}(/[^[:space:]?#]*)?$'
 and v !~ '[[:cntrl:]\\]' and public.vimelo_weekly_domain(v) !~ '[.](localhost|local|internal|lan|home|test|invalid|example|onion|arpa)$'
 and public.vimelo_weekly_domain(v) !~ '(^|[.])example[.](com|net|org)$',false)
$$;
create function public.vimelo_weekly_status(v text) returns boolean language sql immutable security invoker set search_path='' as $$
 select coalesce(v in('planned','research','demo_prepared','contact_planned','contact_recorded','followup','waiting','not_relevant'),false)
$$;
create function public.vimelo_weekly_progress_text(v text,max_length int,optional boolean default false) returns boolean
language sql immutable security invoker set search_path='' as $$
 select coalesce((optional and v='') or (length(btrim(v)) between 1 and max_length and length(v)<=max_length and v !~ '[[:cntrl:]@]' and v !~ '([+]46[ -]*[0-9]{7,}|0[0-9]{1,3}[ -]*[0-9]{6,})'),false)
$$;
create table public.vimelo_weekly_leads(
 id uuid primary key default gen_random_uuid(),
 project_id uuid not null references public.projects(id) check(project_id='bfe68a52-7ccf-4c8e-8304-2e0414b69e36'),
 week_start date not null check(extract(isodow from week_start)=1),
 slot smallint not null check(slot between 1 and 5),
 company_name text not null check(length(company_name) between 1 and 150 and company_name !~ '[[:cntrl:]@]' and company_name ~* '[[:space:]]+(ab|aktiebolag)[.]?$' and length(public.vimelo_weekly_name(company_name))>0),
 name_key text generated always as (public.vimelo_weekly_name(company_name)) stored,
 orgnr text not null check(public.vimelo_weekly_orgnr(orgnr)),
 website_url text check(website_url is null or public.vimelo_weekly_url(website_url)),
 website_key text generated always as (public.vimelo_weekly_domain(website_url)) stored,
 source_url text not null check(public.vimelo_weekly_url(source_url)),
 industry text not null check(industry in('ytvard','fordon','skonhet','stad','bygg','restaurang','fastighet','other')),
 observation text not null check(length(btrim(observation)) between 1 and 250 and observation !~ '[[:cntrl:]@]'),
 source_kind text not null default 'owner_reviewed_public_source' check(source_kind='owner_reviewed_public_source'),
 created_at timestamptz not null default clock_timestamp(),
 reviewed_at timestamptz,
 status text not null default 'planned' check(public.vimelo_weekly_status(status)),
 next_action text not null default '' check(public.vimelo_weekly_progress_text(next_action,250,true)),
 assigned_user_id uuid,
 version integer not null default 1 check(version between 1 and 2147483646),
 unique(project_id,id),
 unique(project_id,week_start,slot),unique(project_id,orgnr),unique(project_id,name_key),unique(project_id,website_key)
);
create index vimelo_weekly_lead_open on public.vimelo_weekly_leads(project_id,week_start,slot) where reviewed_at is null;
create index vimelo_weekly_lead_reviewed on public.vimelo_weekly_leads(project_id,reviewed_at desc) where reviewed_at is not null;
alter table public.vimelo_weekly_leads enable row level security;
revoke all on public.vimelo_weekly_leads from public,anon,authenticated,service_role;
grant select,insert,update(reviewed_at,version,status,next_action,assigned_user_id) on public.vimelo_weekly_leads to service_role;
create table public.vimelo_weekly_lead_events(
 project_id uuid not null check(project_id='bfe68a52-7ccf-4c8e-8304-2e0414b69e36'),
 lead_id uuid not null,
 version int not null check(version between 1 and 2147483646),
 occurred_at timestamptz not null default clock_timestamp(),
 actor_user_id uuid not null,
 kind text not null check(kind in('added','progress','review','reopen')),
 status text not null check(public.vimelo_weekly_status(status)),
 reviewed boolean not null,
 note text not null check(public.vimelo_weekly_progress_text(note,500,kind<>'progress')),
 next_action text not null check(public.vimelo_weekly_progress_text(next_action,250,true)),
 assigned_user_id uuid,
 primary key(project_id,lead_id,version),
 foreign key(project_id,lead_id) references public.vimelo_weekly_leads(project_id,id)
);
alter table public.vimelo_weekly_lead_events enable row level security;
revoke all on public.vimelo_weekly_lead_events from public,anon,authenticated,service_role;
grant select,insert on public.vimelo_weekly_lead_events to service_role;
create function public.vimelo_weekly_log_event(r public.vimelo_weekly_leads,p_actor uuid,p_kind text,p_note text) returns void
language sql security invoker set search_path='' as $$
 insert into public.vimelo_weekly_lead_events(project_id,lead_id,version,actor_user_id,kind,status,reviewed,note,next_action,assigned_user_id)
 values(r.project_id,r.id,r.version,p_actor,p_kind,r.status,r.reviewed_at is not null,p_note,r.next_action,r.assigned_user_id)
$$;
create function public.vimelo_weekly_owner(p_project uuid,p_owner uuid,p_write boolean default false) returns void
language plpgsql security invoker set search_path='' as $$
begin
 if p_project is distinct from 'bfe68a52-7ccf-4c8e-8304-2e0414b69e36'::uuid or p_owner is null then raise exception 'FORBIDDEN' using errcode='42501';end if;
 if p_write then
   -- Serialize the (single) project's weekly cap and lock the project against ownership changes.
   perform pg_advisory_xact_lock(hashtext('vimelo_weekly_leads'),hashtext(p_project::text));
 end if;
 perform 1 from public.projects where id=p_project and owner_id=p_owner and slug='vimelo' for share;
 if not found then raise exception 'FORBIDDEN' using errcode='42501';end if;
end$$;
create function public.vimelo_weekly_row(r public.vimelo_weekly_leads,p_owner uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('id',r.id,'weekStart',r.week_start,'slot',r.slot,'companyName',r.company_name,'orgnr',r.orgnr,
  'websiteUrl',coalesce(r.website_url,''),'sourceUrl',r.source_url,'industry',r.industry,'observation',r.observation,
  'sourceKind',r.source_kind,'createdAt',r.created_at,'reviewedAt',r.reviewed_at,'version',r.version,
  'status',r.status,'nextAction',r.next_action,'assignee',case when r.assigned_user_id=p_owner then 'owner' else 'unassigned' end)
$$;
create function public.vimelo_weekly_leads_read(p_project uuid,p_owner uuid) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare w date:=public.vimelo_weekly_monday(transaction_timestamp());v jsonb;
begin
 perform public.vimelo_weekly_owner(p_project,p_owner,false);
 select jsonb_build_object('weekStart',w,
   'current',coalesce((select jsonb_agg(public.vimelo_weekly_row(r,p_owner) order by r.slot) from public.vimelo_weekly_leads r where project_id=p_project and week_start=w),'[]'::jsonb),
   'carryoverCount',(select count(*) from public.vimelo_weekly_leads where project_id=p_project and week_start<w and reviewed_at is null),
   'carryover',coalesce((select jsonb_agg(public.vimelo_weekly_row(r,p_owner) order by r.week_start,r.slot) from
     (select * from public.vimelo_weekly_leads where project_id=p_project and week_start<w and reviewed_at is null order by week_start,slot limit 100)r),'[]'::jsonb),
   'history',coalesce((select jsonb_agg(public.vimelo_weekly_row(r,p_owner) order by r.reviewed_at desc,r.id) from
     (select * from public.vimelo_weekly_leads where project_id=p_project and week_start<w and reviewed_at is not null order by reviewed_at desc,id limit 20)r),'[]'::jsonb)
 ) into v;
 return v;
end$$;
create function public.vimelo_weekly_leads_add(p_project uuid,p_owner uuid,p_lead jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare w date;n int;company text;org text;website text;source text;sector text;obs text;r public.vimelo_weekly_leads;
begin
 perform public.vimelo_weekly_owner(p_project,p_owner,true);
 w:=public.vimelo_weekly_monday(clock_timestamp());
 if jsonb_typeof(p_lead) is distinct from 'object' or (select count(*) from jsonb_object_keys(p_lead))<>7 or
  not(p_lead ?& array['companyName','orgnr','websiteUrl','sourceUrl','industry','observation','legalEntityConfirmed']) or
  (p_lead->'legalEntityConfirmed') is distinct from 'true'::jsonb or
  exists(select 1 from unnest(array['companyName','orgnr','websiteUrl','sourceUrl','industry','observation']) as k where jsonb_typeof(p_lead->k) is distinct from 'string')
 then raise exception 'INVALID_LEAD' using errcode='22023';end if;
 company:=btrim(p_lead->>'companyName');org:=p_lead->>'orgnr';website:=nullif(p_lead->>'websiteUrl','');source:=p_lead->>'sourceUrl';sector:=p_lead->>'industry';obs:=btrim(p_lead->>'observation');
 if length(company) not between 1 and 150 or company ~ '[[:cntrl:]@]' or company !~* '[[:space:]]+(ab|aktiebolag)[.]?$' or length(public.vimelo_weekly_name(company))=0 or
  not public.vimelo_weekly_orgnr(org) or not public.vimelo_weekly_url(source) or (website is not null and not public.vimelo_weekly_url(website)) or
  sector not in('ytvard','fordon','skonhet','stad','bygg','restaurang','fastighet','other') or length(obs) not between 1 and 250 or obs ~ '[[:cntrl:]@]'
 then raise exception 'INVALID_LEAD' using errcode='22023';end if;
 if exists(select 1 from public.vimelo_weekly_leads where project_id=p_project and
     (orgnr=org or name_key=public.vimelo_weekly_name(company) or (website is not null and website_key=public.vimelo_weekly_domain(website))))
 then return jsonb_build_object('status','duplicate');end if;
 select coalesce(max(slot),0)+1 into n from public.vimelo_weekly_leads where project_id=p_project and week_start=w;
 if n>5 then return jsonb_build_object('status','full');end if;
 insert into public.vimelo_weekly_leads(project_id,week_start,slot,company_name,orgnr,website_url,source_url,industry,observation)
 values(p_project,w,n,company,org,website,source,sector,obs) returning * into r;
 perform public.vimelo_weekly_log_event(r,p_owner,'added','');
 return jsonb_build_object('status','added','id',r.id);
end$$;
create function public.vimelo_weekly_leads_review(p_project uuid,p_owner uuid,p_id uuid,p_reviewed boolean,p_expected integer) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare r public.vimelo_weekly_leads;begin
 perform public.vimelo_weekly_owner(p_project,p_owner,true);
 if p_id is null or p_reviewed is null or p_expected is null or p_expected not between 1 and 2147483646 then raise exception 'INVALID_REVIEW' using errcode='22023';end if;
 select * into r from public.vimelo_weekly_leads where project_id=p_project and id=p_id;
 if not found then return jsonb_build_object('status','not_found');end if;
 if (r.reviewed_at is not null)=p_reviewed then return jsonb_build_object('status','unchanged');end if;
 if r.version<>p_expected or r.version>=2147483646 then return jsonb_build_object('status','conflict');end if;
 update public.vimelo_weekly_leads set reviewed_at=case when p_reviewed then clock_timestamp() else null end,version=version+1 where project_id=p_project and id=p_id and version=p_expected returning * into r;
 if not found then return jsonb_build_object('status','conflict');end if;
 perform public.vimelo_weekly_log_event(r,p_owner,case when p_reviewed then 'review' else 'reopen' end,'');
 return jsonb_build_object('status','saved');
end$$;
create function public.vimelo_weekly_leads_progress(p_project uuid,p_owner uuid,p_id uuid,p_expected integer,p_status text,p_note text,p_next_action text,p_assignee text) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare r public.vimelo_weekly_leads;begin
 perform public.vimelo_weekly_owner(p_project,p_owner,true);
 if p_id is null or p_expected is null or p_expected not between 1 and 2147483646 or not public.vimelo_weekly_status(p_status) or
  not public.vimelo_weekly_progress_text(p_note,500,false) or not public.vimelo_weekly_progress_text(p_next_action,250,true) or
  p_assignee is null or p_assignee not in('owner','unassigned') then raise exception 'INVALID_PROGRESS' using errcode='22023';end if;
 update public.vimelo_weekly_leads set status=p_status,next_action=btrim(p_next_action),
  assigned_user_id=case when p_assignee='owner' then p_owner else null end,version=version+1
 where project_id=p_project and id=p_id and version=p_expected and version<2147483646 returning * into r;
 if not found then
  if exists(select 1 from public.vimelo_weekly_leads where project_id=p_project and id=p_id) then return jsonb_build_object('status','conflict');end if;
  return jsonb_build_object('status','not_found');
 end if;
 perform public.vimelo_weekly_log_event(r,p_owner,'progress',btrim(p_note));
 return jsonb_build_object('status','saved');
end$$;
create function public.vimelo_weekly_lead_events_read(p_project uuid,p_owner uuid,p_id uuid,p_before integer default null) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare v jsonb;begin
 perform public.vimelo_weekly_owner(p_project,p_owner,false);
 if p_id is null or (p_before is not null and p_before not between 1 and 2147483646) then raise exception 'INVALID_CURSOR' using errcode='22023';end if;
 if not exists(select 1 from public.vimelo_weekly_leads where project_id=p_project and id=p_id) then return null;end if;
 with page as (select * from public.vimelo_weekly_lead_events where project_id=p_project and lead_id=p_id and (p_before is null or version<p_before) order by version desc limit 21),
 first_twenty as(select * from page order by version desc limit 20)
 select jsonb_build_object('leadId',p_id,
  'events',coalesce((select jsonb_agg(jsonb_build_object('version',e.version,'occurredAt',e.occurred_at,'actorRole',case when e.actor_user_id=p_owner then 'owner' else 'previous_owner' end,
   'kind',e.kind,'status',e.status,'reviewed',e.reviewed,'note',e.note,'nextAction',e.next_action,'assignee',case when e.assigned_user_id=p_owner then 'owner' else 'unassigned' end) order by e.version desc) from first_twenty e),'[]'::jsonb),
  'nextBefore',case when (select count(*) from page)>20 then (select min(version) from first_twenty) else null end) into v;
 return v;
end$$;
revoke all on function public.vimelo_weekly_monday(timestamptz),public.vimelo_weekly_orgnr(text),public.vimelo_weekly_name(text),public.vimelo_weekly_domain(text),public.vimelo_weekly_url(text),
 public.vimelo_weekly_status(text),public.vimelo_weekly_progress_text(text,integer,boolean),public.vimelo_weekly_log_event(public.vimelo_weekly_leads,uuid,text,text),
 public.vimelo_weekly_owner(uuid,uuid,boolean),public.vimelo_weekly_row(public.vimelo_weekly_leads,uuid),public.vimelo_weekly_leads_read(uuid,uuid),public.vimelo_weekly_leads_add(uuid,uuid,jsonb),public.vimelo_weekly_leads_review(uuid,uuid,uuid,boolean,integer),
 public.vimelo_weekly_leads_progress(uuid,uuid,uuid,integer,text,text,text,text),public.vimelo_weekly_lead_events_read(uuid,uuid,uuid,integer)
 from public,anon,authenticated,service_role;
grant execute on function public.vimelo_weekly_monday(timestamptz),public.vimelo_weekly_orgnr(text),public.vimelo_weekly_name(text),public.vimelo_weekly_domain(text),public.vimelo_weekly_url(text),
 public.vimelo_weekly_status(text),public.vimelo_weekly_progress_text(text,integer,boolean),public.vimelo_weekly_log_event(public.vimelo_weekly_leads,uuid,text,text),
 public.vimelo_weekly_owner(uuid,uuid,boolean),public.vimelo_weekly_row(public.vimelo_weekly_leads,uuid),public.vimelo_weekly_leads_read(uuid,uuid),public.vimelo_weekly_leads_add(uuid,uuid,jsonb),public.vimelo_weekly_leads_review(uuid,uuid,uuid,boolean,integer),
 public.vimelo_weekly_leads_progress(uuid,uuid,uuid,integer,text,text,text,text),public.vimelo_weekly_lead_events_read(uuid,uuid,uuid,integer)
 to service_role;
commit;
