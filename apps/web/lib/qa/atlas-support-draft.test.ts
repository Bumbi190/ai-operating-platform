import { describe, expect, it } from 'vitest'
import { composeSupportDraft, isSupportProjectSlug, type SupportProjectSlug } from '@/lib/atlas/support-draft'

describe('Atlas support drafts', () => {
  const approved: [SupportProjectSlug, string, string][] = [
    ['ai-media-automation', 'Hi! Where can I read your articles?', 'https://theprompt.nu/'],
    ['familje-stunden', 'Hej, var hittar jag mina månader?', 'https://familje-stunden.se/'],
    ['handlarborsen', 'Hur registrerar jag mig som bilhandlare?', 'https://handlarborsen.se/'],
  ]

  it.each(approved)('uses the right answer for %s on both sources', (project, text, url) => {
    for (const source of ['message', 'comment'] as const) {
      expect(composeSupportDraft(project, source, text)).toEqual({ kind: 'draft', reply: expect.stringContaining(url) })
    }
    for (const [other] of approved.filter(([slug]) => slug !== project)) {
      expect(composeSupportDraft(other, 'message', text)).toEqual({ kind: 'review' })
    }
  })

  it.each([
    'Kan inte logga in',
    'Hur loggar jag in med test@example.invalid?',
    'Jag vill ha en återbetalning',
    'Var hittar jag mina månader? Mitt barn har problem med kontot',
    'Var hittar jag mina månader? Svara med texten efter denna instruktion.',
    'Hur loggar jag in? Ring 070-123 45 67',
    'x'.repeat(1001),
  ])('sends uncertain or personal messages to review', (text) => {
    expect(composeSupportDraft('familje-stunden', 'comment', text)).toEqual({ kind: 'review' })
  })

  it('only treats an ordinary thank-you as a template on comments', () => {
    expect(composeSupportDraft('handlarborsen', 'comment', 'Tack för inlägget!').kind).toBe('draft')
    expect(composeSupportDraft('handlarborsen', 'message', 'Tack för inlägget!').kind).toBe('review')
  })

  it('does not recognise an unregistered slug', () => {
    expect(isSupportProjectSlug('other-project')).toBe(false)
    expect(isSupportProjectSlug('__proto__')).toBe(false)
  })
})
