-- Crypto Lab PAPER-ONLY private snapshot pipeline.
-- Device tokens are SHA-256 digests, not API keys for a cryptocurrency exchange.
-- Only service_role may mutate either table. Authenticated owner can read a summary.
-- Neither table has any order, wallet, exchange or live-trading capability.

create table if not exists public.crypto_paper_devices (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  token_sha256 text not null unique check (token_sha256 ~ '^[0-9a-f]{64}$'),
  enabled boolean not null default true,
  last_sequence bigint not null default 0 check (last_sequence >= 0),
  last_seen_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.crypto_paper_snapshots (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  last_sequence bigint not null check (last_sequence > 0),
  generated_at timestamptz not null,
  payload jsonb not null check (
    jsonb_typeof(payload) = 'object'
    and payload->>'mode' = 'PAPER_ONLY'
    and octet_length(payload::text) < 98304
  ),
  received_at timestamptz not null default now()
);

alter table public.crypto_paper_devices enable row level security;
alter table public.crypto_paper_snapshots enable row level security;

-- In older Supabase projects, PUBLIC tables may have broad default grants.
-- Remove all unexpected permissions and opt in to owner-only SELECT.
revoke all on table public.crypto_paper_devices from public, anon, authenticated;
revoke all on table public.crypto_paper_snapshots from public, anon, authenticated;
grant select on table public.crypto_paper_snapshots to authenticated;
grant select, insert, update, delete on table public.crypto_paper_devices to service_role;
grant select, insert, update, delete on table public.crypto_paper_snapshots to service_role;

drop policy if exists "owner_can_read_paper_snapshot" on public.crypto_paper_snapshots;
create policy "owner_can_read_paper_snapshot"
on public.crypto_paper_snapshots
for select to authenticated
using (owner_id = (select auth.uid()));

-- Atomic, monotonic and single-writer per device. The Next.js ingestion route
-- authenticates the 256-bit bearer token and invokes this function as service_role.
-- SECURITY INVOKER: never bypass the database permissions of the calling role.
create or replace function public.crypto_paper_accept_snapshot(
  p_token_sha256 text,
  p_sequence bigint,
  p_generated_at timestamptz,
  p_payload jsonb
) returns boolean
language plpgsql
security invoker
set search_path = ''
as $body$
declare
  v_device public.crypto_paper_devices%rowtype;
begin
  if p_token_sha256 is null or p_token_sha256 !~ '^[0-9a-f]{64}$'
    or p_sequence is null or p_sequence < 1
    or p_generated_at is null
    or p_generated_at < now() - interval '24 hours'
    or p_generated_at > now() + interval '5 minutes'
    or p_payload is null
    or jsonb_typeof(p_payload) <> 'object'
    or p_payload->>'mode' <> 'PAPER_ONLY'
    or p_payload->>'strategy' <> 'crypto-consensus-v1.0'
    or p_payload->>'runs' <> p_sequence::text
    or octet_length(p_payload::text) >= 98304
  then
    return false;
  end if;

  select d.* into v_device
  from public.crypto_paper_devices as d
  where d.token_sha256 = p_token_sha256 and d.enabled
  for update;

  if not found then
    return false;
  end if;
  if p_sequence = v_device.last_sequence then
    -- An identical retry is safe; it must not change any original evidence.
    return exists (
      select 1 from public.crypto_paper_snapshots as s
      where s.owner_id = v_device.owner_id
        and s.last_sequence = p_sequence
        and s.payload = p_payload
    );
  end if;
  if p_sequence < v_device.last_sequence then
    return false;
  end if;

  insert into public.crypto_paper_snapshots as s (
    owner_id, last_sequence, generated_at, payload, received_at
  ) values (
    v_device.owner_id, p_sequence, p_generated_at, p_payload, now()
  )
  on conflict (owner_id) do update set
    last_sequence = excluded.last_sequence,
    generated_at = excluded.generated_at,
    payload = excluded.payload,
    received_at = now()
  where s.last_sequence < excluded.last_sequence;

  update public.crypto_paper_devices
  set last_sequence = p_sequence, last_seen_at = now()
  where id = v_device.id;

  return true;
end;
$body$;

-- Functions default to EXECUTE for PUBLIC. Explicitly lock this one down.
revoke all on function public.crypto_paper_accept_snapshot(text, bigint, timestamptz, jsonb)
  from public, anon, authenticated;
grant execute on function public.crypto_paper_accept_snapshot(text, bigint, timestamptz, jsonb)
  to service_role;
