import {
  Activity,
  LayoutDashboard,
  CalendarRange,
  Cpu,
  Orbit,
  Building2,
  Lightbulb,
  MessageSquare,
  Megaphone,
  Users,
  Network,
  Newspaper,
  Settings,
  ShieldCheck,
  Sparkles,
  PanelsTopLeft,
  TrendingUp,
  ChartCandlestick,
  type LucideIcon,
} from 'lucide-react'
import type { DestinationId } from '@/lib/nav/registry'

/**
 * Canonical vNext navigation model.
 *
 * ONE definition for both the desktop shell and AtlasMobileNav. Today there are
 * three navigation definitions in the codebase — legacy desktop, vNext desktop
 * (which is still legacy's), and a separate hard-coded mobile list — and they
 * have already drifted: mobile carries a `knowledge` entry the desktop shell has
 * never had. This model exists so a fourth cannot appear and the existing drift
 * has somewhere to converge.
 *
 * WIRED. `Sidebar` renders the desktop shell from `vnextNavGroupsFor('desktop')`
 * whenever the request resolves to the vNext generation; legacy keeps its own
 * frozen definition in legacy-nav.ts. This model was written before that switch
 * happened and said so — it no longer applies, and the note is corrected here
 * rather than left to mislead the next reader into thinking the IA is inert.
 *
 * It remains the single definition for both the desktop shell and
 * AtlasMobileNav, so the drift it was created to absorb still has exactly one
 * place to converge.
 *
 * Scope boundaries this model deliberately respects:
 *
 * - Data only. No CSS, no class names, no colours. Presentation stays in the
 *   components so a theme change never means editing navigation.
 * - Visibility is a LAYOUT concern, never an authorization one. `desktop` and
 *   `mobile` say where an item appears, nothing about who may reach it. Route
 *   access is enforced by middleware and the server, exactly as before, and
 *   hiding an item here grants and denies nothing.
 * - Legacy is untouched. It keeps its own frozen definition in legacy-nav.ts.
 */

export type VNextNavGroupId = 'atlas' | 'arbete' | 'intelligens' | 'system'

export interface VNextNavItem {
  /** Stable identity, and the registry destination where one exists. */
  id: DestinationId | 'system' | 'planning' | 'projects' | 'office' | 'crypto_lab'
  label: string
  href: string
  icon: LucideIcon
  /** Rendered in the desktop sidebar. */
  desktop: boolean
  /**
   * Rendered in the mobile nav. Intentionally narrower than desktop: the mobile
   * sheet is a quick-jump surface, not the full map.
   */
  mobile: boolean
  /** Marks the single home destination, styled distinctly by the shell. */
  primary?: boolean
  detail?: string
}

export interface VNextNavGroup {
  id: VNextNavGroupId
  /** Presentational heading. Groups carry no state — no collapsing in Stage C. */
  label: string
  items: readonly VNextNavItem[]
}

/** Independent trading surfaces. Shell visibility is not route authorization. */
export const AXEL_TRADING_NAV_ITEM = {
  id: 'trading', label: 'Axels Trading', href: '/trading', icon: TrendingUp, desktop: true, mobile: true,
  detail: 'Axels strategi · futures',
} as const satisfies VNextNavItem

/** Private demo workspace, shown only when the server opts in the operator. */
export const CRYPTO_LAB_NAV_ITEM = {
  id: 'crypto_lab', label: 'Crypto Lab', href: '/crypto-lab', icon: ChartCandlestick, desktop: true, mobile: true,
  detail: 'Demo · BTC och ETH',
} as const satisfies VNextNavItem

export const TRADING_NAV_ITEMS = [AXEL_TRADING_NAV_ITEM, CRYPTO_LAB_NAV_ITEM] as const

/** Top-level shortcuts, shared by the desktop and mobile menus. */
export const VNEXT_QUICK_NAV_HREFS: readonly string[] = [
  '/dashboard', '/projects', '/atlas/office', '/calendar', ...TRADING_NAV_ITEMS.map(item => item.href),
]

export const VNEXT_NAV: readonly VNextNavGroup[] = [
  {
    id: 'atlas',
    label: 'Atlas',
    items: [
      { id: 'overview', label: 'Översikt', href: '/dashboard', icon: LayoutDashboard, desktop: true, mobile: true, primary: true },
      { id: 'atlas', label: 'Atlas', href: '/atlas', icon: Sparkles, desktop: true, mobile: true },
      { id: 'office', label: 'Omnira Office', href: '/atlas/office', icon: Building2, desktop: true, mobile: true },
      { id: 'chat', label: 'Chat', href: '/chat', icon: MessageSquare, desktop: true, mobile: true },
      { id: 'build', label: 'Bygg med Atlas', href: '/build', icon: PanelsTopLeft, desktop: true, mobile: true },
      // Andre → Atlas → projects → agents. It belongs to the Atlas group rather
      // than Intelligens because it is the operator's own structure seen from
      // Atlas, not an instrument for understanding the system — that is the
      // Intelligence Graph, and keeping the two apart in the nav is the same
      // boundary Phase 6 enforced in the code. Desktop only: the mobile sheet
      // is a quick-jump surface, and a hierarchy is not a quick jump.
      { id: 'organisation', label: 'Organisation', href: '/organisation', icon: Users, desktop: true, mobile: false },
      // The project cover gallery is a single quick jump to the portfolio on desktop
      // AND mobile. It is NOT a list of individual projects: those remain scoped
      // to the already-authorized cards on Atlas Home and /projects.
      { id: 'projects', label: 'Projekt', href: '/projects', icon: Orbit, desktop: true, mobile: true },
    ],
  },
  {
    id: 'arbete',
    label: 'Arbete',
    items: [
      { id: 'approvals', label: 'Granskningar', href: '/approvals', icon: ShieldCheck, desktop: true, mobile: true },
      { id: 'activity', label: 'Aktivitet', href: '/agent-activity', icon: Activity, desktop: true, mobile: true },
      { id: 'calendar', label: 'Kalender', href: '/calendar', icon: CalendarRange, desktop: true, mobile: true },
      { id: 'planning', label: 'Planering', href: '/planning', icon: CalendarRange, desktop: true, mobile: false },
      { id: 'marketing_queue', label: 'Marknadsgranskning', href: '/atlas/marketing', icon: Megaphone, desktop: true, mobile: false },
      { id: 'content_queue', label: 'Content Center', href: '/atlas/content', icon: Newspaper, desktop: true, mobile: false },
    ],
  },
  {
    id: 'intelligens',
    label: 'Intelligens',
    items: [
      // `knowledge` in the registry routes to /memory; the mobile nav surfaced
      // it under the English label "Knowledge". One destination, one identity.
      { id: 'knowledge', label: 'Minne', href: '/memory', icon: Lightbulb, desktop: true, mobile: true },
      { id: 'intelligence_graph', label: 'Intelligence Graph', href: '/intelligence/graph', icon: Network, desktop: true, mobile: false },
      { id: 'revenue', label: 'Pengar', href: '/revenue', icon: TrendingUp, desktop: true, mobile: false },
    ],
  },
  {
    id: 'system',
    label: 'System',
    items: [
      { id: 'system', label: 'System', href: '/system', icon: Cpu, desktop: true, mobile: false },
      { id: 'settings', label: 'Inställningar', href: '/settings', icon: Settings, desktop: true, mobile: true },
    ],
  },
]

/** Flat item list, in group order. */
export function vnextNavItems(): VNextNavItem[] {
  return VNEXT_NAV.flatMap((group) => [...group.items])
}

/** Items for one surface. Layout filtering only — never an access decision. */
export function vnextNavItemsFor(surface: 'desktop' | 'mobile', showTradingLinks = false): VNextNavItem[] {
  return vnextNavGroupsFor(surface, showTradingLinks).flatMap((group) => group.items)
}

/** Groups for one surface, with empty groups dropped. */
export function vnextNavGroupsFor(surface: 'desktop' | 'mobile', showTradingLinks = false): VNextNavGroup[] {
  return VNEXT_NAV
    .map((group) => {
      const items = showTradingLinks && group.id === 'arbete' ? [...group.items, ...TRADING_NAV_ITEMS] : group.items
      return { ...group, items: items.filter((item) => item[surface]) }
    })
    .filter((group) => group.items.length > 0)
}
