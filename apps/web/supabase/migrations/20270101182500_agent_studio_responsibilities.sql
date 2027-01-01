-- Candidate only. Empty registry; no agents, schedules, model routes or jobs.
begin;
create table public.agent_studio_responsibilities (
 id uuid primary key,
 owner_id uuid not null references auth.users(id) on delete cascade,
 project_id uuid references public.projects(id) on delete cascade,
 pending_project_label text,
 native_agent_id uuid,
 role_key text not null check (role_key ~ '^[a-z0-9][a-z0-9_-]{1,63}$'),
 role_label text not null check (length(btrim(role_label)) between 1 and 100),
 responsibility text not null check(length(btrim(responsibility)) between 1 and 220),
 evidence jsonb not null check (jsonb_typeof(evidence)='array' and jsonb_array_length(evidence) between 1 and 6),
 -- Opaque provider references are never selected by the display reader.
 private_source_refs text[] not null check (cardinality(private_source_refs) between 1 and 6),
 reviewed_at timestamptz not null,
 check ((project_id is null and pending_project_label is not null and length(btrim(pending_project_label)) between 1 and 100 and native_agent_id is null) or (project_id is not null and pending_project_label is null)),
 check(cardinality(private_source_refs)=jsonb_array_length(evidence)),
 unique(owner_id,role_key)
);
create unique index agent_studio_responsibility_native_once on public.agent_studio_responsibilities(owner_id,native_agent_id) where native_agent_id is not null;
create index agent_studio_responsibility_owner_project on public.agent_studio_responsibilities(owner_id,project_id);
alter table public.agent_studio_responsibilities enable row level security;
alter table public.agent_studio_responsibilities force row level security;
revoke all on table public.agent_studio_responsibilities from public,anon,authenticated,service_role;
grant select (id,owner_id,project_id,pending_project_label,native_agent_id,role_key,role_label,responsibility,evidence,reviewed_at) on table public.agent_studio_responsibilities to service_role;
-- Direct writes are operator-only, never an app/model/public API capability.
create function public.agent_studio_responsibility_scope_guard() returns trigger
 language plpgsql security invoker set search_path='' as $$
begin
 if tg_op='UPDATE' and (old.id is distinct from new.id or old.owner_id is distinct from new.owner_id or old.role_key is distinct from new.role_key) then
  raise exception using errcode='42501',message='immutable responsibility identity';
 end if;
 if new.project_id is not null and not exists(select 1 from public.projects p where p.id=new.project_id and p.owner_id=new.owner_id) then
  raise exception using errcode='42501',message='responsibility project owner mismatch';
 end if;
 if new.native_agent_id is not null and not exists(select 1 from public.agents a where a.id=new.native_agent_id and a.project_id=new.project_id) then
  raise exception using errcode='42501',message='responsibility native agent project mismatch';
 end if;
 return new;
end $$;
revoke all on function public.agent_studio_responsibility_scope_guard() from public,anon,authenticated,service_role;
create trigger agent_studio_responsibility_scope_guard before insert or update on public.agent_studio_responsibilities for each row execute function public.agent_studio_responsibility_scope_guard();
commit;
