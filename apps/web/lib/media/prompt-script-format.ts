/** The output contract of The Prompt's scheduled writer and rewriter only. */
import type { ScriptWriterOutput } from './types'

const tones = ['insider', 'educational', 'entertaining', 'inspiring']
const difficulties = ['beginner', 'intermediate']
const text = { type: 'string' }
const list = { type: 'array', items: text }
const properties = {
  hook: text, script: text, captions: list, hashtags: list, cta: text,
  tone: { type: 'string', enum: tones },
  estimated_duration: text,
  difficulty: { type: 'string', enum: difficulties },
}
export const promptScriptJsonSchema = {
  type: 'object',
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
}

type Result =
  | { ok: true; script: ScriptWriterOutput }
  | { ok: false; reason: 'truncated' | 'refused' | 'incomplete' | 'invalid_json' | 'invalid_shape' }

type WriterEnvelope = {
  stop_reason?: string | null
  content?: ReadonlyArray<{ type?: string; text?: string }>
}

function validText(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function validList(value: unknown): value is string[] {
  return Array.isArray(value) && value.length > 0 && value.every(validText)
}

/** A complete schema match is only input to editorial QA, never its verdict. */
export function readPromptScript(result: WriterEnvelope): Result {
  if (result.stop_reason === 'max_tokens') return { ok: false, reason: 'truncated' }
  if (result.stop_reason === 'refusal') return { ok: false, reason: 'refused' }
  if (result.stop_reason !== 'end_turn' || !Array.isArray(result.content) ||
      result.content.length !== 1 || result.content[0]?.type !== 'text' ||
      !validText(result.content[0].text)) return { ok: false, reason: 'incomplete' }
  let candidate: unknown
  try { candidate = JSON.parse(result.content[0].text) }
  catch { return { ok: false, reason: 'invalid_json' } }
  if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
    return { ok: false, reason: 'invalid_shape' }
  }

  const obj = candidate as Record<string, unknown>
  const fields = promptScriptJsonSchema.required
  if (Object.keys(obj).length !== fields.length || fields.some(key => !Object.hasOwn(obj, key)) ||
      !validText(obj.hook) || !validText(obj.script) || !validText(obj.cta) ||
      !validText(obj.estimated_duration) || !validList(obj.captions) || !validList(obj.hashtags) ||
      typeof obj.tone !== 'string' || !tones.includes(obj.tone) ||
      typeof obj.difficulty !== 'string' || !difficulties.includes(obj.difficulty)) {
    return { ok: false, reason: 'invalid_shape' }
  }

  return { ok: true, script: {
    hook: obj.hook, script: obj.script, captions: obj.captions, hashtags: obj.hashtags, cta: obj.cta,
    tone: obj.tone as ScriptWriterOutput['tone'],
    estimated_duration: obj.estimated_duration,
    difficulty: obj.difficulty as ScriptWriterOutput['difficulty'],
  } }
}
