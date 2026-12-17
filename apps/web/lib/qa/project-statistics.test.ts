import { describe, it, expect, vi } from 'vitest'
import {
  summarizeProjectCosts,
  type CostRecord,
} from '@/lib/overview/project-statistics'
import { projectStatisticsTool } from '@/lib/overview/project-statistics-tool'
import { readProjectStatistics } from '@/lib/overview/project-statistics-reader'
vi.mock('@/lib/overview/project-statistics-reader', () => ({
  readProjectStatistics: vi.fn(),
}))
const dates = ['2026-11-27', '2026-11-28']
const row: CostRecord = {
  id: 'a',
  project_id: 'p',
  created_at: '2026-11-27T23:30:00Z',
  cost_sek: '1.2',
  operation: null,
  model: 'sample',
  agent: null,
  provider: 'test',
}
describe('project statistics', () => {
  it('keeps legacy rows, signed adjustments and Stockholm day boundaries', () => {
    const costs = summarizeProjectCosts(
      { state: 'complete', rows: [row, { ...row, id: 'b', cost_sek: -0.2 }] },
      'p',
      dates,
    )
    expect(costs?.total).toBe(1)
    expect(costs?.days.map((d) => d.amount)).toEqual([0, 1])
    expect(costs?.lines).toEqual([
      {
        operation: 'Ej angivet',
        agent: 'Ej angivet',
        model: 'sample',
        provider: 'test',
        amount: 1,
        count: 2,
      },
    ])
  })
  it('distinguishes empty, incomplete and invalid inputs', () => {
    expect(
      summarizeProjectCosts({ state: 'complete', rows: [] }, 'p', dates)?.total,
    ).toBe(0)
    for (const state of ['partial', 'unavailable'] as const)
      expect(
        summarizeProjectCosts({ state, rows: [row] }, 'p', dates),
      ).toBeNull()
    for (const invalid of [
      { project_id: 'other' },
      { cost_sek: null },
      { cost_sek: 'NaN' },
      { created_at: 'x' },
    ])
      expect(
        summarizeProjectCosts(
          { state: 'complete', rows: [{ ...row, ...invalid }] },
          'p',
          dates,
        ),
      ).toBeNull()
  })
  it('scopes Atlas reads and returns navigation only for a verified requested view', async () => {
    expect(await projectStatisticsTool({ project: 'The Prompt' }, [])).toEqual({
      ok: false,
    })
    expect(readProjectStatistics).not.toHaveBeenCalled()
    vi.mocked(readProjectStatistics).mockResolvedValueOnce(null)
    expect(
      await projectStatisticsTool({ project: 'The Prompt', visa: true }, [
        'other',
      ]),
    ).toEqual({ ok: false })
    expect(readProjectStatistics).toHaveBeenCalledWith(
      'ai-media-automation',
      7,
      ['other'],
    )
    const stats = {
      name: 'The Prompt',
      slug: 'ai-media-automation',
      period: 7 as const,
      dates,
      costs: null,
      agents: null,
      running: null,
    }
    vi.mocked(readProjectStatistics).mockResolvedValue(stats)
    expect(
      await projectStatisticsTool({ project: 'The Prompt' }, ['p']),
    ).not.toHaveProperty('href')
    expect(
      await projectStatisticsTool({ project: 'The Prompt', visa: true }, ['p']),
    ).toHaveProperty(
      'href',
      '/projects/ai-media-automation/statistics?period=7',
    )
  })
})
