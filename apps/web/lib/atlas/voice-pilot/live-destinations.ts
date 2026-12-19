import { destinationBasePath, type DestinationId } from '@/lib/nav/registry'

// Public vocabulary for the model. Only the authenticated shell resolves routes.
export const liveViews: Record<string, string> = Object.freeze({
  atlas: 'Atlas startsida',
  overview: 'Översikt',
  projects: 'Alla projekt',
  project: 'Enskilt projekt, kräver slug',
  chat: 'Chatt',
  office: 'Omnira Office',
  activity: 'Agentaktivitet och körningar',
  approvals: 'Godkännanden',
  calendar: 'Kalender',
  planning: 'Planering',
  knowledge: 'Minne och kunskap',
  revenue: 'Intäkter och kostnader',
  health: 'Systemhälsa',
  build: 'Bygg med Atlas',
  organisation: 'Organisation',
  intelligence_graph: 'Kunskapsgraf',
  content_queue: 'Innehållskö',
  marketing_queue: 'Marknadsföringskö',
  trading: 'Trading',
  crypto_lab: 'Crypto Lab',
  settings: 'Inställningar',
})

type CurrentView = { view: string; slug?: string }

export function livePath(view: string, slug: string | undefined, projects: readonly string[]): string | null {
  if (typeof view !== 'string' || !Object.hasOwn(liveViews, view)) return null
  const root = destinationBasePath('project_home')
  if (view === 'project') {
    // Voice commands must never resolve aliases, /projects/new, nested paths or query strings.
    if (!root || typeof slug !== 'string' || slug === 'new' || !/^[a-z0-9][a-z0-9-]{0,80}$/.test(slug)) return null
    return projects.includes(slug) ? root + '/' + slug : null
  }
  if (slug !== undefined) return null
  if (view === 'projects') return root
  if (view === 'office') return '/atlas/office'
  if (view === 'crypto_lab') return '/crypto-lab'
  return destinationBasePath(view as DestinationId)
}

function currentView(path: string, projects: readonly string[]): CurrentView {
  const slug = path.split('/').pop()
  if (path && path === livePath('project', slug, projects)) return { view: 'project', slug }
  const view = Object.keys(liveViews).find(id => livePath(id, undefined, projects) === path)
  // Never send an arbitrary pathname, query string or a conversation ID to the model.
  return { view: view ?? 'unknown' }
}

// Keep callbacks stable for the lifetime of a WebSocket. A successful push() alone
// is not evidence that the route was shown. Wait for usePathname to confirm it.
export function createLiveNavigation() {
  let path = ''
  let projects: readonly string[] = []
  let push: ((href: string) => void) | null = null
  let pending: { target: string; finish: (ok: boolean) => void } | null = null
  function sync(next: string, allowed: readonly string[], openWorkspace: (href: string) => void) {
    projects = allowed
    push = openWorkspace
    if (path === next) return
    path = next
    pending?.finish(pending.target === path && currentView(path, projects).view !== 'unknown')
  }
  function navigate(view: string, slug?: string): Promise<boolean> {
    const target = livePath(view, slug, projects)
    const open = push
    if (!open || !target || pending) return Promise.resolve(false)
    if (path === target) return Promise.resolve(true)
    return new Promise<boolean>(resolve => {
      const timer = setTimeout(() => finish(false), 8000)
      function finish(ok: boolean) {
        clearTimeout(timer)
        pending = null
        resolve(ok)
      }
      pending = { target, finish }
      try {
        open(target)
      } catch {
        finish(false)
      }
    })
  }
  function dispose() {
    pending?.finish(false)
    path = ''
    push = null
    projects = []
  }
  return { navigate, current: () => currentView(path, projects), sync, dispose }
}
