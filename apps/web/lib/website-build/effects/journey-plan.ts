// Shared by the Atlas guide and the editor. Only the operator can apply a scene.
export const journeyGuide = `
WebBuilder / Bildresa (Elsewhere, Rashad Ashur, DhI98rFIdUy): föreslå vid en tydlig förvandling eller resa. Beskriv tre egna bilder med samma huvudmotiv, en återkommande färg eller detalj och en rubrik per steg. Exempel: råträ, bearbetning, färdigt bord. Ange bara bekräftade priser. Respektera stillsam design och befintlig mockup. Vid önskemål om Bildresa, lägg in en funktion i planen med mode preview_demo och provider null. Skriv dess namn exakt som "Bildresa: Råträ → Vid hyvelbänken → Färdigt bord" med tre egna rubriker på max 48 tecken vardera. Föreslå ett befintligt avsnitt som mål. I /build väljer operatören Effekter → Bildresa, laddar tre rättighetsklarerade bilder och väljer Använd på startsidan. Skrollning eller stegknappar växlar scen, även på mobil. Valet är lokalt per projekt och webbläsare för Preview och Kund-ZIP. Du kan inte själv se eller aktivera valet. Lova aldrig publicering, verklig bokning eller en 3D-modell.
`
export const templates = {
  car: [
    'Bilvård',
    'Innan vi börjar',
    'Vägen sitter kvar i lacken.',
    'Steg för steg',
    'Följ ljuset över lacken.',
    'Tillbaka i glans',
    'Upptäck våra behandlingar.',
  ],
  travel: [
    'Resor',
    'Efter arbetsdagen',
    'Dags att byta utsikt.',
    'På väg',
    'Följ med ut mot kusten.',
    'Framme',
    'Hitta din nästa resa.',
  ],
  flowers: [
    'Florist',
    'En första knopp',
    'Allt börjar med en blomma.',
    'Handbundet',
    'Stjälk för stjälk tar buketten form.',
    'Redo att ge bort',
    'Välj en bukett för din dag.',
  ],
  gold: [
    'Smycken',
    'Råmetallen',
    'En idé tar form.',
    'Vid guldsmedens bänk',
    'Från skiss till infattning.',
    'Den sista glansen',
    'Utforska våra smycken.',
  ],
  wood: [
    'Snickeri',
    'Råa plankor',
    'Varje ådring är unik.',
    'I verkstaden',
    'Fogar, kanter och ytor tar form.',
    'Runt bordet',
    'Hitta ett bord att samlas kring.',
  ],
  other: [
    'Eget motiv',
    'Utgångsläget',
    '',
    'Förvandlingen',
    '',
    'Resultatet',
    '',
  ],
} as const
export type Theme = keyof typeof templates
export function recommendJourney(brief: string): Theme | null {
  const s = brief.toLowerCase()
  if (
    /(?:utan|ingen|inga|undvik|inte) [^.\n]{0,32}(?:rörelse|scroll|skroll|bildresa|animation|elsewhere)|statisk (?:sida|hemsida|startsida)/.test(
      s,
    )
  )
    return null
  if (/bilvård|bilrekond|lackpoler/.test(s)) return 'car'
  if (/resebyrå|researrangör|resmål|semesterresa/.test(s)) return 'travel'
  if (/blomster|florist|bukett/.test(s)) return 'flowers'
  if (/guldsmed|smycke|smycken|juveler/.test(s)) return 'gold'
  if (/träbord|snickeri|möbelsnick/.test(s)) return 'wood'
  return /elsewhere|bildresa|dhI98rfiduy|filmisk (?:scroll|skroll)/i.test(s)
    ? 'other'
    : null
}
export function journeyCopy(theme: Theme): {
  title: string
  detail: string
  journey: Journey
} {
  const [, title, detail, middle, process, end, result] = templates[theme]
  return {
    title,
    detail,
    journey: {
      middle,
      process,
      end,
      result,
      price: '',
      cta: 'Se mer',
      target: '',
    },
  }
}
export type Journey = Record<keyof typeof limits, string>
export const limits = {
  middle: 48,
  process: 90,
  end: 48,
  result: 90,
  price: 24,
  cta: 28,
  target: 64,
}
export function validJourney(data: Journey | undefined) {
  return (
    !!data &&
    (Object.keys(limits) as (keyof Journey)[]).every(
      (k) => typeof data[k] === 'string' && data[k].length <= limits[k],
    ) &&
    (!data.target || /^[a-zA-Z][a-zA-Z0-9_-]*$/.test(data.target))
  )
}

// The approved plan already serializes features one per line. Read plain titles only.
export function planHeadings(brief: string) {
  const match = brief.match(
    /(?:^|\n)(?:Funktioner:\s*)?Bildresa:\s*([^\n]+)$/im,
  )
  if (!match) return null
  const titles = match[1]
    .split(/\s+—\s+DEMO i statisk preview/i)[0]
    .split('→')
    .map((t) => t.trim())
  if (
    titles.length !== 3 ||
    titles.some((t) => !t || t.length > 48 || /[<>]/.test(t))
  )
    return null
  return { title: titles[0], middle: titles[1], end: titles[2] }
}
