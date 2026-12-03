/**
 * lib/media/job/dispatch.ts — deciding what a failed dispatch PROVES.
 *
 * ── THE ONE JUDGEMENT THIS FILE MAKES ──────────────────────────────────────
 * `fetch` rejects for two categories of reason that look identical to a `catch`:
 *
 *   BEFORE any application bytes reach the vendor — DNS did not resolve, the
 *   connection was refused, the TLS handshake failed. Nothing was created, and
 *   nothing was billed.
 *
 *   AFTER the request was written — the socket reset mid-response, the deadline
 *   fired, the body did not parse. The vendor may have accepted the job, started
 *   work, and charged for it.
 *
 * Both surface as `TypeError: fetch failed`. Treating them the same is how a
 * timeout becomes a second paid generation, and it is the exact defect PR9d
 * removed from the workflow drain. So this module classifies, conservatively,
 * and defaults to the ambiguous answer whenever it cannot prove the safe one.
 *
 * ── WHY THE DEFAULT IS "AMBIGUOUS" AND NOT "SAFE" ──────────────────────────
 * The cost of being wrong is asymmetric. Calling an ambiguous failure ambiguous
 * costs an operator one manual check. Calling it safe costs a duplicated paid
 * generation and, worse, an asset nobody knows exists. So the allowlist below is
 * of failures that PROVE no connection carried data, and everything not on it is
 * ambiguous — including failures that are probably harmless.
 *
 * ── WHERE THE STRONGEST SIGNAL COMES FROM ──────────────────────────────────
 * Not from inspecting an error at all: from POSITION. A refusal raised before
 * `fetch` is called — a gate refusal, a missing credential, an unsupported
 * capability, a body that would not serialise — is structurally pre-send, and no
 * error inspection is needed to know it. `classifyTransportFailure` is only for
 * the narrow window in which `fetch` itself throws.
 *
 * PURE: no I/O. It reads an already-thrown value and returns a classification.
 */

import { types as utilTypes } from 'node:util'
import type { DispatchObservation } from '@/lib/workflows/action-outcome'
import type { MediaProviderErrorShape } from '@/lib/media/providers/types'
import type { RemoteOperationId } from './identity'

// ── The dispatch result ──────────────────────────────────────────────────────

/**
 * What one attempted remote creation produced. Four shapes, matching the four
 * genuinely different things that can happen.
 *
 * A discriminated union rather than "a job ref, or an exception": the ambiguous
 * case is not an error condition to be thrown past, it is a RESULT the caller
 * has to persist. Modelling it as a throw is how it ends up in a generic catch
 * beside the failures it must never be confused with.
 */
export type MediaDispatchResult =
  /** A. The vendor accepted it and named it. The remote life begins. */
  | { kind: 'accepted'; remoteOperationId: RemoteOperationId; acceptedAt: string }
  /**
   * B. The provider completed synchronously and handed back the output.
   *
   * MuAPI never does this — `POST /api/v1/{model}` returns a `request_id` and
   * nothing else. The variant exists so that a genuinely synchronous provider
   * does not have to be dressed up as a remote job with an invented id, which
   * would make every reader downstream handle a job that was never a job.
   */
  | { kind: 'completed_inline'; assets: readonly { url: string }[]; completedAt: string }
  /** C. Proven not created: nothing was sent, or the vendor answered no. */
  | { kind: 'definitely_failed'; observation: Extract<DispatchObservation, 'not_dispatched' | 'remote_rejected'>; error: MediaProviderErrorShape }
  /** D. Unknown. A remote operation may exist. NEVER retried automatically. */
  | { kind: 'unknown'; observation: Extract<DispatchObservation, 'response_lost' | 'confirmed_evidence_failed' | 'partially_applied'>; error: MediaProviderErrorShape; detail: string }

/** The observation a dispatch result carries, for the state machine. */
export function observationForDispatch(result: MediaDispatchResult): DispatchObservation {
  switch (result.kind) {
    case 'accepted':          return 'remote_confirmed'
    case 'completed_inline':  return 'remote_confirmed'
    case 'definitely_failed': return result.observation
    case 'unknown':           return result.observation
  }
}

// ── The ambiguous-dispatch error ─────────────────────────────────────────────

/**
 * A CREATION whose outcome cannot be determined — thrown by a governed adapter.
 *
 * ── WHY THIS TYPE HAS TO EXIST ─────────────────────────────────────────────
 * `lib/cost/governed-spend.ts` publishes exactly one structured claim an adapter
 * can make about a failed dispatch: `ProviderNotDispatchedError`, meaning "I can
 * prove nothing was billed". It has no counterpart, so an adapter that could
 * NOT prove it had only a plain `Error` — and a plain `Error` says nothing a
 * caller can act on.
 *
 * That asymmetry is what let `image-client.ts` throw the wrong one. The safe
 * claim was the only claim available, so every thrown `fetch` got it, including
 * the resets and fired deadlines that are the whole reason the distinction
 * matters. This is the missing half of the pair.
 *
 * ── WHAT IT MEANS TO EACH LAYER ────────────────────────────────────────────
 *   `withGovernedSpend` — not a `ProviderNotDispatchedError`, so it SETTLES.
 *     Correct, and unchanged: ambiguity is not a refund.
 *   a retry loop        — `retry-authority.ts` reads it as "a side effect may
 *     exist", which forbids repeating the whole operation.
 *
 * ── WHY IT LIVES HERE ──────────────────────────────────────────────────────
 * This module already owns the question ("deciding what a failed dispatch
 * PROVES") and the vocabulary (`DispatchObservation`). Putting the error beside
 * `classifyTransportFailure` keeps the judgement and the way of reporting it in
 * one place, and keeps it out of `lib/cost`, which the retry layer must not
 * import.
 *
 * It is deliberately NOT provider-specific: no vendor is named, and any governed
 * adapter that cannot prove its dispatch failed can throw it.
 */
export class ProviderDispatchUnknownError extends Error {
  /** What the failure actually proved. Never `not_dispatched` — that is the sibling. */
  readonly observation: Extract<DispatchObservation, 'response_lost' | 'confirmed_evidence_failed' | 'partially_applied'>
  readonly provider: string
  readonly cause: unknown

  constructor(args: {
    provider: string
    observation: Extract<DispatchObservation, 'response_lost' | 'confirmed_evidence_failed' | 'partially_applied'>
    detail: string
    cause?: unknown
  }) {
    super(`[${args.provider}] dispatch outcome unknown (${args.observation}): ${args.detail}`
      + ' — a paid operation may exist; this call must not be repeated automatically.')
    this.name = 'ProviderDispatchUnknownError'
    this.observation = args.observation
    this.provider = args.provider
    this.cause = args.cause
  }
}

// ── Transport classification ─────────────────────────────────────────────────

/**
 * System error codes that PROVE no application data reached the vendor.
 *
 * Every one of these is raised while establishing the connection, before a
 * single byte of the request body can be written:
 *
 *   ENOTFOUND / EAI_AGAIN     DNS never resolved a host to connect to.
 *   ECONNREFUSED              the peer actively refused the TCP connection.
 *   EHOSTUNREACH/ENETUNREACH  no route existed.
 *   ERR_INVALID_URL           there was nothing to connect to.
 *   TLS failures              the handshake precedes application data entirely.
 *
 * ECONNRESET is deliberately ABSENT. A reset can arrive during the handshake
 * (safe) or after the request was written and while the vendor was working
 * (catastrophic to assume safe), and nothing in the error distinguishes them.
 * ETIMEDOUT is absent for the same reason.
 */
const PROVES_NOT_SENT: readonly string[] = [
  'ENOTFOUND',
  'EAI_AGAIN',
  'ECONNREFUSED',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'ERR_INVALID_URL',
  'ERR_TLS_CERT_ALTNAME_INVALID',
  'CERT_HAS_EXPIRED',
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  'SELF_SIGNED_CERT_IN_CHAIN',
]

/** Inspect bounded data descriptors, never getters, iterator hooks or proxies.
 * Inherited error names are standard; all other evidence must be own data.
 * Native, cross-realm and plain aggregates share the same dense-array contract.
 */
const ABSENT_TRANSPORT_FIELD = Symbol('absent transport field')

function transportField(value: object, key: string, inheritedName = false): unknown {
  let obj: object | null = value
  for (let depth = 0; obj !== null && depth <= 8; depth++) {
    if (utilTypes.isProxy(obj)) throw new Error('opaque transport evidence')
    const field = Object.getOwnPropertyDescriptor(obj, key)
    if (field) {
      if (!Object.hasOwn(field, 'value') || (depth > 0 && !inheritedName)) {
        throw new Error('non-data transport evidence')
      }
      return field.value
    }
    obj = Object.getPrototypeOf(obj) as object | null
  }
  if (obj !== null) throw new Error('incomplete transport evidence')
  return ABSENT_TRANSPORT_FIELD
}

/** All branches must support non-dispatch. This still assumes a single physical
 * request, without redirects or earlier implicit attempts. The caller must
 * enforce that contract; an error object cannot prove those conditions.
 */
function transportProof(err: unknown): string | null {
  const absent = ABSENT_TRANSPORT_FIELD
  const seen = new Set<object>()
  let remaining = 32
  function visit(value: unknown, depth: number): string | null {
    if (depth > 6 || --remaining < 0 || !value || typeof value !== 'object' ||
        seen.has(value) || utilTypes.isProxy(value) || Array.isArray(value)) return null
    seen.add(value)
    const name = transportField(value, 'name', true)
    const code = transportField(value, 'code')
    const cause = transportField(value, 'cause')
    const errors = transportField(value, 'errors')
    const marker = transportField(value, 'mayHaveDispatched')
    if (marker !== absent && marker !== false) return null
    for (const key of ['response', 'status', 'statusCode', 'observation', 'dispatchObservation']) {
      if (transportField(value, key) !== absent) return null
    }
    if (name !== absent && (typeof name !== 'string' || !['Error', 'TypeError', 'AggregateError', 'SystemError'].includes(name))) return null
    let proof: string | null = null
    if (code !== absent) {
      if (typeof code !== 'string' || !PROVES_NOT_SENT.includes(code)) return null
      proof = code
    }
    if (cause !== absent) {
      const nested = visit(cause, depth + 1)
      if (!nested) return null
      proof ??= nested
    }
    if (errors !== absent || name === 'AggregateError') {
      if (!errors || typeof errors !== 'object' || utilTypes.isProxy(errors) || !Array.isArray(errors)) return null
      const length = Object.getOwnPropertyDescriptor(errors, 'length')
      if (!length || !Object.hasOwn(length, 'value') || !Number.isInteger(length.value) ||
          length.value < 1 || length.value > 32) return null
      // Indexed own data entries, not the user-overridable iterator.
      for (let index = 0; index < length.value; index++) {
        const entry = Object.getOwnPropertyDescriptor(errors, String(index))
        if (!entry || !Object.hasOwn(entry, 'value')) return null
        const nested = visit(entry.value, depth + 1)
        if (!nested) return null
        proof ??= nested
      }
    }
    return proof
  }
  try { return visit(err, 0) } catch { return null }
}


export type TransportVerdict =
  /** Proven: the request never reached the vendor. */
  | { sent: false; code: string }
  /** Not proven. The vendor may have received, accepted and started the work. */
  | { sent: 'unknown'; detail: string }

/**
 * Did this thrown `fetch` failure leave the machine?
 *
 * Answers `false` only on positive proof; `'unknown'` otherwise. There is no
 * `true` — a fetch that threw never produced a response, so "definitely sent AND
 * definitely received" is not a state this function can observe.
 */
export function classifyTransportFailure(err: unknown): TransportVerdict {
  const proof = transportProof(err)
  if (proof) return { sent: false, code: proof }
  return { sent: 'unknown', detail: 'transport evidence is absent, incomplete or ambiguous; the provider may have accepted the request' }
}

/**
 * Does an HTTP status the vendor ACTUALLY RETURNED prove no job was created?
 *
 * 4xx — including 429 — is the vendor answering. It parsed the request, decided
 * against it, and did no work. Safe.
 *
 * 5xx is NOT safe, and this is the branch most likely to be "simplified" later.
 * A 502 or 504 is usually produced by a gateway IN FRONT of the service; the
 * service behind it may have accepted the job, enqueued it and begun billing
 * before the gateway gave up waiting. The status therefore proves only that
 * something between Omnira and the work failed, which is exactly UNKNOWN.
 */
export function statusProvesNotCreated(status: number): boolean {
  return status >= 400 && status < 500
}
