import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  VNEXT_NAV,
  VNEXT_QUICK_NAV_HREFS,
  vnextNavGroupsFor,
  vnextNavItems,
  vnextNavItemsFor,
} from '@/lib/nav/vnext-nav'
import { LEGACY_GLOBAL_NAV } from '@/lib/nav/legacy-nav'
import { resolveDestination } from '@/lib/nav/registry'

/**
 * Canonical vNext navigation model.
 *
 * Pins the owner-approved IA, and — more importantly — pins the boundaries the
 * model must not cross: no presentation, no authorization, no legacy coupling,
 * and no renderer wired up yet.
 */

const NAV_SRC = readFileSync(resolve(__dirname, '../nav/vnext-nav.ts'), 'utf8')

describe('vnext nav · approved information architecture', () => {
  it('has the four approved groups in order', () => {
    expect(VNEXT_NAV.map((g) => g.id)).toEqual(['atlas', 'arbete', 'intelligens', 'system'])
    expect(VNEXT_NAV.map((g) => g.label)).toEqual(['Atlas', 'Arbete', 'Intelligens', 'System'])
  })

  it('places every approved destination in its approved group', () => {
    const byGroup = Object.fromEntries(
      VNEXT_NAV.map((g) => [g.id, g.items.map((i) => i.label)]),
    )
    // Organisation joined the Atlas group in Phase 6.5, once /organisation was
    // a real route. It sits with Atlas rather than under Intelligens because it
    // is the operator's own structure seen from Atlas — the Intelligence Graph
    // remains the instrument for relationships and knowledge flow.
    // Projekt (the Project Spiral) joined the Atlas group with Atlas Home vNext
    // (owner ruling, 2026-10-07): one portfolio destination, never a project list.
    expect(byGroup.atlas).toEqual(['Översikt', 'Atlas', 'Omnira Office', 'Chat', 'Bygg med Atlas', 'Organisation', 'Projekt'])
    expect(byGroup.arbete).toEqual([
      'Granskningar', 'Aktivitet', 'Kalender', 'Planering', 'Marknadsgranskning', 'Content Center',
    ])
    expect(byGroup.intelligens).toEqual(['Minne', 'Intelligence Graph', 'Pengar'])
    expect(byGroup.system).toEqual(['System', 'Inställningar'])
  })

  it('adds exactly the destinations legacy could not reach', () => {
    const legacyHrefs = new Set(LEGACY_GLOBAL_NAV.map((i) => i.href))
    const added = vnextNavItems().map((i) => i.href).filter((h) => !legacyHrefs.has(h))
    // /settings was always reachable, but as a footer pill outside the nav model.
    // /organisation is a vNext-only surface — legacy renders a plain list at
    // the same route but has never carried it in its nav model.
    expect(added.sort()).toEqual(['/calendar', '/organisation', '/planning', '/projects', '/settings', '/system'])
  })

  it('carries no individual project links', () => {
    // ProjectRail is the canonical project surface; duplicating projects here is
    // exactly what Stage C removes. The one allowed entry is the portfolio
    // itself — /projects, the Project Spiral — never a /projects/<slug> link.
    for (const item of vnextNavItems()) {
      expect(item.href.startsWith('/projects/')).toBe(false)
    }
    expect(vnextNavItems().filter((i) => i.href.startsWith('/projects')).map((i) => i.href)).toEqual(['/projects'])
  })

  it('does not add Manager', () => {
    expect(vnextNavItems().map((i) => i.href)).not.toContain('/manager')
  })

  it('keeps Overview as the single primary entry', () => {
    expect(vnextNavItems().filter((i) => i.primary).map((i) => i.href)).toEqual(['/dashboard'])
  })

  it('uses unique ids and hrefs', () => {
    const items = vnextNavItems()
    expect(new Set(items.map((i) => i.id)).size).toBe(items.length)
    expect(new Set(items.map((i) => i.href)).size).toBe(items.length)
  })
})

describe('vnext nav · hrefs agree with the destination registry', () => {
  it('matches the registry wherever a destination id exists', () => {
    for (const item of vnextNavItems()) {
      const resolved = resolveDestination(item.id as never)
      if (!resolved) continue // 'system'/'planning' shorthand ids, asserted below
      expect(resolved.href).toBe(item.href)
    }
  })

  it('canonicalizes the knowledge destination to Minne', () => {
    // The registry routes `knowledge` at /memory; mobile surfaced it as
    // "Knowledge" while desktop called the same page "Minne". One identity now.
    const minne = vnextNavItems().find((i) => i.href === '/memory')
    expect(minne?.id).toBe('knowledge')
    expect(minne?.label).toBe('Minne')
    expect(resolveDestination('knowledge')?.href).toBe('/memory')
    expect(vnextNavItems().filter((i) => i.href === '/memory')).toHaveLength(1)
  })
})

describe('vnext nav · surface filtering is layout, not authorization', () => {
  it('desktop shows every item', () => {
    expect(vnextNavItemsFor('desktop')).toHaveLength(vnextNavItems().length)
  })

  it('mobile is a deliberate subset, not a copy', () => {
    const mobile = vnextNavItemsFor('mobile').map((i) => i.href)
    expect(mobile).toEqual(['/dashboard', '/atlas', '/atlas/office', '/chat', '/build', '/projects', '/approvals', '/agent-activity', '/calendar', '/memory', '/settings'])
    expect(mobile.length).toBeLessThan(vnextNavItems().length)
  })

  it('desktop renders all four groups, each with its approved items', () => {
    const groups = vnextNavGroupsFor('desktop')
    expect(groups.map((g) => [g.label, g.items.length])).toEqual([
      ['Atlas', 7], ['Arbete', 6], ['Intelligens', 3], ['System', 2],
    ])
    // Grouping must not have changed the C4 order.
    expect(groups.flatMap((g) => g.items.map((i) => i.href))).toEqual(
      vnextNavItemsFor('desktop').map((i) => i.href),
    )
  })

  it('drops empty groups per surface rather than rendering a bare heading', () => {
    expect(vnextNavGroupsFor('mobile').map((g) => g.id)).toEqual(['atlas', 'arbete', 'intelligens', 'system'])
    expect(vnextNavGroupsFor('desktop').map((g) => g.id)).toEqual(VNEXT_NAV.map((g) => g.id))
  })

  it('every mobile item is also a desktop item', () => {
    const desktop = new Set(vnextNavItemsFor('desktop').map((i) => i.href))
    for (const item of vnextNavItemsFor('mobile')) expect(desktop.has(item.href)).toBe(true)
  })

  it('adds two distinct trading links to both quick menus only when the shell opts in', () => {
    for (const surface of ['desktop', 'mobile'] as const) {
      const base = vnextNavItemsFor(surface)
      const optedIn = vnextNavItemsFor(surface, true)
      const lab = optedIn.filter((item) => item.href === '/crypto-lab')
      expect(lab).toHaveLength(1)
      expect(lab[0].label).toBe('Crypto Lab')
      const axel = optedIn.filter((item) => item.href === '/trading')
      expect(axel).toHaveLength(1)
      expect(axel[0].label).toBe('Axels Trading')
      expect(base).toEqual(optedIn.filter((item) => !['/trading', '/crypto-lab'].includes(item.href)))
    }
    expect(VNEXT_QUICK_NAV_HREFS).toEqual(expect.arrayContaining(['/trading', '/crypto-lab']))
  })

  it('models no permissions, roles or scopes', () => {
    // Navigation visibility must never become an access decision. If a future
    // edit adds these, the boundary has been crossed.
    for (const forbidden of ['permission', 'role', 'authoriz', 'allowed', 'canAccess', 'scope']) {
      expect(NAV_SRC.toLowerCase()).not.toContain(forbidden.toLowerCase() + ':')
    }
  })
})

describe('vnext nav · stays data, and stays unwired', () => {
  it('encodes no presentation', () => {
    expect(NAV_SRC).not.toMatch(/className|text-\[|bg-\[|rgba?\(|#[0-9a-fA-F]{6}/)
  })

  it('is the single source of truth for both vNext surfaces', () => {
    // C2 shipped this unwired, C4 switched the desktop sidebar onto it, and C6
    // brought mobile across. Neither surface may keep a list of its own — that
    // divergence is the drift the model was built to end.
    const sidebar = readFileSync(resolve(__dirname, '../../components/platform/Sidebar.tsx'), 'utf8')
    const mobile = readFileSync(resolve(__dirname, '../../components/platform/vnext/AtlasMobileNav.tsx'), 'utf8')
    expect(sidebar).toContain('vnext-nav')
    expect(mobile).toContain('vnext-nav')
    // Mobile must not rebuild a list from the registry behind the model's back.
    expect(mobile).not.toContain('resolveDestination')
  })

  it('does not import from the legacy definition', () => {
    // Referring to legacy-nav in a comment is fine and useful; importing it
    // would couple the two models so a vNext edit could reach legacy.
    expect(NAV_SRC).not.toMatch(/^\s*import[^\n]*legacy-nav/m)
    expect(LEGACY_GLOBAL_NAV).toHaveLength(12)
  })
})
