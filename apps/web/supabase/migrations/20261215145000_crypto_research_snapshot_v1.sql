-- Independent crypto research feed. No access to other paper accounts or order systems.
create table public.crypto_research_devices (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  token_sha256 text not null unique check (token_sha256 ~ '^[0-9a-f]{64}$'),
  enabled boolean not null default true
);
create table public.crypto_research_snapshots (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  generated_at timestamptz not null,
  payload jsonb not null check (jsonb_typeof(payload)='object' and payload->>'mode'='PAPER_ONLY' and payload->>'schemaVersion'='1' and payload->>'phase'='INTERIM_OOS' and octet_length(payload::text)<98304),
  received_at timestamptz not null default now()
);
alter table public.crypto_research_devices enable row level security;
alter table public.crypto_research_snapshots enable row level security;
revoke all on public.crypto_research_devices,public.crypto_research_snapshots from public,anon,authenticated;
grant select on public.crypto_research_snapshots to authenticated;
grant select,insert,update,delete on public.crypto_research_devices,public.crypto_research_snapshots to service_role;
create policy crypto_research_owner_read on public.crypto_research_snapshots for select to authenticated using (owner_id=(select auth.uid()));
create function public.crypto_research_accept_snapshot(p_token_sha256 text,p_generated_at timestamptz,p_payload jsonb)
returns boolean language plpgsql security invoker set search_path='' as $body$
declare v_owner uuid;
begin
  if p_token_sha256 is null or p_token_sha256 !~ '^[0-9a-f]{64}$'
    or p_generated_at is null or p_generated_at<now()-interval '150 minutes' or p_generated_at>now()+interval '1 minute'
    or p_payload is null or jsonb_typeof(p_payload)<>'object'
    or p_payload->>'mode' is distinct from 'PAPER_ONLY' or p_payload->>'schemaVersion' is distinct from '1'
    or p_payload->>'phase' is distinct from 'INTERIM_OOS'
    or p_payload->>'profitabilityVerified' is distinct from 'false'
    or p_payload->>'formalForwardClosed' is distinct from '0'
    or p_payload->>'stale' is distinct from 'false'
    or octet_length(p_payload::text)>=98304 then return false; end if;
  if (p_payload->>'asOf')::timestamptz is distinct from p_generated_at then return false; end if;
  select owner_id into v_owner from public.crypto_research_devices where token_sha256=p_token_sha256 and enabled for update;
  if not found then return false; end if;
  insert into public.crypto_research_snapshots as s (owner_id,generated_at,payload)
  values(v_owner,p_generated_at,p_payload)
  on conflict(owner_id) do update set generated_at=excluded.generated_at,payload=excluded.payload,received_at=now()
  where s.generated_at<excluded.generated_at;
  if found then return true; end if;
  return exists(select 1 from public.crypto_research_snapshots where owner_id=v_owner and generated_at=p_generated_at and payload=p_payload);
exception when invalid_datetime_format or datetime_field_overflow then return false;
end;
$body$;
revoke all on function public.crypto_research_accept_snapshot(text,timestamptz,jsonb) from public,anon,authenticated;
grant execute on function public.crypto_research_accept_snapshot(text,timestamptz,jsonb) to service_role;
