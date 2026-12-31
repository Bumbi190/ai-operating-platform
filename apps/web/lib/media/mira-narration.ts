import type { ScriptWriterOutput } from './types'
import type { QualityScore } from './quality-evaluation'
import { MIRA_NARRATION_LIMIT } from './script-prompt'

// Convert the weakest dimensions into specific editing tasks for the existing
// rewrite. Keep untrusted reviewer prose out of this fixed instruction set.
export function miraRevisionFocus(score: QualityScore): string {
  const tasks: [number, string][] = [
    [score.visual_relevance, 'Show one object changing from input to visible result.'],
    [score.shareability, 'Replace jargon with a consequence a coworker can see.'],
    [score.hook_strength, 'Open on the affected object and a surprising action.'],
    [score.retention_score, 'Cut the setup. Explain what changes for whom.'],
    [score.discussion_potential, 'End on a real choice about this specific result.'],
  ]
  const edits = tasks.filter(([value]) => Number.isFinite(value) && value < 8)
    .sort(([a], [b]) => a - b).map(([, advice]) => advice)
  if (score.hallucination_risk < 7) edits.unshift('Drop any unverified claim. Keep the limits.')
  return edits.slice(0, 2).join(' ') || 'Use a different verified example and its consequence.'
}

const question = (s: string) =>
  s.length >= 12 && s.length <= 110 && /^[A-Z][^?!\r\n]*\?$/.test(s) &&
  !/[.]\s/.test(s) && s.split(/\s+/).length >= 4

/**
 * Never cut a sentence, change the body, or inherit a previous QA decision.
 * The writer's two compact screen questions can replace the framing when
 * necessary. A self-contained, explicitly attributed body also admits a
 * neutral editorial frame. All results, including those, still need full QA.
 */
export function fitMiraNarration(draft: ScriptWriterOutput): ScriptWriterOutput {
  const { script, hook, cta, captions } = draft
  if (script.length <= MIRA_NARRATION_LIMIT) return draft
  if (!question(hook) || !question(cta) ||
      !script.startsWith(hook + ' ') || !script.endsWith(' ' + cta)) return draft
  const body = script.slice(hook.length + 1, -(cta.length + 1))
  if (body.length < 45 || body !== body.trim() || !body.endsWith('.') ||
      /[?!\r\n]/.test(body) || body.endsWith('...')) return draft

  const options: [string, string][] = []
  const first = captions[0]
  const last = captions[captions.length - 1]
  if (captions.length >= 2 && question(first) && question(last) &&
      first !== last && first.length <= 44 && last.length <= 44) {
    options.push([first, last])
  }
  // One short caption can rescue the draft even when its partner is unusable.
  // Prefer those grounded questions to the generic fallback below.
  if (captions.length >= 2) {
    if (question(last) && last.length <= 44 && last !== hook) options.push([hook, last])
    if (question(first) && first.length <= 44 && first !== cta) options.push([first, cta])
  }
  // No invented attribution or topic. For older responses, only use a
  // subject already introducing the first full statement of the body.
  const source = /^([A-Z][\w-]*(?: [A-Z][\w-]*){0,2}) (?:says|reports|reported|said) /.exec(body)?.[1]
  if (source && !/^(It|This|That|They|He|She|We|I|The|These|Those|You)\b/.test(source)) {
    const briefHook = 'What did ' + source + ' say?'
    const briefClose = 'What would you test first?'
    if (briefHook.length < hook.length) options.push([briefHook, cta])
    if (briefClose.length < cta.length) options.push([hook, briefClose])
    options.push([briefHook, briefClose])
  }
  for (const [open, close] of options) {
    const text = [open, body, close].join(' ')
    if (text.length > MIRA_NARRATION_LIMIT) continue
    return {
      ...draft, hook: open, script: text, cta: close, captions: [open, close],
      estimated_duration: Math.ceil(text.split(/\s+/).length / 2.6) + ' seconds',
    }
  }
  return draft
}
