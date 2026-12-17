/**
 * lib/cost/budget-gate.ts — PR9b: refuse spend BEFORE it happens.
 *
 * ── WHAT WAS WRONG ──────────────────────────────────────────────────────────
 * Omnira spends real money — $22.14 in the last 30 days — and `project_budgets`
 * has held per-project monthly limits since June with exactly one reader: a
 * progress bar. `cost_events` records spend afterwards, and `track.ts` states
 * outright that it "NEVER throws and NEVER blocks". A runaway loop would bill
 * until a human happened to look at a chart.
 *
 * Familje-Stunden's canonical runbook makes this a hard gate —
 * `no_spend_without_approval`. That has two halves: a reported cost estimate
 * before the call, and human approval. This module is the ESTIMATE half. The
 * approval half is the authorization layer applied to FINANCIAL actions and is
 * deliberately not implemented here — a passing budget check is not consent.
 *
 * ── RESERVE → CALL → SETTLE ────────────────────────────────────────────────
 * Checking `sum(cost_events)` before a call cannot work: a call's cost is only
 * known once it returns, so N concurrent callers would each see the same low
 * total and all proceed. The reservation is taken first and counts as spent, so
 * concurrent callers see each other. It is released if the call never happened
 * and settled once the real cost lands.
 *
 * ── G2: SIX SCOPES, ONE VERDICT ────────────────────────────────────────────
 * The SQL now evaluates project daily/weekly/monthly and platform
 * daily/weekly/monthly under one lock pair, and returns the TIGHTEST. Nothing
 * in this file computes a limit — it forwards a verdict, which is what keeps
 * exactly one budget authority.
 *
 * ── ADVISORY BY DEFAULT FOR BUDGET POLICY ──────────────────────────────────
 * `H1_SPEND_GATE` (default OFF) controls budget ceiling enforcement only.
 * A replay refusal is ALWAYS hard, because it may refer to a live reservation
 * owned by a different caller; no replay state may authorize a second dispatch.
 * SQL always
 * returns the honest verdict and always records the reservation, so advisory mode
 * produces real accounting instead of a guess about what would have happened, and
 * enforcement is later a flag flip with no schema or code change. This matters
 * because the gate wraps a live pipeline: `ai-media-automation` runs daily and is
 * already at ~33% of its budget, so switching straight to hard refusal would risk
 * breaking working automation on a number nobody has validated yet.
 *
 * ── NEVER THROWS ───────────────────────────────────────────────────────────
 * Same contract as the rest of lib/cost. A gate that crashes the pipeline it
 * guards is worse than the problem. A DB failure is reported as `unavailable`;
 * whether that blocks is the caller's decision, and in advisory mode it never does.
 */

import 'server-only'

import { createAdminClient } from '@/lib/supabase/admin'
import { getRates } from './rates'
import { isSpendGateEnforced } from './spend-gate-flag'
import type { MeteredCostRow } from './spend-meter'
import type { CeilingBasis, RateSnapshot } from './spend-ceiling'

export { isSpendGateEnforced }

export type SpendRefusal =
  /** No budget row. Fail closed: unconfigured is NOT unlimited. */
  | 'no_budget_configured'
  /** G2: no platform ceiling. An absent global limit is never "no limit". */
  | 'no_global_budget_configured'
  | 'budget_exceeded'
  | 'invalid_estimate'
  /** G2 replay: another dispatch may be live on this reservation. */
  | 'replay_in_flight'
  /** G2 replay: the reservation aged out; a dispatch may still be running. */
  | 'replay_stale'
  /** G2 replay: the key names a different project/provider/operation/estimate. */
  | 'replay_identity_mismatch'
  /** G2 replay: the spend already completed. A repeat is a NEW spend. */
  | 'replay_settled'
  /** G2 replay: previously refused or never dispatched. The key is spent. */
  | 'replay_released'
  /** The gate itself could not be consulted — never confused with "allowed". */
  | 'unavailable'

/**
 * Which ceiling decided. G2 evaluates six scopes and reports the tightest, so a
 * refusal says WHICH limit refused rather than only that one did.
 */
export type BudgetScope =
  | 'project_daily' | 'project_weekly' | 'project_monthly'
  | 'global_daily'  | 'global_weekly'  | 'global_monthly'
  | 'atlas_premium_voice_monthly'

export interface SpendVerdict {
  /** Whether the caller may proceed, AFTER applying the enforcement flag. */
  allowed: boolean
  /** What the budget actually said, regardless of enforcement. */
  wouldAllow: boolean
  /** True when a refusal was overridden because enforcement is off. */
  advisoryOverride: boolean
  /**
   * `ok` is the ONLY allowed verdict. Every replay state refuses: an existing key
   * can never authorise a second provider dispatch, because no state of a
   * reservation can be shown free for one — fresh means a call may be live,
   * stale means only that none was OBSERVED finishing.
   */
  reason: 'ok' | SpendRefusal
  reservationId: string | null
  budgetSek: number | null
  committedSek: number | null
  reservedSek: number | null
  headroomSek: number | null
  /** The tightest configured scope — the one the verdict was decided on. */
  bindingScope: BudgetScope | null
}

/** Reusing an idempotency key never grants a second provider dispatch. */
const REPLAY_REFUSALS: readonly SpendRefusal[] = [
  'replay_in_flight', 'replay_stale', 'replay_settled',
  'replay_released', 'replay_identity_mismatch',
]

export function isReplayRefusal(reason: SpendVerdict['reason']): boolean {
  return (REPLAY_REFUSALS as readonly string[]).includes(reason)
}

function verdict(p: Partial<SpendVerdict> & { wouldAllow: boolean; reason: SpendVerdict['reason'] }): SpendVerdict {
  const enforced = isSpendGateEnforced()
  // Dispatch safety is never advisory: a replay may name another live caller's reservation.
  const hardRefusal = isReplayRefusal(p.reason)
  return {
    allowed: !hardRefusal && (p.wouldAllow || !enforced),
    wouldAllow: p.wouldAllow,
    advisoryOverride: !p.wouldAllow && !enforced && !hardRefusal,
    reason: p.reason,
    reservationId: p.reservationId ?? null,
    budgetSek: p.budgetSek ?? null,
    committedSek: p.committedSek ?? null,
    reservedSek: p.reservedSek ?? null,
    headroomSek: p.headroomSek ?? null,
    bindingScope: p.bindingScope ?? null,
  }
}

export interface ReserveInput {
  projectId: string
  estimatedSek: number
  /** Two retries of the same logical spend must reserve once, not twice. */
  idempotencyKey?: string
  provider?: string
  operation?: string
}

/** Take a reservation. Never throws. */
export async function reserveSpend(input: ReserveInput): Promise<SpendVerdict> {
  try {
    const db = createAdminClient() as any
    const { data, error } = await db.rpc('budget_reserve', {
      p_project_id: input.projectId,
      p_estimated_sek: input.estimatedSek,
      p_idempotency_key: input.idempotencyKey ?? null,
      p_provider: input.provider ?? null,
      p_operation: input.operation ?? null,
    })
    if (error) return verdict({ wouldAllow: false, reason: 'unavailable' })
    const row = Array.isArray(data) ? data[0] : data
    if (!row) return verdict({ wouldAllow: false, reason: 'unavailable' })
    return verdict({
      wouldAllow: row.allowed === true,
      reason: row.reason,
      reservationId: row.reservation_id ?? null,
      budgetSek: row.budget_sek === null ? null : Number(row.budget_sek),
      committedSek: row.committed_sek === null ? null : Number(row.committed_sek),
      reservedSek: row.reserved_sek === null ? null : Number(row.reserved_sek),
      headroomSek: row.headroom_sek === null ? null : Number(row.headroom_sek),
      bindingScope: (row.binding_scope ?? null) as BudgetScope | null,
    })
  } catch {
    return verdict({ wouldAllow: false, reason: 'unavailable' })
  }
}

// ── M0: dispatch intent, durable settlement, proven-not-dispatched release ──
//
// The lifecycle a governed call drives (see `withGovernedSpend`):
//
//   reserve → markSpendDispatchIntent → FINAL stop check → provider call
//           → settleSpend (durable: cost rows + settled, one transaction)
//
// Once intent is marked the reservation counts as held until it is settled,
// however old it gets, and only the dispatcher holding the intent's token can
// release it — on the canonical proven-not-dispatched path. A failure of any of
// these calls leaves the reservation counted: uncertainty over-counts, it never
// removes spend from budget or Survival authority.

/**
 * Accounting-only reservation for a dispatch whose budget refusal was
 * overridden in advisory mode (H1_SPEND_GATE off). Changes no verdict; makes the
 * overridden spend durably accountable. Null when it could not be opened.
 */
export async function openOverrideReservation(input: ReserveInput): Promise<string | null> {
  try {
    const db = createAdminClient() as any
    const { data, error } = await db.rpc('budget_open_override_reservation', {
      p_project_id: input.projectId,
      p_estimated_sek: input.estimatedSek,
      p_provider: input.provider ?? null,
      p_operation: input.operation ?? null,
    })
    if (error || typeof data !== 'string') return null
    return data
  } catch {
    return null
  }
}

/**
 * From here on the provider MAY be called. Records WHY the held amount is a hard
 * ceiling (`ceilingBasis`) alongside the intent. Returns false when intent could
 * not be durably recorded — the caller must then not dispatch. Never throws.
 */
export async function markSpendDispatchIntent(
  reservationId: string, dispatchToken: string, ceilingBasis: CeilingBasis, rates?: RateSnapshot,
): Promise<boolean> {
  try {
    const db = createAdminClient() as any
    const { data, error } = await db.rpc('budget_mark_dispatch_intent', {
      p_reservation_id: reservationId, p_dispatch_token: dispatchToken, p_ceiling_basis: ceilingBasis,
      p_usd_sek: typeof rates?.usd_sek === 'number' && Number.isFinite(rates.usd_sek) && rates.usd_sek > 0 ? rates.usd_sek : null,
    })
    return !error && data === true
  } catch {
    return false
  }
}

export type SettlementKind = 'metered' | 'estimate_ambiguous' | 'estimate_unmetered'

export interface SpendSettlement {
  /** The token `markSpendDispatchIntent` recorded. Only its holder may settle. */
  readonly dispatchToken: string
  readonly kind: SettlementKind
  /** Metered usage rows (`kind = 'metered'`); empty for the estimate kinds. */
  readonly rows: readonly MeteredCostRow[]
}

export interface SettlementOutcome {
  /** True once the reservation is settled (by this call or an earlier one). */
  readonly settled: boolean
  readonly result: 'settled' | 'already_settled' | 'failed'
  readonly settledSek: number | null
  /** Metered cost exceeded the reserved HARD ceiling: a bound proof failed. Recorded honestly. */
  readonly ceilingExceeded: boolean
}

/**
 * The call may have been billed: write its authoritative cost and settle, in ONE
 * transaction (`budget_settle_recorded`). Never throws.
 *
 * On failure the reservation stays open with dispatch intent — counted as held
 * at its hard ceiling in every current window — and the reconciler settles it later. One
 * retry covers a lost response: a settlement that had already committed answers
 * `already_settled` and writes nothing.
 */
export async function settleSpend(reservationId: string | null, settlement: SpendSettlement): Promise<SettlementOutcome> {
  const failed: SettlementOutcome = { settled: false, result: 'failed', settledSek: null, ceilingExceeded: false }
  if (!reservationId) return failed
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      const db = createAdminClient() as any
      const { data, error } = await db.rpc('budget_settle_recorded', {
        p_reservation_id: reservationId,
        p_dispatch_token: settlement.dispatchToken,
        p_kind: settlement.kind,
        p_rows: settlement.rows,
      })
      if (error) {
        console.error(`[budget] durable settlement failed (attempt ${attempt}); reservation ${reservationId} `
          + 'stays counted at its estimate:', error.message ?? error)
        continue
      }
      const row = Array.isArray(data) ? data[0] : data
      if (!row || (row.result !== 'settled' && row.result !== 'already_settled')) continue
      const outcome: SettlementOutcome = {
        settled: true,
        result: row.result,
        settledSek: row.settled_sek === null || row.settled_sek === undefined ? null : Number(row.settled_sek),
        ceilingExceeded: row.ceiling_exceeded === true,
      }
      if (outcome.ceilingExceeded) {
        console.error(`[budget] metered cost ${outcome.settledSek} SEK EXCEEDED the hard ceiling `
          + `${row.ceiling_sek} SEK for reservation ${reservationId} — a ceiling proof is broken; `
          + 'recorded at the real figure.')
      }
      return outcome
    } catch (e) {
      console.error(`[budget] durable settlement threw (attempt ${attempt}); reservation ${reservationId} `
        + 'stays counted at its estimate:', e instanceof Error ? e.message : e)
    }
  }
  return failed
}

/**
 * The provider was NOT called. Never throws.
 *
 * Without a token this is the pre-intent release: the database refuses it for a
 * reservation with dispatch intent, which then keeps counting. With the
 * dispatcher's token it is the canonical proven-not-dispatched release — the
 * final stop check refused, governance refused admission, or the adapter threw
 * `ProviderNotDispatchedError`.
 */
export async function releaseSpend(reservationId: string | null, opts: { dispatchToken?: string } = {}): Promise<void> {
  if (!reservationId) return
  try {
    const db = createAdminClient() as any
    if (opts.dispatchToken) {
      await db.rpc('budget_release_undispatched', {
        p_reservation_id: reservationId, p_dispatch_token: opts.dispatchToken,
      })
    } else {
      await db.rpc('budget_release', { p_reservation_id: reservationId })
    }
  } catch { /* best effort: an unreleased reservation over-counts, never under-counts */ }
}

// ── Estimators ───────────────────────────────────────────────────────────────
// All prices come from getRates() — the SAME accessor lib/cost/track.ts uses to
// write cost_events. A second price table here would drift, and the estimate
// would stop matching the figure later recorded.

// M0: these are fixed-unit HARD ceilings — the same units × the same per-unit
// price the metering (`logVoiceCost` / `logImageCost`) records — and they take
// the caller's rate snapshot so ceiling and metering price identically.

export async function estimateVoiceSek(charCount: number, rates?: RateSnapshot): Promise<number> {
  const r = rates ?? await getRates()
  return (charCount / 1000) * (r.elevenlabs_usd_per_1k_chars ?? 0.24) * (r.usd_sek ?? 10.5)
}

export async function estimateImageSek(
  images: number, provider: 'ideogram' | 'gpt_image' = 'ideogram', rates?: RateSnapshot,
): Promise<number> {
  const r = rates ?? await getRates()
  const unit = provider === 'ideogram'
    ? (r.ideogram_v3_usd_per_image ?? 0.08)
    : (r.gpt_image_usd_per_image ?? 0.042)
  return images * unit * (r.usd_sek ?? 10.5)
}
