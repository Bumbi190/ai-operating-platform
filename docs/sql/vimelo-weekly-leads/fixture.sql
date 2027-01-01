-- Disposable local fixture only. Do not execute against Supabase.
create role anon;
create role authenticated;
create role service_role bypassrls;
create table public.projects(id uuid primary key,owner_id uuid not null,slug text not null,execution_paused boolean not null default true);
insert into public.projects values
 ('bfe68a52-7ccf-4c8e-8304-2e0414b69e36','11111111-2222-4333-8444-555555555555','vimelo',true),
 ('aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee','11111111-2222-4333-8444-555555555555','other',true);
grant usage on schema public to service_role,anon,authenticated;
grant select,update on public.projects to service_role;
