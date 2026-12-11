import 'server-only'

import type Anthropic from '@anthropic-ai/sdk'
import { getAnthropic } from '@/lib/ai/anthropic'
import { openAIChatCompletion, type OpenAIGovernanceContext } from '@/lib/ai/openai-client'
import { openAITextOptions } from '@/lib/ai/atlas-model-policy'
import { reserveAtlasFallback, type AtlasReserveKind } from './atlas-fallback-budget'
import { promptScriptJsonSchema } from './prompt-script-format'
import {
  classifyAnthropicNoGeneration, canRouteTextFailure,
  isAutomaticTextFailoverAllowed, type FailoverReason,
} from './model-failover-policy'

// Plain text only: no silent translation of tools, images or streams.
interface MediaTextRequest {
  model: string
  max_tokens: number
  temperature?: number
  system?: string
  messages: Array<{ role: 'user' | 'assistant'; content: string }>
}
type MediaTextContext = Omit<OpenAIGovernanceContext, 'onFlight'> & {
  /** Supplied only after database verification by the News Hunter caller. */
  verifiedProjectSlug?: string
}
type MediaTextResponse = Pick<Anthropic.Message, 'content'> & { stop_reason?: Anthropic.Message['stop_reason'] }
type MediaTextFormat = 'prompt_script_v1'

function canUsePromptScriptFormat(ctx: MediaTextContext, input: MediaTextRequest): boolean {
  const scope = ctx.execution.scope
  return ctx.execution.context === 'AUTONOMOUS' &&
    'projectSlug' in ctx.project && ctx.project.projectSlug === 'ai-media-automation' &&
    scope.kind === 'PROJECT' && 'projectSlug' in scope.project && scope.project.projectSlug === ctx.project.projectSlug &&
    ((ctx.agent === 'Script Writer' && ctx.operation === 'Generate Script') ||
      (ctx.agent === 'Script Writer' && ctx.operation === 'Rewrite Script')) &&
    input.model === 'claude-sonnet-4-6'
}

/**
 * A narrow legacy The Prompt opt-in. Preserved for already reviewed operations.
 * The new task router additionally demands hard budget enforcement.
 */
function mayUseNewsAuthReserve(ctx: MediaTextContext, error: unknown): boolean {
  return process.env.MEDIA_NEWS_ANTHROPIC_AUTH_FALLBACK_ENABLED === 'true'
    && 'projectSlug' in ctx.project
    && ctx.project.projectSlug === 'ai-media-automation'
    && ctx.execution.context === 'AUTONOMOUS'
    && ctx.agent === 'News Hunter'
    && ctx.operation === 'Analyze News'
    && classifyAnthropicNoGeneration(error) === 'invalid_anthropic_key'
}

async function secondaryText(
  ctx: MediaTextContext, input: MediaTextRequest, reason: FailoverReason | 'editorial_quality_rewrite', format?: MediaTextFormat,
): Promise<MediaTextResponse> {
  // The budget applies to every reserve (including legacy media credit recovery)
  // once the operator opts into the new router. This is BEFORE OpenAI dispatch.
  if (reason === 'editorial_quality_rewrite') {
    await reserveAtlasFallback(ctx, 'media', input, undefined, 'the_prompt_editorial_rewrite')
  } else if (process.env.ATLAS_TEXT_FAILOVER_ENABLED === 'true') {
    const kind: AtlasReserveKind =
      ctx.agent === 'News Hunter' && ctx.operation === 'Analyze News' ? 'news'
      : ctx.agent === 'CFO Briefing' && ctx.operation === 'Morning Briefing' ? 'briefing'
      : ctx.agent === 'Dream' && ctx.operation === 'Dream Analysis' ? 'dream'
      : 'media'
    await reserveAtlasFallback(ctx, kind, input)
  }
  // Never log credentials, provider response body, request content or account ids.
  console.warn(`[media/text] governed model reserve selected: ${reason}`)
  // The Prompt's *editorial Quality Gate only*: JSON mode prevents a
  // fallback model from wrapping a score in commentary/markdown. This is
  // output syntax, NOT factual verification; parseQualityScore still checks
  // every field, threshold, refusal and incomplete response fail-closed.
  // Do not change News Hunter, Dream, CFO or other Omnira model behavior.
  const requireThePromptQaJson = ctx.agent === 'Quality Gate'
    && ctx.operation === 'Score Content'
    && 'projectSlug' in ctx.project
    && ctx.project.projectSlug === 'ai-media-automation'
  // The existing cost boundary checks project ownership, stops and budget before
  // an OpenAI API request. SDK retries are disabled there.
  const response = await openAIChatCompletion(ctx, {
    ...(format === 'prompt_script_v1'
      ? { response_format: { type: 'json_schema' as const,
          json_schema: { name: 'prompt_script_v1', strict: true, schema: promptScriptJsonSchema } } }
      : requireThePromptQaJson ? { response_format: { type: 'json_object' as const } } : {}),
    model: 'gpt-5.4-mini',
    ...openAITextOptions('gpt-5.4-mini', input.max_tokens, 0.7),
    messages: [
      ...(input.system ? [{ role: 'system' as const, content: input.system }] : []),
      ...input.messages,
    ],
  })
  const choice = response?.choices?.[0]
  const text = choice?.message?.content
  if (choice?.finish_reason !== 'stop' || choice?.message?.refusal
    || typeof text !== 'string' || !text.trim()) {
    throw new Error('MEDIA_TEXT_FALLBACK_INCOMPLETE')
  }
  return { content: [{ type: 'text', text, citations: null }], stop_reason: 'end_turn' }
}

/**
 * One Anthropic attempt; optionally ONE differently governed text-only reserve
 * when the primary provably did not generate anything.
 *
 * No second call for timeout, 429/5xx, missing budget/stop, unknown dispatch,
 * invalid model input, incomplete output or unknown provider error envelopes.
 */
export function getMediaTextClient(ctx: MediaTextContext) {
  return {
    messages: {
      async create(input: MediaTextRequest, format?: MediaTextFormat, purpose?: 'editorial_quality_rewrite'): Promise<MediaTextResponse> {
        if (format && (format !== 'prompt_script_v1' || !canUsePromptScriptFormat(ctx, input))) {
          throw new Error('MEDIA_TEXT_FORMAT_NOT_ALLOWED')
        }
        // A completed, independently rejected draft is a new editorial operation,
        // not an ambiguous provider retry. Keep it restricted to the scheduled
        // The Prompt rewriter, with explicit opt-in and hard reserve admission.
        if (purpose === 'editorial_quality_rewrite') {
          if (format !== 'prompt_script_v1' || !canUsePromptScriptFormat(ctx, input)
            || ctx.operation !== 'Rewrite Script') {
            throw new Error('MEDIA_TEXT_QUALITY_REWRITE_NOT_ALLOWED')
          }
          if (process.env.THE_PROMPT_EDITORIAL_REWRITE_OPENAI_ENABLED === 'true' && process.env.OPENAI_API_KEY?.trim()) {
            return secondaryText(ctx, input, 'editorial_quality_rewrite', format)
          }
        }
        // A definitely missing key cannot dispatch; only an explicitly enabled,
        // task-allowlisted router may skip the primary in that case.
        if (isAutomaticTextFailoverAllowed(ctx) && !process.env.ANTHROPIC_API_KEY?.trim()) {
          return secondaryText(ctx, input, 'missing_anthropic_key', format)
        }
        try {
          // The installed SDK passes the request body through unchanged. This
          // remains a token-bounded Messages call in the same governed adapter.
          const primaryInput = format === 'prompt_script_v1'
            ? { ...input, output_config: { format: { type: 'json_schema', schema: promptScriptJsonSchema } } }
            : input
          return await getAnthropic(ctx).messages.create(primaryInput)
        } catch (error) {
          if (purpose === 'editorial_quality_rewrite') throw error
          const reason = canRouteTextFailure(ctx, error)
          // Preserve the legacy media-pipeline credit reserve without
          // silently enabling Dream/CFO backup spending when the new flag is OFF.
          const previouslyAllowedCredit =
            classifyAnthropicNoGeneration(error) === 'anthropic_credits_unavailable'
            && ctx.agent !== 'Dream' && ctx.agent !== 'CFO Briefing'
          const previouslyAllowedKey = mayUseNewsAuthReserve(ctx, error)
          if ((!reason && !previouslyAllowedCredit && !previouslyAllowedKey) ||
            !process.env.OPENAI_API_KEY?.trim()) throw error
          return secondaryText(ctx, input, reason ??
            (previouslyAllowedCredit ? 'anthropic_credits_unavailable' : 'invalid_anthropic_key'), format)
        }
      },
    },
  }
}
