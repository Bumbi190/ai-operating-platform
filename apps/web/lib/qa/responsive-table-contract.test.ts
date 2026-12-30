import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'

/**
 * Responsive table contract — project surfaces.
 *
 * A `w-full` auto-layout table whose min-content width exceeds its container
 * grows past that container. If the container clips both axes, the overflowing
 * columns are not merely cramped — they are invisible and unreachable, with no
 * scrollbar to hint that anything is missing. On both routes covered here the
 * last column is a link, so clipping it removes a navigation path.
 *
 * What this suite pins is the SEMANTIC requirement, not one spelling of it:
 * the wrapper may not clip horizontally without offering a way to reach the
 * clipped content, and the width floor must sit on the table rather than on
 * the scroll container. Any equivalent affordance satisfies it.
 *
 * Class tokens are matched by pattern rather than spelled out. Tailwind scans
 * lib/**\/*.ts including comments and string literals, so a literal arbitrary
 * value written here would be emitted into the bundle whether or not any page
 * still uses it. That has bitten this project three times.
 */

const read = (rel: string) => readFileSync(resolve(__dirname, '../..', rel), 'utf8')

/** Narrowest canvas at md and above — see the desktop-parity block below. */
const NARROWEST_DESKTOP_CANVAS = 684

/**
 * Content budget per column, expressed type-relatively.
 *
 * M3.1 was reviewed at 640px across five columns of `px-4` cells at 14px text:
 * 128px each, of which 32px is padding and 96px is content. 96/14 gives 6.86em
 * of readable content per column, which is the figure every later surface is
 * sized from — so a table with tighter type or wider padding gets its own floor
 * instead of inheriting a number that was never about its geometry.
 */
const CONTENT_BUDGET_EM = 96 / 14

/** Smallest content width per column any floor may imply, whatever the maths. */
const MIN_CONTENT_PX = 60

/**
 * Ceiling on any floor, with clearance below the narrowest md+ canvas.
 *
 * The content budget above is a comfort target, not a hard requirement, and on a
 * wide-enough table the two collide: /system asks for 761px across six px-6
 * columns, which would bind at lg and put a scrollbar on the desktop table. The
 * parity requirement wins — a floor may never be the reason desktop scrolls — so
 * every floor is min(comfort target, this cap). /system is the first surface
 * where the cap is what binds.
 */
const DESKTOP_CAP = 656

interface Surface {
  id: string
  rel: string
  columns: number
  /** Total horizontal cell padding, both sides. */
  cellPadPx: number
  /** Mean type size across the columns, weighted by column count. */
  avgTypePx: number
  /** The reviewed floor, in px. */
  floor: number
  /**
   * What gives the wrapper its rounded frame. Two of these surfaces name a
   * class at the call site; /system wraps in the shared Panel component, which
   * applies its frame class internally — so reading the call-site className
   * would assert the wrong thing entirely.
   */
  frame: { via: 'class'; token: string } | { via: 'component'; tag: string; token: string }
  /** The table's own type scale utility. */
  typeClass: string
  /**
   * How the header row is produced: not at all, as literal cells, or mapped
   * from an array. Counting `<th` in source only answers the literal case.
   */
  headerMode: 'none' | 'literal' | 'mapped'
  /** Link text in the final column, when the surface has one. */
  action: string | null
  /** Row and data semantics that must survive the change untouched. */
  invariants: string[]
}

const SURFACES: Surface[] = [
  {
    id: 'project runs',
    rel: 'app/(platform)/projects/[slug]/runs/page.tsx',
    columns: 5,
    cellPadPx: 32,
    avgTypePx: 14,
    floor: 640,
    frame: { via: 'class', token: 'rounded-xl' },
    typeClass: 'text-sm',
    headerMode: 'literal',
    action: 'Visa logg',
    invariants: ['RunStatusBadge', 'formatDistanceToNow', 'divide-y divide-border', 'hover:bg-muted/30'],
  },
  {
    id: 'project home',
    // Moved verbatim to the legacy rollback body in vNext Phase 10.
    rel: 'app/(platform)/projects/[slug]/ProjectLegacy.tsx',
    columns: 4,
    cellPadPx: 32,
    avgTypePx: 14,
    floor: 512,
    frame: { via: 'class', token: 'rounded-xl' },
    typeClass: 'text-sm',
    headerMode: 'literal',
    action: 'Visa',
    invariants: ['RunStatusBadge', 'formatDistanceToNow', 'divide-y divide-border', 'hover:bg-muted/30'],
  },
  {
    id: 'agent activity',
    // Phase 13 moved this body verbatim into AgentActivityLegacy (`?ui=legacy`).
    rel: 'app/(platform)/agent-activity/AgentActivityLegacy.tsx',
    columns: 5,
    cellPadPx: 40,
    // Three columns at 12px, two at 10.5px.
    avgTypePx: (3 * 12 + 2 * 10.5) / 5,
    floor: 592,
    // This surface frames itself with the shared panel treatment, which carries
    // its own radius — asserting a utility here would be asserting the wrong thing.
    frame: { via: 'class', token: 'panel' },
    typeClass: 'text-[12px]',
    // Deliberately headerless. Adding one would be inventing labels.
    headerMode: 'none',
    // And it carries no action link; its last column is a duration.
    action: null,
    invariants: ['RunStatusBadge', 'formatDistanceToNow', 'caption-mono', 'r.projectColor'],
  },
  {
    id: 'system',
    // Phase 12 moved this body verbatim into SystemLegacy (`?ui=legacy`).
    rel: 'app/(platform)/system/SystemLegacy.tsx',
    columns: 6,
    cellPadPx: 48,
    // Four columns at 12px, two at 10.5px.
    avgTypePx: (4 * 12 + 2 * 10.5) / 6,
    floor: 656,
    // Wrapped by the shared Panel component, which carries the radius via its
    // own class rather than a utility. The primitive itself is not touched.
    frame: { via: 'component', tag: 'Panel', token: 'panel' },
    typeClass: 'text-[12px]',
    headerMode: 'mapped',
    action: 'runs/${run.id}',
    invariants: ['PulseDot', 'RunStatusBadge', 'isRunning', 'hover:bg-white/[0.025]'],
  },
  {
    id: 'crypto research closed trades',
    rel: 'app/(platform)/crypto-lab/research/page.tsx',
    columns: 5,
    cellPadPx: 16,
    avgTypePx: 14,
    floor: 560,
    frame: { via: 'class', token: 'rounded-2xl' },
    typeClass: 'text-sm',
    headerMode: 'mapped',
    action: null,
    invariants: ['trades.map', 'tabular-nums', 'border-t border-white/10', 'time(t.exit.at)', 'usd(t.pnlUsd)'],
  },
]

/** Class list of the nearest element wrapping the table. */
function wrapperOf(src: string): { tag: string; classes: string[] } {
  const idx = src.indexOf('<table')
  expect(idx).toBeGreaterThan(-1)
  // Any element may be the wrapper — /system uses a Panel component, not a div.
  const preceding = [...src.slice(0, idx).matchAll(/<([A-Za-z][\w.]*)\s+className="([^"]*)"\s*>/g)]
  const nearest = preceding.at(-1)
  if (!nearest) throw new Error('no wrapper element found above the table')
  return { tag: nearest[1], classes: nearest[2].split(/\s+/).filter(Boolean) }
}

function wrapperClasses(src: string): string[] {
  return wrapperOf(src).classes
}

function tableClasses(src: string): string[] {
  const match = src.match(/<table\s+className="([^"]*)"/)
  if (!match) throw new Error('table className not found')
  return match[1].split(/\s+/).filter(Boolean)
}

/** The table's min-width floor in px, or null when it declares none. */
function minWidthFloor(src: string): number | null {
  const token = tableClasses(src).find((c) => new RegExp('^min-w-' + '\\[\\d+px\\]$').test(c))
  return token ? Number(token.match(/\d+/)![0]) : null
}

describe.each(SURFACES)('responsive table · $id stays reachable', (surface) => {
  const SRC = read(surface.rel)

  it('does not clip horizontal overflow', () => {
    // The both-axes form takes the columns away with no way to get them back.
    expect(wrapperClasses(SRC)).not.toContain('overflow-' + 'hidden')
  })

  it('offers a horizontal scroll affordance', () => {
    const scrolls = wrapperClasses(SRC).some((c) =>
      new RegExp('^overflow-x-' + '(auto|scroll)$').test(c),
    )
    expect(scrolls).toBe(true)
  })

  it('keeps clipping the other axis so the rounded frame still holds', () => {
    // The frame is what makes this read as a panel; losing the clip would be a
    // visible desktop change, which these slices are not allowed to make.
    const { tag, classes } = wrapperOf(SRC)
    if (surface.frame.via === 'class') {
      expect(classes).toContain(surface.frame.token)
    } else {
      // The frame is the component's, so assert BOTH that the wrapper is still
      // that component and that the component still supplies the frame class.
      // Changing the shared primitive is out of scope for every M3 slice.
      expect(tag).toBe(surface.frame.tag)
      const primitive = read(`components/platform/os/${surface.frame.tag}.tsx`)
      expect(primitive).toContain(`'${surface.frame.token}'`)
    }
    expect(classes.some((c) => new RegExp('^overflow-y-' + '(hidden|clip)$').test(c))).toBe(true)
  })

  it('reuses the established thin scrollbar treatment', () => {
    expect(wrapperClasses(SRC)).toContain('scrollbar-thin')
  })

  it('puts the floor on the table, never on the scroll container', () => {
    // This is what keeps the overflow local. The wrapper takes its width from
    // the page canvas; if IT carried the floor instead, the floor would push the
    // whole canvas wide and trade a clipped table for a horizontally scrolling
    // page — a worse defect than the one being fixed.
    const wrapper = wrapperClasses(SRC)
    expect(wrapper.some((c) => new RegExp('^min-w-').test(c))).toBe(false)
    expect(wrapper.some((c) => new RegExp('^w-\\[').test(c))).toBe(false)
    expect(tableClasses(SRC).some((c) => new RegExp('^min-w-').test(c))).toBe(true)
  })

  it('declares the reviewed floor', () => {
    // Without a floor the table squeezes toward min-content before it scrolls,
    // which wraps every cell to one word per line first.
    expect(minWidthFloor(SRC)).toBe(surface.floor)
  })

  it('sizes that floor by the shared rule, not by copying another table', () => {
    // One formula for every surface: each column gets the same type-relative
    // content budget plus its own cell padding. A floor lifted from a table with
    // different padding or type scale lands outside the rounding tolerance.
    const perColumn = surface.cellPadPx + CONTENT_BUDGET_EM * surface.avgTypePx
    const derived = Math.min(surface.columns * perColumn, DESKTOP_CAP)
    expect(Math.abs(surface.floor - derived)).toBeLessThanOrEqual(8)
  })

  it('never implies a column narrower than readable', () => {
    const contentPerColumn = surface.floor / surface.columns - surface.cellPadPx
    expect(contentPerColumn).toBeGreaterThanOrEqual(MIN_CONTENT_PX)
  })

  it('leaves the floor non-binding at every width md and above', () => {
    expect(surface.floor).toBeLessThan(NARROWEST_DESKTOP_CANVAS)
  })

  it('still sizes the table to its container at its own type scale', () => {
    expect(tableClasses(SRC)).toContain('w-full')
    expect(tableClasses(SRC)).toContain(surface.typeClass)
  })

  it('keeps its full column count', () => {
    const block = SRC.slice(SRC.indexOf('<table'), SRC.indexOf('</table>'))
    expect((block.match(/<td\b/g) ?? []).length).toBe(surface.columns)
    // A headerless table must stay headerless — adding one would mean inventing
    // labels the surface never had.
    if (surface.headerMode === 'none') {
      expect((block.match(/<th\b/g) ?? []).length).toBe(0)
    } else if (surface.headerMode === 'literal') {
      expect((block.match(/<th\b/g) ?? []).length).toBe(surface.columns)
    } else {
      // Mapped headers: one `<th` template over a literal array of labels, so
      // the array is what carries the real column count.
      const arr = block.match(/\{\[([^\]]*)\]\.map\(/)
      expect(arr).not.toBeNull()
      const labels = arr![1].split(',').map((x) => x.trim()).filter((x) => x.length > 0)
      expect(labels).toHaveLength(surface.columns)
    }
  })

  it('keeps the final-column link reachable and unchanged', () => {
    if (surface.action === null) {
      // Nothing to preserve, and nothing may be added either.
      const block = SRC.slice(SRC.indexOf('<table'), SRC.indexOf('</table>'))
      expect(block).not.toContain('<Link')
      return
    }
    expect(SRC).toContain(surface.action)
    expect(SRC).toContain('/runs/${run.id}')
  })

  it('keeps status rendering, ordering and row semantics', () => {
    for (const token of surface.invariants) expect(SRC).toContain(token)
  })
})

describe('responsive table · desktop presentation is untouched', () => {
  /**
   * Parity here is arithmetic, not observation. `min-width` only binds when the
   * container is narrower than the floor, so proving every floor sits below the
   * narrowest md+ canvas proves `w-full` still governs everywhere it governed
   * before — no rendering required.
   */
  const SIDEBAR_PX = 260
  const LG_PX = 1024
  const OSPAGE_LG_PAD_PX = 40 * 2

  it('derives the canvas from the real shell rather than a guess', () => {
    // If either of these moves, the arithmetic below is stale and must be redone.
    expect(read('app/(platform)/layout.tsx')).toContain(
      `lg:[grid-template-columns:${SIDEBAR_PX}px_minmax(0,1fr)]`,
    )
    expect(read('components/platform/os/OSPage.tsx')).toContain('lg:px-10')
  })

  it('pins the narrowest md+ canvas the floors are checked against', () => {
    // Narrowest md+ canvas is at exactly lg, where the sidebar first appears.
    expect(LG_PX - SIDEBAR_PX - OSPAGE_LG_PAD_PX).toBe(NARROWEST_DESKTOP_CANVAS)
  })

  it('keeps the cap clear of the canvas it exists to protect', () => {
    // The cap is only meaningful while it actually sits below the canvas; if the
    // shell narrowed, every capped floor would start binding at lg at once.
    expect(DESKTOP_CAP).toBeLessThan(NARROWEST_DESKTOP_CANVAS)
    expect(NARROWEST_DESKTOP_CANVAS - DESKTOP_CAP).toBeGreaterThanOrEqual(16)
  })

  it('keeps the runs route free of breakpoint-conditional utilities', () => {
    // A prefixed utility would make mobile and desktop diverge structurally.
    // This route had none before M3.1 and must still have none. Project home
    // carries its own from the stat grid, which is M4 and out of scope here.
    expect(read(SURFACES[0].rel)).not.toMatch(/\b(sm|md|lg|xl):/)
  })

  it('keeps the project-home stat grid a separate concern from the table', () => {
    // M3.2 froze this grid's class string to prove the table slice had not
    // touched it. M4.2 converged the grid on its own authority, so a frozen
    // string is no longer the right guard — and it was always a weak one, since
    // it would have passed on a duplicated container too. What the table
    // contract still needs is that the two stay distinct: the grid is
    // mobile-first, and no table treatment leaked into it.
    const grid = read(SURFACES[1].rel).match(/<div className="([^"]*\bgrid\b[^"]*)"\s*>/)
    expect(grid).not.toBeNull()
    const tokens = grid![1].split(/\s+/)
    expect(tokens.some((c) => new RegExp('^grid-cols-' + '([2-9]|\\d{2})$').test(c))).toBe(false)
    expect(tokens.some((c) => new RegExp('^overflow-x-').test(c))).toBe(false)
    expect(tokens.some((c) => new RegExp('^min-w-').test(c))).toBe(false)
  })
})

describe('responsive table · the audit is closed', () => {
  it('has converged every table the mobile audit found', () => {
    // The reviewed inventory includes the four legacy surfaces and the crypto research table. There is no
    // unconverted-surface guard left to keep, so the closure is asserted
    // instead: no table under (platform) may still clip both axes.
    const roots = ['app/(platform)']
    const files: string[] = []
    const walk = (dir: string) => {
      for (const e of readdirSync(resolve(__dirname, '../..', dir), { withFileTypes: true })) {
        if (e.name.startsWith('.') || e.name === 'node_modules') continue
        const next = `${dir}/${e.name}`
        if (e.isDirectory()) walk(next)
        else if (e.name.endsWith('.tsx')) files.push(next)
      }
    }
    roots.forEach(walk)
    const withTables = files.filter((f) => read(f).includes('<table'))
    expect(withTables.length).toBe(SURFACES.length)
    expect(withTables.sort()).toEqual(SURFACES.map((s) => s.rel).sort())
    for (const rel of withTables) {
      expect(wrapperClasses(read(rel))).not.toContain('overflow-' + 'hidden')
    }
  })
})
