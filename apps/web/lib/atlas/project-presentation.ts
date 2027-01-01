import { TRADING_WORKSPACE_ID } from './first-party-workspaces'

export interface ProjectPresentation {
  shortLabel: string
  heroImage?: string
  heroPosition?: string
  /** Square identity artwork is shown whole instead of being cropped as a banner. */
  heroFit?: 'cover' | 'contain'
}

/**
 * Optional presentation only. Project identity and authorization always come
 * from the server-built AtlasHomeViewModel.
 */
const PROJECT_PRESENTATION: Readonly<Record<string, ProjectPresentation>> = {
  'omnira-studio': {
    shortLabel: 'Omnira Studio',
    heroImage: '/project-rail/omnira-studio.svg',
    heroPosition: '50% 44%',
  },
  vimelo: {
    shortLabel: 'VIMELO',
    heroImage: '/project-covers/vimelo-studio-v1.svg',
    heroPosition: '92% 50%',
  },
  'ai-media-automation': {
    shortLabel: 'The Prompt',
    heroImage: '/project-rail/the-prompt.jpg',
    heroPosition: '50% 48%',
  },
  'familje-stunden': {
    shortLabel: 'Familje-Stunden',
    heroImage: '/project-rail/familje-stunden.png',
    heroPosition: '50% 48%',
  },
  gainpilot: {
    shortLabel: 'GainPilot',
    heroImage: '/project-rail/gainpilot.png',
    heroPosition: '50% 42%',
  },
  handlarborsen: {
    shortLabel: 'Handlarbörsen',
    heroImage: '/project-rail/handlarborsen.png',
    heroPosition: '50% 50%',
    heroFit: 'contain',
  },
  studieos: {
    shortLabel: 'StudieOS',
    heroImage: '/project-rail/studieos.png',
    heroPosition: '50% 50%',
    heroFit: 'contain',
  },
  'studie-os': {
    shortLabel: 'StudieOS',
    heroImage: '/project-rail/studieos.png',
    heroPosition: '50% 50%',
    heroFit: 'contain',
  },
}

export function presentationForProject(slug: string, name: string): ProjectPresentation {
  return PROJECT_PRESENTATION[slug] ?? { shortLabel: name }
}

// Separate from project slugs: artwork never turns a first-party workspace
// into an authorized company or changes its data mode.
const WORKSPACE_PRESENTATION: Readonly<Record<string, ProjectPresentation>> = {
  [TRADING_WORKSPACE_ID]: {
    shortLabel: 'Trading',
    heroImage: '/project-rail/trading.svg',
    heroPosition: '50% 42%',
  },
}

export function presentationForWorkspace(id: string, shortLabel: string): ProjectPresentation {
  return WORKSPACE_PRESENTATION[id] ?? { shortLabel }
}
