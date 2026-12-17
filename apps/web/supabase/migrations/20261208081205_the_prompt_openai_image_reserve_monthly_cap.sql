-- This replacement preserves all existing budget rules and ACLs. Refuse to
-- replace a production RPC that changed after this migration was reviewed.
do $preflight$
begin
  if md5(pg_get_functiondef('public.budget_reserve(uuid,numeric,text,text,text,integer)'::regprocedure))
      is distinct from 'bb346ea0fb44d943fbeafc44c904ecf9'
    or md5(pg_get_functiondef('public.budget_open_override_reservation(uuid,numeric,text,text)'::regprocedure))
      is distinct from '2da9191c9fe95ca21312b3bcf04781ca' then
    raise exception 'Budget RPCs changed since The Prompt monthly image-cap review';
  end if;
end $preflight$;

CREATE OR REPLACE FUNCTION public.budget_reserve(p_project_id uuid, p_estimated_sek numeric, p_idempotency_key text DEFAULT NULL::text, p_provider text DEFAULT NULL::text, p_operation text DEFAULT NULL::text, p_stale_minutes integer DEFAULT 30)
 RETURNS TABLE(allowed boolean, reservation_id uuid, reason text, budget_sek numeric, committed_sek numeric, reserved_sek numeric, headroom_sek numeric, binding_scope text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_existing public.spend_reservations;
  v_id       uuid;
  v_has_proj boolean;
  v_has_glob boolean;
  v_scope    text;
  v_lim      numeric;
  v_spent    numeric;
  v_held     numeric;
  v_rem      numeric;
  v_voice_limit numeric;
  v_voice_spent numeric;
  v_voice_held numeric;
  v_voice_rem numeric;
  v_voice_month_start timestamptz;
  v_voice_month_end timestamptz;
  v_aws_limit numeric;
  v_aws_spent numeric;
  v_aws_held numeric;
  v_aws_rem numeric;
  v_month_start timestamptz;
  v_month_end timestamptz;
  v_prompt_image_limit constant numeric := 200.00;
  v_prompt_image_settled numeric;
  v_prompt_image_open numeric;
  v_prompt_image_headroom numeric;
  v_prompt_image_local_month timestamp;
  v_prompt_image_month_start timestamptz;
  v_prompt_image_month_end timestamptz;
  v_prompt_image_scope boolean := p_project_id = 'a8a1b1f6-c222-4893-9399-b1fb3bc2fa52'::uuid
      and p_provider = 'openai'
      and p_operation = 'Generate Prompt OpenAI reserve scene';
begin
  -- NaN and Infinity are valid `numeric` values and BOTH slip past a bare
  -- `< 0` test. Named explicitly. For numeric (unlike float) NaN = NaN is true.
  if p_estimated_sek is null
     or p_estimated_sek = 'NaN'::numeric
     or p_estimated_sek = 'Infinity'::numeric
     or p_estimated_sek = '-Infinity'::numeric
     or p_estimated_sek < 0
     or (v_prompt_image_scope and p_estimated_sek = 0) then
    return query select false, null::uuid, 'invalid_estimate',
                        null::numeric, null::numeric, null::numeric, null::numeric, null::text;
    return;
  end if;

  -- Round the scoped hard ceiling up to the reservation ledger precision.
  if v_prompt_image_scope then
    p_estimated_sek := ceil(p_estimated_sek * 10000) / 10000;
    if p_estimated_sek > v_prompt_image_limit then
      return query select false, null::uuid, 'budget_exceeded'::text,
        v_prompt_image_limit, null::numeric, null::numeric, null::numeric,
        'prompt_openai_image_monthly'::text;
      return;
    end if;
  end if;

  -- Locks FIRST. Everything below, replay included, is decided under them.
  perform pg_advisory_xact_lock(hashtext('budget_reserve:' || p_project_id::text));
  perform pg_advisory_xact_lock(hashtext('budget_reserve:__platform__'));

  if p_idempotency_key is not null then
    select * into v_existing
      from public.spend_reservations where idempotency_key = p_idempotency_key;
    if found then
      -- ── IDENTITY BINDING ──────────────────────────────────────────────────
      -- A key names ONE spend. Matching the key alone would let a caller mint a
      -- cheap reservation and then present the same key for a different project,
      -- a different provider, a different operation or a LARGER estimate, and
      -- have the old, smaller reservation authorise it. Every field the verdict
      -- depends on is therefore compared, BEFORE the state branch, so a
      -- mismatch cannot even learn which state the reservation is in.
      --
      -- Estimate rule: the held amount must COVER the request. A smaller request
      -- against a larger reservation is safe (it over-reserves) and allowed; a
      -- larger request is refused rather than silently under-reserved. Growing a
      -- reservation would need a full re-evaluation of all six scopes under the
      -- locks, which is a new spend — so it is expressed as one: mint a new key.
      if v_existing.project_id      is distinct from p_project_id
         or v_existing.provider     is distinct from p_provider
         or v_existing.operation    is distinct from p_operation
         or p_estimated_sek > v_existing.estimated_sek then
        return query select false, v_existing.id, 'replay_identity_mismatch'::text,
                            null::numeric, null::numeric, null::numeric, null::numeric, null::text;
        return;
      end if;

      if v_existing.status = 'open'
         and (v_existing.created_at > now() - make_interval(mins => p_stale_minutes)
              -- M0: a reservation whose provider dispatch MAY have happened is in
              -- flight for as long as it is open. Time passing proves nothing.
              or v_existing.dispatched_at is not null) then
        -- ── ONE RESERVATION AUTHORISES ONE DISPATCH ─────────────────────────
        -- REFUSED. A reservation of 30 SEK holds 30 SEK of headroom; handing it
        -- to a second caller would authorise two 30 SEK provider calls against
        -- it, which is an under-reservation and a ceiling bypass. Budget
        -- idempotency is not provider-dispatch idempotency, and this function
        -- can only promise the first.
        return query select false, v_existing.id, 'replay_in_flight'::text,
                            null::numeric, null::numeric, null::numeric, null::numeric, null::text;
      elsif v_existing.status = 'open' then
        -- ── STALE-OPEN: ALSO REFUSED, and this is the load-bearing part ─────
        -- A visibility timeout proves only that no lifecycle progress has been
        -- OBSERVED. It does not prove the original provider request never
        -- executed, or that it is not still executing. An earlier draft
        -- re-decided a stale reservation against current ceilings and returned
        -- it as allowed; that still let one reservation authorise a second
        -- dispatch whenever the first call outlived p_stale_minutes.
        --
        -- The reservation is released — it has already stopped counting toward
        -- headroom, and leaving it open would let it silently start counting
        -- again on a later read. A caller that genuinely wants to spend again
        -- must mint a NEW key, which is a new reservation, honestly accounted.
        --
        -- A safe replay path needs a real dispatch claim, or provider-side
        -- idempotency for the exact request. Until one exists, ZERO replay
        -- states return allowed, which is why runtime keys stay dormant.
        -- M0: reached only for an UNDISPATCHED reservation (a dispatched one is
        -- in flight above), and the predicate restates it so this UPDATE can
        -- never release spend that may have reached a provider.
        update public.spend_reservations
           set status = 'released', resolved_at = now(), release_basis = 'replay_stale_undispatched'
         where id = v_existing.id and dispatched_at is null;
        return query select false, v_existing.id, 'replay_stale'::text,
                            null::numeric, null::numeric, null::numeric, null::numeric, null::text;
      elsif v_existing.status = 'settled' then
        return query select false, v_existing.id, 'replay_settled'::text,
                            null::numeric, null::numeric, null::numeric, null::numeric, null::text;
      else
        return query select false, v_existing.id, 'replay_released'::text,
                            null::numeric, null::numeric, null::numeric, null::numeric, null::text;
      end if;
      return;
    end if;
  end if;

  -- Fail closed on either authority being absent. An unconfigured budget is not
  -- an unlimited budget, and an absent platform ceiling is not "no ceiling".
  select exists (select 1 from public.project_budgets b
                  where b.project_id = p_project_id and b.monthly_sek is not null),
         exists (select 1 from public.platform_config c
                  where c.id = 1 and c.global_daily_sek is not null
                    and c.global_weekly_sek is not null and c.global_monthly_sek is not null)
    into v_has_proj, v_has_glob;

  if not v_has_proj then
    return query select false, null::uuid, 'no_budget_configured',
                        null::numeric, null::numeric, null::numeric, null::numeric, null::text;
    return;
  end if;
  if not v_has_glob then
    return query select false, null::uuid, 'no_global_budget_configured',
                        null::numeric, null::numeric, null::numeric, null::numeric, null::text;
    return;
  end if;

  -- The TIGHTEST configured scope decides, and is named in the verdict so an
  -- operator sees WHICH ceiling refused rather than only that one did.
  select s.scope, s.limit_sek, s.spent_sek, s.held_sek, s.remaining_sek
    into v_scope, v_lim, v_spent, v_held, v_rem
    from public.budget_scope_state(p_project_id, p_stale_minutes) s
   order by s.remaining_sek asc
   limit 1;


  -- Review-only proposed Bedrock pool. Both existing advisory locks were
  -- taken at function entry (project then PLATFORM). This cross-project
  -- read + new reservation are ONE serialized transaction.
  if p_provider = 'aws-bedrock' then
    select c.atlas_bedrock_monthly_sek
      into v_aws_limit
      from public.platform_config c where c.id=1;
    -- NULL / ZERO means no owner-approved monthly AWS pool: NEVER dispatch.
    if v_aws_limit is null or v_aws_limit <= 0 then
      return query select false,null::uuid,'no_global_budget_configured'::text,
        null::numeric,null::numeric,null::numeric,null::numeric,
        'atlas_bedrock_monthly'::text;
      return;
    end if;

    v_month_start := date_trunc('month',now() at time zone 'Europe/Stockholm')
      at time zone 'Europe/Stockholm';
    v_month_end := (date_trunc('month',now() at time zone 'Europe/Stockholm')
      + interval '1 month') at time zone 'Europe/Stockholm';

    -- GROSS settled spend, not net/refunded spend. No outside-project rows
    -- except the exact provider tag; all projects share the same cap.
    select coalesce(sum(greatest(e.cost_sek,0)),0)
      into v_aws_spent
      from public.cost_events e
     where e.provider='aws-bedrock'
       and e.created_at >= v_month_start and e.created_at < v_month_end;

    -- M0: fresh undispatched OPEN + ALL potentially dispatched OPEN, including
    -- one carried across a month boundary. Never refund a possibly sent call.
    select coalesce(sum(r.estimated_sek),0)
      into v_aws_held
      from public.spend_reservations r
     where r.provider='aws-bedrock' and r.status='open'
       and (
         (r.dispatched_at is null
           and r.created_at >= v_month_start
           and r.created_at < v_month_end
           and r.created_at > now()-make_interval(mins=>p_stale_minutes))
         or
         (r.dispatched_at is not null and r.created_at < v_month_end)
       );
    v_aws_rem := least(v_aws_limit,
      v_aws_limit - v_aws_spent - v_aws_held);
    if v_aws_rem < v_rem then
      v_scope := 'atlas_bedrock_monthly';
      v_lim := v_aws_limit;
      v_spent := v_aws_spent;
      v_held := v_aws_held;
      v_rem := v_aws_rem;
    end if;
  end if;

  -- Atlas premium TTS is an independent optional scope on the SAME reservation.
  -- Existing locks serialize concurrent reservations across projects.
  if p_provider = 'elevenlabs' and p_operation = 'Atlas premium speech v1' then
    select c.atlas_premium_voice_monthly_sek into v_voice_limit
      from public.platform_config c where c.id=1;
    if v_voice_limit is null or v_voice_limit <= 0 or v_voice_limit > 50 then
      return query select false,null::uuid,'no_global_budget_configured'::text,
        null::numeric,null::numeric,null::numeric,null::numeric,'atlas_premium_voice_monthly'::text;
      return;
    end if;
    v_voice_month_start := date_trunc('month',now() at time zone 'Europe/Stockholm') at time zone 'Europe/Stockholm';
    v_voice_month_end := (date_trunc('month',now() at time zone 'Europe/Stockholm') + interval '1 month') at time zone 'Europe/Stockholm';
    -- Use immutable reservation identity, not a mutable cost-event description.
    -- Count gross settlement amounts, including ceiling settlement on uncertainty.
    -- Both aggregates MUST share one PostgreSQL statement snapshot: a
    -- settlement may commit between statements even under the reserve lock.
    select
      (select coalesce(sum(greatest(e.cost_sek,0)),0)
       from public.cost_events e join public.spend_reservations r on r.id=e.reservation_id
       where r.provider='elevenlabs' and r.operation='Atlas premium speech v1'
         and e.created_at >= v_voice_month_start and e.created_at < v_voice_month_end),
      (select coalesce(sum(r.estimated_sek),0)
       from public.spend_reservations r
       where r.provider='elevenlabs' and r.operation='Atlas premium speech v1' and r.status='open'
         and (r.dispatched_at is not null or r.created_at > now()-make_interval(mins=>p_stale_minutes)))
    into v_voice_spent, v_voice_held;
    v_voice_rem := least(v_voice_limit, v_voice_limit-v_voice_spent-v_voice_held);
    if v_rem is null or v_voice_rem < v_rem then
      v_scope := 'atlas_premium_voice_monthly';
      v_lim := v_voice_limit; v_spent := v_voice_spent; v_held := v_voice_held; v_rem := v_voice_rem;
    end if;
  end if;

  -- The Prompt's OpenAI reserve only. Use existing transaction locks and one
  -- snapshot, so a reservation transitioning to settled never goes uncounted.
  if v_prompt_image_scope then
    v_prompt_image_local_month := date_trunc('month', clock_timestamp() at time zone 'Europe/Stockholm');
    v_prompt_image_month_start := v_prompt_image_local_month at time zone 'Europe/Stockholm';
    v_prompt_image_month_end := (v_prompt_image_local_month + interval '1 month') at time zone 'Europe/Stockholm';
    select
      coalesce(sum(greatest(coalesce(r.actual_sek, r.estimated_sek), 0))
        filter (where r.status = 'settled'
          and (r.resolved_at is null or (r.resolved_at >= v_prompt_image_month_start and r.resolved_at < v_prompt_image_month_end))), 0),
      coalesce(sum(r.estimated_sek) filter (where r.status = 'open'), 0)
    into v_prompt_image_settled, v_prompt_image_open
    from public.spend_reservations r
    where r.project_id = p_project_id
      and r.provider = p_provider
      and r.operation = p_operation
      and (r.status = 'open' or (r.status = 'settled' and (r.resolved_at is null or r.resolved_at >= v_prompt_image_month_start)));
    -- Open holds keep counting across month boundaries and require an
    -- explicit lifecycle release, not just elapsed time, to free headroom.
    v_prompt_image_headroom := v_prompt_image_limit - v_prompt_image_settled - v_prompt_image_open;
    if v_rem is null or v_prompt_image_headroom < v_rem then
      v_scope := 'prompt_openai_image_monthly';
      v_lim := v_prompt_image_limit;
      v_spent := v_prompt_image_settled;
      v_held := v_prompt_image_open;
      v_rem := v_prompt_image_headroom;
    end if;
  end if;

  insert into public.spend_reservations (project_id, estimated_sek, provider, operation,
                                         idempotency_key, status, release_basis)
  values (p_project_id, p_estimated_sek, p_provider, p_operation, p_idempotency_key,
          case when p_estimated_sek <= v_rem then 'open' else 'released' end,
          case when p_estimated_sek <= v_rem then null else 'refused_at_reserve' end)
  returning id into v_id;

  if p_estimated_sek <= v_rem then
    return query select true, v_id, 'ok'::text, v_lim, v_spent, v_held, v_rem, v_scope;
  else
    return query select false, v_id, 'budget_exceeded'::text, v_lim, v_spent, v_held, v_rem, v_scope;
  end if;
end $function$;

CREATE OR REPLACE FUNCTION public.budget_open_override_reservation(p_project_id uuid, p_estimated_sek numeric, p_provider text DEFAULT NULL::text, p_operation text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_id uuid;
begin
  if p_project_id is null or p_estimated_sek is null
     or p_estimated_sek in ('NaN'::numeric, 'Infinity'::numeric, '-Infinity'::numeric)
     or p_estimated_sek < 0 then
    raise exception 'a project and a finite, non-negative estimate are required' using errcode = '22023';
  end if;
  -- This owner-approved image limit cannot be bypassed by advisory mode.
  if p_project_id = 'a8a1b1f6-c222-4893-9399-b1fb3bc2fa52'::uuid
      and p_provider = 'openai'
      and p_operation = 'Generate Prompt OpenAI reserve scene' then
    raise exception 'The Prompt OpenAI image reserve requires a strict monthly budget reservation' using errcode = '22023';
  end if;
  insert into public.spend_reservations (project_id, estimated_sek, provider, operation, status, advisory_override)
  values (p_project_id, p_estimated_sek, p_provider, p_operation, 'open', true)
  returning id into v_id;
  return v_id;
end $function$;

-- Keep scope/period in a dedicated name for denied-reservation diagnostics.
notify pgrst, 'reload schema';
