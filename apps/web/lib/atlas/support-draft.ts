import { PLATFORM_SOCIAL_PROJECT_SLUG } from '@/lib/media/social-destination'

export const supportProjectSlugs = [PLATFORM_SOCIAL_PROJECT_SLUG, 'familje-stunden', 'handlarborsen'] as const
export type SupportProjectSlug = typeof supportProjectSlugs[number]
export type SupportSource = 'message' | 'comment'

export function isSupportProjectSlug(slug: string): slug is SupportProjectSlug {
  return supportProjectSlugs.some(project => project === slug)
}

type Answer = { question: RegExp; reply: string }
const answers: Record<SupportProjectSlug, readonly Answer[]> = {
  [PLATFORM_SOCIAL_PROJECT_SLUG]: [
    {
      question: /^(?:vad (?:är|handlar) the prompt(?: om)?|var kan jag läsa era (?:ai-)?nyheter|var hittar jag era (?:nyheter|artiklar))$/,
      reply: 'The Prompt bevakar AI och teknik. Våra nyheter och artiklar finns på https://theprompt.nu/.',
    },
    {
      question: /^(?:what is the prompt(?: about)?|where can i (?:read|find) your (?:ai )?(?:news|articles))$/,
      reply: 'The Prompt covers AI and technology. You can find our news and articles at https://theprompt.nu/.',
    },
  ],
  'familje-stunden': [
    {
      question: /^(?:hur loggar jag in(?: på familje-stunden)?|var (?:hittar|ser) jag (?:mina|de) (?:månader|månaderna|månadsteman|månadens material|sagor|sagorna)|var (?:finns|är) mina (?:månader|sagor|månadsteman))$/,
      reply: 'Gå till https://familje-stunden.se/ och välj Logga in. I medlemsområdet hittar du de månader som ingår i ditt konto.',
    },
  ],
  handlarborsen: [
    {
      question: /^(?:vad är handlarbörsen|vem kan (?:registrera sig|gå med)|hur registrerar jag mig som (?:bilhandlare|handlare)|hur (?:ansöker jag|går jag med) som (?:bilhandlare|handlare))$/,
      reply: 'Handlarbörsen är en plattform för bilhandlare. Läs mer om hur du kommer i gång på https://handlarborsen.se/.',
    },
  ],
}

export const MAX_SUPPORT_TEXT = 1000

export type SupportDraft =
  | { kind: 'draft'; reply: string }
  | { kind: 'review' }

export function composeSupportDraft(project: SupportProjectSlug, source: SupportSource, text: string): SupportDraft {
  if (text.length > MAX_SUPPORT_TEXT) return { kind: 'review' }
  const normalized = text.trim().normalize('NFC').toLocaleLowerCase('sv-SE')
    .replace(/\s+/gu, ' ').replace(/^(?:hej|hi|hello)[!,]? /u, '').replace(/[.!?]+$/u, '').trim()
  const matchingAnswer = answers[project].find(({ question }) => question.test(normalized))
  if (matchingAnswer) return { kind: 'draft', reply: matchingAnswer.reply }

  if (source === 'comment' && /^(?:tack för (?:tipset|videon|inlägget)|(?:riktigt |så )?bra (?:video|inlägg))$/u.test(normalized)) {
    return { kind: 'draft', reply: 'Tack, vad roligt att du uppskattade det!' }
  }
  if (source === 'comment' && project === PLATFORM_SOCIAL_PROJECT_SLUG
    && /^(?:thanks for (?:the video|sharing)|(?:great|nice) (?:video|post))$/u.test(normalized)) {
    return { kind: 'draft', reply: 'Glad you enjoyed it!' }
  }
  return { kind: 'review' }
}
