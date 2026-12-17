import {describe, it, expect} from 'vitest'
import {appendEffect, effects, keyframes, stylesheet} from './effects'

describe('Studio effects', () => {
  it('keeps identifiers unique', () => {
    expect(new Set(effects.map(item => item.id)).size).toBe(effects.length)
  })
  for (const effect of effects) {
    it(effect.id + ' uses the preview frames and only animates with motion consent and timeline support', () => {
      const css = stylesheet(effect)
      expect(css).toContain(keyframes(effect))
      expect(css).toContain('@supports (animation-timeline: view())')
      expect(css).toContain('@media (prefers-reduced-motion: no-preference)')
      expect(css).toContain('.os-' + effect.id)
      expect(css).not.toMatch(/url\(|@import|<script/i)
    })
    it(effect.id + ' preserves draft text and prevents duplicates', () => {
      const draft = appendEffect('Kundens idé', effect)
      expect(draft.startsWith('Kundens idé\n\n')).toBe(true)
      expect(appendEffect(draft, effect)).toBe(draft)
      expect(appendEffect('', effect)).toBe(draft.split('Kundens idé\n\n')[1])
    })
  }
})
