import { it, expect } from 'vitest'
import { performanceIssues } from './design-review'
const ok = { frames: 24, slow: 1, worst: 46, p95: 17 }
const bad = { frames: 24, slow: 7, worst: 225, p95: 80 }
const row = {
  before: bad,
  after: ok,
  pixels: 2000000,
  nodes: 240,
  bytes: 420000,
}
it('uses the post-optimization sample to block slow views', () => {
  expect(performanceIssues(row, 390)).toEqual([])
  expect(performanceIssues({ ...row, after: bad }, 1440)).toEqual(['jank'])
  for (const issue of [{ slow: 5 }, { worst: 210 }, { p95: 51 }])
    expect(
      performanceIssues({ ...row, after: { ...ok, ...issue } }, 320),
    ).toContain('jank')
})
it('blocks heavy images, documents and DOMs by viewport', () => {
  const heavy = { ...row, pixels: 14000000, bytes: 3500000, nodes: 1600 }
  expect(performanceIssues(heavy, 320)).toEqual(['pixels', 'nodes', 'weight'])
  expect(performanceIssues(heavy, 1440)).toEqual(['nodes'])
})
