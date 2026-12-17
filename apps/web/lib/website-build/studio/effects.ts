/** The selector belongs on a decorative layer inside a stable section. */
export const effects = [
  { id: 'travel', title: 'Produkt i rörelse', target: 'en frilagd produkt',
    description: 'Låt produkten glida från vänster till höger genom sektionen.',
    frames: '0%{transform:translateX(-65%) rotate(-8deg)} 50%{transform:none} 100%{transform:translateX(65%) rotate(8deg)}' },
  { id: 'fill', title: 'Fyllning', target: 'vätskelagret inuti en maskerad behållare',
    description: 'Fyll koppen nedifrån medan kanten och handtaget står still.',
    frames: 'from{clip-path:inset(100% 0 0)} to{clip-path:inset(0)}' },
  { id: 'jump', title: 'Hopp', target: 'en frilagd figur',
    description: 'Låt figuren ta ett språng och landa mjukt.',
    frames: '0%,100%{transform:none} 12%,88%{transform:scale(1.05,.94)} 50%{transform:translateY(-65%) rotate(10deg)}' },
  { id: 'reveal', title: 'Filmisk öppning', target: 'en dekorativ bild bakom rubriken',
    description: 'Öppna bilden från mitten och zooma långsamt ut.',
    frames: 'from{clip-path:inset(38% 0);transform:scale(1.14)} to{clip-path:inset(0);transform:none}' },
] as const

export type Effect = typeof effects[number]

export function keyframes(effect: Effect) {
  return `@keyframes os-${effect.id}{${effect.frames}}`
}

export function stylesheet(effect: Effect) {
  return `${keyframes(effect)}
@supports (animation-timeline: view()) and (animation-range: entry 0% exit 100%) {
  @media (prefers-reduced-motion: no-preference) {
    .os-${effect.id} {
      animation: os-${effect.id} auto ${effect.id === 'jump' ? 'ease-in-out' : 'linear'} both;
      animation-timeline: view();
      animation-range: entry 0% exit 100%;
    }
  }
}`
}

export function appendEffect(text: string, effect: Effect) {
  const css = stylesheet(effect)
  if (text.includes(css)) return text
  const brief = `Omnira Studio · ${effect.title}
${effect.description} Använd klassen os-${effect.id} på ${effect.target}. Håll text och knappar stilla. Kontrollera mobilbredd, beskärning och statiskt läge utan rörelse. Använd denna CSS där formatet tillåter det:
${css}`
  return text.trim() ? text + '\n\n' + brief : brief
}
