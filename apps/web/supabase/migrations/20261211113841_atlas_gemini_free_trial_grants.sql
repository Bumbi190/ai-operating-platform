-- Short-lived, server-owned voice admission; this table stores no API keys.
create table public.atlas_gemini_free_trial_grants (
  grant_id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  claimed_at timestamptz,
  constraint atlas_free_trial_lifetime check (expires_at > created_at and expires_at <= created_at + interval '5 minutes'),
  constraint atlas_free_trial_claim_time check (claimed_at is null or (claimed_at >= created_at and claimed_at < expires_at))
);
-- One unclaimed ticket per owner, including expired tickets; issuance may
-- explicitly remove an expired unclaimed row before inserting a fresh ticket.
create unique index atlas_free_trial_one_pending_owner on public.atlas_gemini_free_trial_grants(user_id) where claimed_at is null;
alter table public.atlas_gemini_free_trial_grants enable row level security;
revoke all on public.atlas_gemini_free_trial_grants from public, anon, authenticated, service_role;
grant select (grant_id,user_id,expires_at,claimed_at) on public.atlas_gemini_free_trial_grants to service_role;
grant update (claimed_at) on public.atlas_gemini_free_trial_grants to service_role;
