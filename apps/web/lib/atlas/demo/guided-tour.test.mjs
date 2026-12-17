import test from 'node:test'
import assert from 'node:assert/strict'
import { GUIDED_TOUR, tourHref } from './guided-tour.mjs'

test('the route plan covers real projects and read-only Trading, Crypto Lab and Office', () => {
  assert.deepEqual(GUIDED_TOUR.map(s => s.path), [
    '/atlas', '/projects/handlarborsen', '/projects/familje-stunden',
    '/projects/gainpilot', '/projects/ai-media-automation', '/build',
    '/trading', '/crypto-lab', '/atlas/office',
  ])
  for (const step of GUIDED_TOUR) {
    assert.equal(tourHref(step), step.path + '?ui=vnext')
    assert.ok(step.narration.length > 20)
  }
  assert.match(GUIDED_TOUR.find(s => s.path === '/crypto-lab').narration, /utan riktiga pengar/)
  assert.match(GUIDED_TOUR.find(s => s.path === '/atlas/office').narration, /ingen.*startas/i)
  assert.equal(tourHref({path:'https://example.com'}), null)
  assert.equal(tourHref({path:'/trading'}), null)
})
