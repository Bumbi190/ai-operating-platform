-- One durable claim per explicit, short-lived, operator-funded preview grant.
begin;
create table public.atlas_gemini_preview_claims (
  grant_id uuid primary key,
  user_id uuid not null,
  claimed_at timestamptz not null default now()
);
alter table public.atlas_gemini_preview_claims enable row level security;
revoke all on public.atlas_gemini_preview_claims from public, anon, authenticated, service_role;
grant insert (grant_id, user_id) on public.atlas_gemini_preview_claims to service_role;
commit;
