-- Fixed-window, owner-only Atlas Gemini demo admission.
-- Existing table access is unchanged. The function can only insert claimed leases.
create function public.admit_atlas_gemini_paid_demo(p_owner uuid, p_start timestamptz, p_end timestamptz)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $admit$
declare started_at timestamptz;
begin
  if p_owner is null or p_start is null or p_end is null or p_end <= p_start or p_end - p_start > interval '5 days'
     or not pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtextextended('atlas-gemini-demo:' || p_owner::text, 0)) then
    return null;
  end if;
  if not exists (
    select 1 from public.omnira_organization_memberships
    where user_id = p_owner and role = 'owner' and revoked_at is null
  ) then return null; end if;
  started_at := pg_catalog.clock_timestamp();
  if started_at < p_start or started_at >= p_end then return null; end if;
  if exists (
    select 1 from public.atlas_gemini_free_trial_grants as g where g.user_id = p_owner and (
      (g.claimed_at is not null and g.claimed_at > started_at - interval '60 seconds') or
      (g.claimed_at is null and g.expires_at > started_at)
    )
  ) or (
    select count(*) from public.atlas_gemini_free_trial_grants as g
    where g.user_id = p_owner and g.claimed_at >= p_start and g.claimed_at < p_end
  ) >= 6 then return null; end if;
  insert into public.atlas_gemini_free_trial_grants (user_id, created_at, expires_at, claimed_at)
  values (p_owner, started_at, started_at + interval '60 seconds', started_at);
  return least(started_at + interval '45 seconds', p_end);
end;
$admit$;
revoke all on function public.admit_atlas_gemini_paid_demo(uuid, timestamptz, timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.admit_atlas_gemini_paid_demo(uuid, timestamptz, timestamptz) to service_role;
