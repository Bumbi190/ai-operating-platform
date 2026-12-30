interface ProjectCommandCover {
  theme: 'showroom' | 'storybook' | 'newsroom' | 'gym' | 'study' | 'studio' | 'neutral'
  image?: string
  logo?: string
  summary?: string
}

/** Presentation only: callers must already hold the authorized project read. */
const COVERS: Readonly<Record<string, ProjectCommandCover>> = {
  handlarborsen: {
    theme: 'showroom',
    image: '/project-covers/handlarborsen-showroom-v1.png',
    logo: '/project-rail/handlarborsen.png',
    summary: 'AI-operativ överblick över företag, fordon, handel och observerad trafik.',
  },
  'familje-stunden': {
    theme: 'storybook',
    image: '/project-rail/familje-stunden.png',
    summary: 'Sagoteman, ljudsagor och lekfulla aktiviteter för familjer.',
  },
  'ai-media-automation': {
    theme: 'newsroom',
    image: '/project-rail/the-prompt.jpg',
    summary: 'AI-nyheter, videoproduktion och publicering.',
  },
  gainpilot: {
    theme: 'gym',
    image: '/project-covers/gainpilot-iron-v1.svg',
    summary: 'Träningspass, övningar och träningslogg.',
  },
  vimelo: {
    theme: 'studio',
    image: '/project-covers/vimelo-studio-v1.svg',
    summary: 'Digital studio · hemsidor, demokoncept och projektets säljflöde.',
  },
  studieos: { theme: 'study', logo: '/project-rail/studieos.png' },
}

export function coverForCommandProject(slug: string): ProjectCommandCover {
  const key = slug === 'studie-os' ? 'studieos' : slug
  return Object.hasOwn(COVERS, key) ? COVERS[key]! : { theme: 'neutral' }
}
