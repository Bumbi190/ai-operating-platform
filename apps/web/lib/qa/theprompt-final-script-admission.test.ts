import { describe, expect, it, vi } from 'vitest'
import { failedQualityScore, parseQualityScore, reviewFinalMediaScript, type QualityScore } from '@/lib/media/quality-evaluation'

const draft = { hook: 'Original hook', script: 'Original copy' }
const replacement = { hook: 'Independent grounded hook', script: 'Rewritten copy' }
const passing: QualityScore = {
  hook_strength: 9, retention_score: 9, visual_relevance: 9, shareability: 9,
  discussion_potential: 9, hallucination_risk: 9, overall: 9,
  passed: true, verdict: 'Grounded enough for the quality gate', weak_spots: [],
}
const rejected = { ...passing, passed: false, verdict: 'Unsupported claim' }

describe('final media script quality admission', () => {
  it('keeps the first passing draft and never calls rewrite', async () => {
    const evaluate = vi.fn().mockResolvedValue(passing)
    const rewrite = vi.fn()
    await expect(reviewFinalMediaScript(draft, evaluate, rewrite)).resolves.toEqual({ script: draft, qualityScore: passing })
    expect(evaluate.mock.calls).toEqual([[draft]])
    expect(rewrite).not.toHaveBeenCalled()
  })

  it('evaluates the exact rewritten text and returns only its distinct passing score', async () => {
    const finalScore = { ...passing, verdict: 'Result for the revised copy' }
    const evaluate = vi.fn().mockResolvedValueOnce(rejected).mockResolvedValueOnce(finalScore)
    const rewrite = vi.fn().mockResolvedValue(replacement)
    await expect(reviewFinalMediaScript(draft, evaluate, rewrite)).resolves.toEqual({ script: replacement, qualityScore: finalScore })
    expect(rewrite.mock.calls).toEqual([[draft, rejected]])
    expect(evaluate.mock.calls).toEqual([[draft], [replacement]])
  })

  it.each([
    null,
    rejected,
    { ...passing, hallucination_risk: 4 },
    parseQualityScore('incomplete fixture'),
    failedQualityScore('fixture failed'),
  ])('stops missing, malformed or rejected final evidence without another rewrite', async score => {
    const evaluate = vi.fn().mockResolvedValueOnce(rejected).mockResolvedValueOnce(score)
    const rewrite = vi.fn().mockResolvedValue(replacement)
    await expect(reviewFinalMediaScript(draft, evaluate, rewrite)).rejects.toThrow('MEDIA_SCRIPT_QUALITY_REVIEW_REQUIRED')
    expect(evaluate.mock.calls).toEqual([[draft], [replacement]])
    expect(rewrite).toHaveBeenCalledTimes(1)
  })

  it('stops rejected evidence with no supplied rewrite instead of approving it', async () => {
    await expect(reviewFinalMediaScript(draft, async () => rejected)).rejects.toThrow('MEDIA_SCRIPT_QUALITY_REVIEW_REQUIRED')
  })

  it('does not continue when evaluating the rewrite throws', async () => {
    const evaluate = vi.fn().mockResolvedValueOnce(rejected).mockRejectedValueOnce(new Error('fixture review unavailable'))
    await expect(reviewFinalMediaScript(draft, evaluate, async () => replacement)).rejects.toThrow('fixture review unavailable')
    expect(evaluate.mock.calls).toEqual([[draft], [replacement]])
  })
})
