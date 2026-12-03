/**
 * lib/ai/openai-client.ts — the sanctioned way to reach OpenAI.
 *
 * ── WHY ─────────────────────────────────────────────────────────────────────
 * OpenAI reached Omnira's bill through two ungoverned doors: `lib/ai/runner.ts`
 * held a lazily-constructed SDK client used for chat completions and gpt-image-1
 * generation, and `app/api/chat/tts/route.ts` fetched `api.openai.com` directly
 * for Atlas speech. The audit found the TTS path outside BOTH the budget gate
 * and `cost_events` — it did not appear in the ledger at all, so its spend was
 * invisible even after the fact.
 *
 * Everything here is a thin governed wrapper. Request payloads, retry behaviour,
 * models and response shapes are unchanged; only the boundary is new.
 *
 * ── ESTIMATES ───────────────────────────────────────────────────────────────
 * M0: every reservation is a HARD ceiling. Chat: the model's context window plus
 * n × the request's output cap, priced from the shared `MODEL_PRICING`; a
 * request with no output cap (or other unboundable features) is refused. Images
 * are per-image and speech per character from `cost_rates` — fixed units,
 * priced exactly as the settlement prices them, at the same rate snapshot.
 */

import 'server-only'

import OpenAI from 'openai'

import {verifyQualifiedTextBudget,type QualifiedTextInputBudget,type VerifiedInputCeiling} from '@/lib/cost/qualified-text-budget'
import { logImageCost, logLlmCost, type CostContext } from '@/lib/cost/track'
import { getRates } from '@/lib/cost/rates'
import { currentSpendMeter } from '@/lib/cost/spend-meter'
import {
  containsKey, gptImageCeiling, openAISpeechCeiling, tokenWindowCeiling, type RateSnapshot,
} from '@/lib/cost/spend-ceiling'
export { OPENAI_PER_CHARACTER_SPEECH_RATE_KEYS, gptImageCeiling } from '@/lib/cost/spend-ceiling'
import {
  ProviderNotDispatchedError,
  SpendRefusedError,
  withGovernedSpend,
  resolveGovernedProjectId,
  type ProjectRef,
} from '@/lib/cost/governed-spend'
import {
  admitPhysicalRequest,
  followAsyncIterable, watchExecutionAuthority, composeAbortSignals,
  authorityForRequest, GovernanceDispatchUnknownError, isGovernanceDispatchUnknown,
  type RunBoundAuthority, type AbortReason,
} from '@/lib/governance/execution-signal'
import { createAdminClient } from '@/lib/supabase/admin'
import {
  ProviderDispatchUnknownError,
  classifyTransportFailure,
  statusProvesNotCreated,
} from '@/lib/media/job/dispatch'
import type { ExecutionContract } from '@/lib/governance/execution-stop'

const OPENAI_SPEECH_URL = 'https://api.openai.com/v1/audio/speech'

export interface OpenAIGovernanceContext {
  /** In-memory qualified plain-text grant; JSON/model fields cannot construct it. */
  textInputBudget?:QualifiedTextInputBudget
  /**
   * REQUIRED execution classification — why this work runs and which stop
   * authorities bind it. Propagated to the governed boundary, never defaulted
   * here: this module serves several upstream execution modes, so a default set
   * at this layer would be a guess made far from the only place that knows.
   */
  execution: ExecutionContract
  /**
   * G3C-3C-A. Present only when a CLAIMED RUN owns this call.
   *
   * Absence does NOT mean unwatched — it means CONTRACT_ONLY, derived from
   * `execution` below. A route or cron caller keeps in-flight STOP observation
   * without anyone fabricating a run or a claim for it.
   */
  authority?: RunBoundAuthority
  /**
   * Live flight state for this physical request. Read it AFTER the work is
   * done: a stream's latch can be raised long after the handle returned.
   */
  onFlight?: (flight: { authorityUnavailable: boolean; abortReason: string | null }) => void
  /** Required. Which budget this call is charged to. */
  project: ProjectRef
  operation: string
  agent?: string
  runId?: string | null
  scriptId?: string | null
}

function costContext(ctx: OpenAIGovernanceContext): CostContext {
  return {
    ...('projectId' in ctx.project
      ? { projectId: ctx.project.projectId }
      : { projectSlug: ctx.project.projectSlug }),
    agent: ctx.agent,
    operation: ctx.operation,
    runId: ctx.runId ?? null,
    scriptId: ctx.scriptId ?? null,
  }
}

/** One place the credential is read. */
let _openai: OpenAI | null = null
function raw(): OpenAI {
  // ── G3C-3C-A · maxRetries: 0 ──────────────────────────────────────────────
  // The SDK default is 2, and its retry is INTERNAL RECURSION
  // (`retryRequest → makeRequest(retriesRemaining - 1)`): control never returns
  // here between physical attempts. So a fresh governance check before this call
  // protected attempt 1 and nothing else — a stop or cancel committing after it
  // could not prevent attempts 2 and 3, and no watcher could see them.
  //
  // One invocation, at most one physical attempt. Existing application-level
  // retries are untouched: those re-enter the governed boundary and get a fresh
  // check each time, which is exactly the property the SDK's did not have.
  _openai ??= new OpenAI({ apiKey: process.env.OPENAI_API_KEY, maxRetries: 0, fetchOptions: { redirect: 'error' } })
  return _openai
}

/**
 * Runs ONE raw OpenAI request under in-flight authority.
 *
 * RUN_BOUND when a claimed run owns the call; CONTRACT_ONLY otherwise — never
 * unwatched. The project resolver is injected here, at the adapter, because this
 * module already imports the spend layer and the governance module must not.
 */
/**
 * Anchors a raw-`fetch` flight to BODY completion instead of to headers.
 *
 * ── WHY BODY AND NOT HEADERS ───────────────────────────────────────────────
 * This is not a guess. `app/api/chat/tts/route.ts` does `await res.arrayBuffer()`
 * AFTER `openAISpeech` returns, so at the moment the adapter hands the Response
 * back, the audio is still being transferred. Releasing at headers would stop
 * watching precisely during the part that takes the longest.
 *
 * The Response is rebuilt around a pass-through stream rather than proxied:
 * status, statusText and headers are carried over verbatim, so `res.ok`,
 * `res.status` and `res.arrayBuffer()` behave exactly as before.
 */
function responseBodyLifetime(
  res: Response,
  /**
   * F3. Classifies a failure that happens AFTER headers arrived.
   *
   * A fetch resolving means the response STARTED, not that it finished. The
   * watcher is still live while the body transfers, and a governance abort
   * during that window surfaces as an ordinary `AbortError` from
   * `reader.read()`. Passing that through would lose the provenance entirely —
   * to the caller it would look like a network hiccup rather than the
   * MAY_HAVE_DISPATCHED outcome it is.
   */
  mapError?: (e: unknown) => unknown,
): { response: Response; settled: Promise<void> } {
  const body = res.body
  // No body to follow (error envelopes, and the fetch fakes in the suites):
  // headers ARE the end of the transfer, so the flight is already over.
  if (!body) return { response: res, settled: Promise.resolve() }

  let done!: () => void
  const settled = new Promise<void>(r => { done = r })
  let finished = false
  const finish = () => { if (!finished) { finished = true; done() } }

  // ── D3 · THE READER OWNS THE LOCK, SO THE READER OWNS CANCELLATION ────────
  // `getReader()` locks the body. A later `body.cancel()` on the locked stream
  // throws `TypeError: ReadableStream is locked`, so the abandon path has to go
  // through the reader it was taken with. Hoisted here so `cancel` can reach it.
  const reader = body.getReader()

  const watched = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        for (;;) {
          const chunk = await reader.read()
          if (chunk.done) break
          controller.enqueue(chunk.value)
        }
        controller.close()
      } catch (e) {
        // The consumer surface is what matters: this is the error
        // `res.arrayBuffer()` rejects with.
        controller.error(mapError ? mapError(e) : e)
      } finally {
        finish()
      }
    },
    // A consumer that abandons the body must not strand the watcher — and must
    // not release it early either. `finish()` runs in `finally`, AFTER the
    // underlying cancellation settles: reporting the transfer finished while
    // the socket is still tearing down would end the watch during the very
    // window it exists to cover.
    async cancel(reason) {
      try {
        await reader.cancel(reason)
      } finally {
        reader.releaseLock()
        finish()
      }
    },
  })

  return {
    response: new Response(watched, { status: res.status, statusText: res.statusText, headers: res.headers }),
    settled,
  }
}

function physicalAuthority(ctx: OpenAIGovernanceContext) {
  return authorityForRequest(
    ctx.execution,
    async ref => { const r = await resolveGovernedProjectId(ref); return r.ok ? r.projectId : null },
    ctx.authority,
  )
}

/**
 * ADMIT, then watch, around ONE raw OpenAI request.
 *
 * Admission is not the watcher's first tick: that is a poll interval away, and
 * for any attempt after the first there is no recent boundary check to lean on —
 * an image retry sits through a fifteen-second backoff, and a cancellation
 * landing in that gap must stop attempt two BEFORE it leaves.
 *
 * Refusal throws `PhysicalAdmissionRefusedError`, which the spend boundary
 * releases rather than settles: nothing was dispatched. The adapter writes no
 * lifecycle state — the owning boundary classifies it.
 */
async function governedPhysicalRequest<T>(
  ctx: OpenAIGovernanceContext,
  callerSignal: AbortSignal | undefined,
  run: (signal: AbortSignal) => Promise<T>,
  /**
   * For a stream: the promise that settles at REAL termination.
   *
   * Receives the classifier so the ITERATOR CONSUMER — not merely a detached
   * lifecycle promise — gets the governance outcome. The watcher lives here, so
   * the mapper has to be handed down rather than reconstructed at the call site.
   */
  settledOf?: (value: T, mapError: (e: unknown) => unknown) => Promise<unknown> | undefined,
): Promise<T> {
  const authority = physicalAuthority(ctx)
  await admitPhysicalRequest(() => createAdminClient(), authority, 'openai')

  const watch = watchExecutionAuthority(() => createAdminClient(), authority)
  const composed = composeAbortSignals([watch.signal, callerSignal])
  const release = () => { composed.dispose(); watch.dispose() }
  try {
    const value = await run(composed.signal)
    const settled = settledOf?.(value, e => governanceInFlight(watch, e))
    // A stream's handle is not its end. Hold the watch until the iterator
    // actually terminates — completion, error, abort or an early consumer break.
    //
    // The failure is classified INSIDE the wrapper now, so this `.catch` exists
    // only to keep an already-classified rejection from surfacing as an
    // unhandled one. It runs after classification, never instead of it.
    if (settled) void settled.catch(() => {}).finally(release)
    else release()
    ctx.onFlight?.({
      get authorityUnavailable() { return watch.authorityUnavailable },
      get abortReason() { return watch.abortReason },
    })
    return value
  } catch (e) {
    release()
    throw governanceInFlight(watch, e)
  }
}

/**
 * E1. Classifies a physical failure that happened while a watcher was live.
 *
 * ── THE WATCHER IS THE EVIDENCE, NOT THE ERROR TYPE ────────────────────────
 * The abort reason we attach to the signal does not survive the trip through a
 * provider client. OpenAI wraps it as `APIUserAbortError`, Anthropic and
 * `fetch` produce their own `AbortError`/`APIConnectionError`, and any of them
 * may re-wrap again on the way out. Testing `e instanceof GovernanceAbortError`
 * therefore answers "did the wrapper happen to preserve our class", which is a
 * fact about the SDK, not about governance.
 *
 * `watch.abortReason` is set by OUR watcher at the moment it aborted. If it is
 * non-null, governance fired — whatever shape the rejection arrived in.
 *
 * What comes out is deliberately NOT an admission refusal: the request was
 * already on the wire, so remote work may exist and only the owner can decide
 * what to record. A rejection with no abort reason is left exactly as it was.
 */
function governanceInFlight(watch: { abortReason: AbortReason | null }, e: unknown): unknown {
  const reason = watch.abortReason
  if (!reason) return e
  if (isGovernanceDispatchUnknown(e)) return e
  return new GovernanceDispatchUnknownError('openai', reason, e)
}

/** Rejected before any work happened, so releasing the reservation is defensible. */
function provablyNotBilled(e: unknown): boolean {
  const status = (e as { status?: unknown })?.status ?? (e as { response?: { status?: unknown } })?.response?.status
  return status === 400 || status === 401 || status === 403 || status === 404 || status === 422
}

/**
 * The HARD ceiling in SEK for one chat completion (M0). Throws
 * `SpendRefusedError('unbounded_spend')` when the request cannot be bounded.
 *
 * It used to count string characters at 3 chars/token, count non-string
 * (multimodal, tool) content as ZERO, ignore `max_completion_tokens` and treat a
 * missing `max_tokens` as zero output — an estimate that could be exceeded by
 * any long answer. The bound now comes from the provider's own contract:
 *
 *   billed input  ≤ the model's context window (a larger prompt is rejected)
 *   billed output ≤ n × (max_completion_tokens ?? max_tokens) — reasoning
 *                   tokens count inside that cap
 *
 * priced by the same `MODEL_PRICING` entry the metering uses. REFUSED: no
 * output cap, an unknown model, audio output, predicted outputs, and any tool
 * other than `function` (built-in tools bill per use).
 */
export async function estimateOpenAIChatSek(
  params: {
    model: string; max_tokens?: number | null; max_completion_tokens?: number | null; n?: number | null
    messages?: unknown[]; tools?: unknown; modalities?: unknown; prediction?: unknown; web_search_options?: unknown
  },
  rates?: RateSnapshot,
  verifiedInput?:VerifiedInputCeiling,
): Promise<number> {
  const unbounded = (reason: string) => new SpendRefusedError({
    reason: 'unbounded_spend', provider: 'openai', operation: 'chat.completions', detail: reason,
  })
  const n = params.n ?? 1
  if (!Number.isInteger(n) || n < 1) throw unbounded('n must be a positive integer')
  const cap = params.max_completion_tokens ?? params.max_tokens
  if (cap === null || cap === undefined) throw unbounded('no max_completion_tokens / max_tokens: output is unbounded')
  if (Array.isArray(params.modalities) && params.modalities.includes('audio')) throw unbounded('audio output is priced separately')
  if (params.prediction !== undefined && params.prediction !== null) throw unbounded('predicted outputs bill rejected tokens')
  if (params.web_search_options !== undefined || containsKey(params.messages, 'input_audio')) {
    throw unbounded('web search / audio input bill outside text tokens')
  }
  const tools = Array.isArray(params.tools) ? params.tools : []
  if (tools.some(t => !t || typeof t !== 'object' || (t as { type?: unknown }).type !== 'function')) {
    throw unbounded('only function tools are boundable')
  }
  const ceiling = tokenWindowCeiling(params.model, n * (cap as number), rates ?? await getRates(), verifiedInput)
  if (!ceiling.ok) throw unbounded(ceiling.reason)
  return ceiling.sek
}

/**
 * Speech hard ceiling (M0) — see `openAISpeechCeiling`. Throws `unbounded_spend`
 * for a token-billed model or one with no configured canonical rate; the
 * provider is then never called. Speech is never metered, so it settles at
 * exactly this figure.
 */
export async function estimateOpenAISpeechSek(charCount: number, rates: RateSnapshot | undefined, model: string): Promise<number> {
  const ceiling = openAISpeechCeiling(charCount, model, rates ?? await getRates())
  if (!ceiling.ok) {
    throw new SpendRefusedError({ reason: 'unbounded_spend', provider: 'openai', operation: 'audio.speech', detail: ceiling.reason })
  }
  return ceiling.sek
}

/** gpt-image-1 hard ceiling (M0) — see `gptImageCeiling`; refused while none exists. */
function boundedGptImageSek(count: number, params: Record<string, unknown>, rates: RateSnapshot): number {
  const ceiling = gptImageCeiling(count, params, rates)
  if (!ceiling.ok) {
    throw new SpendRefusedError({ reason: 'unbounded_spend', provider: 'openai', operation: 'images', detail: ceiling.reason })
  }
  return ceiling.sek
}

/** Keep streaming settlement inside its original async spend context. */
function meterChatStream(response:any,model:string,ctx:OpenAIGovernanceContext):AsyncIterable<any> {
  type Usage={prompt_tokens:number;completion_tokens:number}
  let resolve!: (usage:Usage|null)=>void
  let reject!: (error:unknown)=>void
  const ended=new Promise<Usage|null>((yes,no)=>{resolve=yes;reject=no})
  // This continuation is created inside withGovernedSpend, so real usage goes
  // into that reservation's meter even though the caller iterates elsewhere.
  const metered=ended.then(usage=>usage?logLlmCost(model,{tokensIn:usage.prompt_tokens,tokensOut:usage.completion_tokens},costContext(ctx)):undefined)
  currentSpendMeter()?.settleAfter(metered)
  void metered.catch(()=>{})
  return (async function*(){
    let usage:Usage|null=null,complete=false
    try{
      for await(const chunk of response){
        const u=chunk.usage
        if(u&&Number.isSafeInteger(u.prompt_tokens)&&u.prompt_tokens>=0&&Number.isSafeInteger(u.completion_tokens)&&u.completion_tokens>=0)usage=u
        yield chunk
      }
      complete=true
    }catch(error){reject(error);throw error}
    finally{
      if(complete)resolve(usage)
      else reject(new Error('OpenAI stream ended before complete usage was observed'))
    }
  })()
}

/** Governed chat completion. Both modes meter actual provider usage; missing usage retains the ceiling. */
// The installed SDK predates GPT-5.4's documented 'none' effort; keep the rest of its request contract typed.
export type GovernedOpenAIChatParams=Omit<OpenAI.Chat.ChatCompletionCreateParams,'reasoning_effort'> & {reasoning_effort?:OpenAI.Chat.ChatCompletionCreateParams['reasoning_effort']|'none'}
export async function openAIChatCompletion(
  ctx: OpenAIGovernanceContext,
  params: GovernedOpenAIChatParams,
  /** Narrow by design — never an arbitrary SDK RequestOptions passthrough. */
  init?: { signal?: AbortSignal },
): Promise<any> {
  let verifiedInput:VerifiedInputCeiling|undefined
  if(ctx.textInputBudget){
    // Isolate the qualified body from caller mutation across asynchronous rate,
    // stop and spend checks. All ordinary request behavior is unchanged.
    try{
      params=structuredClone(params)
      if(ctx.authority?.kind!=='RUN_BOUND'||ctx.runId!==ctx.authority.runId)throw Error('unowned')
      verifiedInput=verifyQualifiedTextBudget(params as unknown as Record<string,unknown>,ctx.textInputBudget,{runId:ctx.runId,claimId:ctx.authority.claimId,operation:ctx.operation})
    }catch{throw new SpendRefusedError({reason:'unbounded_spend',provider:'openai',operation:ctx.operation,detail:'qualified text input evidence is absent or does not match this request'})}
  }
  // M0: ONE rate snapshot prices both the hard ceiling and the metering.
  const rates = await getRates()
  const estimatedSek = await estimateOpenAIChatSek(params as any, rates,verifiedInput)
  return withGovernedSpend(
    { project: ctx.project, execution: ctx.execution, provider: 'openai', operation: ctx.operation, estimatedSek,
      ceilingBasis: 'token_window', rates },
    async () => {
      let response: any
      try {
        // ── G3C-3C-A · ONE PHYSICAL REQUEST ─────────────────────────────────
        // The watcher's scope is exactly this call — not the step, not the image
        // batch. It sits inside withGovernedSpend's callback, so the fresh G3C-1
        // stop has already run and the reservation is held.
        // ── C1 · A STREAM HANDLE IS NOT THE END OF THE REQUEST ─────────────
        // `create()` resolving only means the handle exists; the socket stays
        // open for the whole generation. `settledOf` hands back a promise that
        // completes when ITERATION terminates, so the watch outlives the handle.
        //
        // Omnira's only consumer is `for await (const chunk of stream)`, so the
        // smallest faithful wrapper is an async-iterable that disposes in its
        // `finally` — covering exhaustion, error, abort and an early `break`.
        // A generic Proxy would be more surface for no behaviour anyone uses.
        response = await governedPhysicalRequest(ctx, init?.signal,
          signal => raw().chat.completions.create((params as {stream?:boolean}).stream
            ? {...params,stream_options:{...(params as any).stream_options,include_usage:true}}
            : params as any, { signal }),
          (value, mapError) => (params as { stream?: boolean }).stream
            ? followAsyncIterable(value, mapError)
            : undefined)
      } catch (e) {
        if (provablyNotBilled(e)) {
          throw new ProviderNotDispatchedError('openai rejected the chat request', e)
        }
        throw e
      }
      if ((params as {stream?:boolean}).stream) return meterChatStream(response,params.model,ctx)
      // M0: a non-streaming completion carries its real usage, metered INSIDE
      // the governed call so the settlement writes it. (Before M0 nothing was
      // recorded here, and a caller logged it best-effort afterwards.) A
      // streamed completion above registers its actual iteration lifetime and
      // usage. Missing usage still settles conservatively at the hard ceiling.
      if (!(params as { stream?: boolean }).stream && response?.usage) {
        await logLlmCost(String((params as { model?: unknown }).model), {
          tokensIn: Number(response.usage.prompt_tokens ?? 0),
          tokensOut: Number(response.usage.completion_tokens ?? 0),
        }, costContext(ctx))
      }
      return response
    },
  )
}

/** Governed gpt-image-1 generation. M0: refused until a hard ceiling exists (`gptImageCeiling`). */
export async function openAIImageGenerate(
  ctx: OpenAIGovernanceContext,
  params: OpenAI.Images.ImageGenerateParams,
  init?: { signal?: AbortSignal },
): Promise<any> {
  const count = Math.max(1, (params as { n?: number }).n ?? 1)
  const rates = await getRates()
  const estimatedSek = boundedGptImageSek(count, params as unknown as Record<string, unknown>, rates)
  return withGovernedSpend(
    { project: ctx.project, execution: ctx.execution, provider: 'openai', operation: ctx.operation, estimatedSek,
      ceilingBasis: 'fixed_units', rates },
    async () => {
      let res: any
      try {
        res = await governedPhysicalRequest(ctx, init?.signal,
          signal => raw().images.generate(params, { signal }))
      } catch (e) {
        if (provablyNotBilled(e)) {
          throw new ProviderNotDispatchedError('openai rejected the image request', e)
        }
        throw e
      }
      await logImageCost(count, 'openai', costContext(ctx))
      return res
    },
  )
}

/** Governed gpt-image-1 edit (reference-image path). */
export async function openAIImageEdit(
  ctx: OpenAIGovernanceContext,
  params: OpenAI.Images.ImageEditParams,
  init?: { signal?: AbortSignal },
): Promise<any> {
  const count = Math.max(1, (params as { n?: number }).n ?? 1)
  const rates = await getRates()
  const estimatedSek = boundedGptImageSek(count, params as unknown as Record<string, unknown>, rates)
  return withGovernedSpend(
    { project: ctx.project, execution: ctx.execution, provider: 'openai', operation: ctx.operation, estimatedSek,
      ceilingBasis: 'fixed_units', rates },
    async () => {
      let res: any
      try {
        res = await governedPhysicalRequest(ctx, init?.signal,
          signal => raw().images.edit(params as any, { signal }))
      } catch (e) {
        if (provablyNotBilled(e)) {
          throw new ProviderNotDispatchedError('openai rejected the image edit', e)
        }
        throw e
      }
      await logImageCost(count, 'openai', costContext(ctx))
      return res
    },
  )
}

/**
 * Governed text-to-speech. Returns the raw `Response` so the caller can stream
 * the audio bytes through untouched — the Atlas TTS route's behaviour, headers
 * and timeout are preserved exactly.
 *
 * This path previously wrote NOTHING to cost_events. It now does.
 */
export async function openAISpeech(
  ctx: OpenAIGovernanceContext,
  payload: Record<string, unknown>,
  init?: { signal?: AbortSignal },
): Promise<Response> {
  const apiKey = process.env.OPENAI_API_KEY
  if (!apiKey) throw new Error('OPENAI_API_KEY is not set')

  const charCount = typeof payload.input === 'string' ? payload.input.length : 0
  const rates = await getRates()
  const estimatedSek = await estimateOpenAISpeechSek(charCount, rates, String(payload.model ?? ''))

  return withGovernedSpend(
    { project: ctx.project, execution: ctx.execution, provider: 'openai', operation: ctx.operation, estimatedSek,
      ceilingBasis: 'fixed_units', rates },
    async () => {
      // ── C4 · SPEECH IS A PHYSICAL REQUEST LIKE ANY OTHER ────────────────
      // It bypasses the SDK, so it also bypassed everything the SDK paths got.
      // Admission first, then a watcher whose signal is COMPOSED with the
      // caller's timeout — supplying only one of them would discard the other.
      const authority = physicalAuthority(ctx)
      await admitPhysicalRequest(() => createAdminClient(), authority, 'openai')
      const watch = watchExecutionAuthority(() => createAdminClient(), authority)
      const composed = composeAbortSignals([watch.signal, init?.signal])
      const release = () => { composed.dispose(); watch.dispose() }
      ctx.onFlight?.({
        get authorityUnavailable() { return watch.authorityUnavailable },
        get abortReason() { return watch.abortReason },
      })

      let res: Response
      try {
        res = await fetch(OPENAI_SPEECH_URL, {
          method: 'POST',
          redirect: 'error',
          headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          signal: composed.signal,
        })
      } catch (e) {
        release()
        // E1: governance first. If OUR watcher aborted, this is an in-flight
        // governance abort, not a transport verdict — and the transport
        // classifier below cannot tell the difference, because to it a
        // governance abort and a network reset look identical.
        const inFlight = governanceInFlight(watch, e)
        if (isGovernanceDispatchUnknown(inFlight)) throw inFlight
        // Same boundary as `image-client.ts` and `elevenlabs.ts`. The SDK paths
        // above are already guarded by `provablyNotBilled`; this raw `fetch` was
        // the one OpenAI call still claiming the safe case unconditionally, and
        // the caller passes its own `signal`, so an abort after the request was
        // written is exactly the case that claim cannot support.
        const verdict = classifyTransportFailure(e)
        if (verdict.sent === false) {
          throw new ProviderNotDispatchedError(
            `openai speech request never reached the provider (${verdict.code})`, e)
        }
        throw new ProviderDispatchUnknownError({
          provider: 'openai', observation: 'response_lost', detail: verdict.detail, cause: e,
        })
      }

      if (!res.ok) {
        // Return the failed response rather than throwing: the caller maps the
        // status to its own error envelope. A 4xx was not billed, so free the
        // headroom; a 5xx may have synthesised audio and is left settled.
        release()
        if (statusProvesNotCreated(res.status)) {
          throw new ProviderNotDispatchedError(
            `openai speech refused with ${res.status}`,
            Object.assign(new Error('openai_speech_failed'), { response: res, status: res.status }),
          )
        }
        return res
      }

      // Success: the audio is still on the wire. Hold the watch until the body
      // ends, and hand the caller the followed Response.
      const followed = responseBodyLifetime(res, e => governanceInFlight(watch, e))
      void followed.settled.finally(release)

      // M0: no usage row is metered here. The speech endpoint reports no token
      // usage, so the old `logLlmCost(model, 0 tokens)` priced this call at
      // 0 SEK — and once settlement took its amount from metered rows, that
      // zero would have REMOVED the spend from authority. With nothing metered,
      // `withGovernedSpend` settles at the reserved hard ceiling, which for
      // speech is the per-character estimate itself, labelled `estimate_unmetered`.
      return followed.response
    },
  )
}
