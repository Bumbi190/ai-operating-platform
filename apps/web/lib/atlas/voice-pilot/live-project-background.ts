import 'server-only'
import { readSocialProfile } from '@/lib/social-launch/profile/store'
import { readExecutiveBriefForPrincipal } from '../intelligence/principal-read'

type Background = {
  profile?: { asOf: string; description?: string; audience?: string }
  brief?: {
    asOf: string
    situation?: string
    whatChanged?: string[]
    recommendations?: string[]
    whatNeedsYou?: string[]
    noMaterialChange?: boolean
  }
}

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i

// The caller resolves the active, owned project and rechecks access after the read.
// Neither reader may be called without a project (null means portfolio for briefs).
export async function projectBackground(
  db: Parameters<typeof readSocialProfile>[0],
  owner: string,
  project: { id: string; slug: string },
  signal: AbortSignal,
  clean: (s: unknown, n: number) => string | null,
): Promise<Background> {
  const { id, slug } = project ?? {}
  if (
    signal.aborted ||
    typeof owner !== 'string' ||
    !uuid.test(owner) ||
    typeof id !== 'string' ||
    !uuid.test(id) ||
    typeof slug !== 'string' ||
    !/^[a-z0-9][a-z0-9_-]{0,80}$/.test(slug)
  )
    return {}

  function date(value: unknown) {
    if (
      typeof value !== 'string' ||
      !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)$/.test(value)
    )
      return null
    const time = Date.parse(value)
    return Number.isFinite(time) ? clean(new Date(time).toISOString().slice(0, 10), 10) : null
  }

  async function profileData(): Promise<Background['profile']> {
    const view = await readSocialProfile(db, { userId: owner, allowedProjectIds: [id] }, { projectId: id })
    if (signal.aborted || view.project?.id !== id || view.project.slug !== slug || !view.revision) return
    const asOf = date(view.revision.createdAt)
    if (!asOf) return
    const description = clean(view.revision.profile?.description, 360)
    const audience = clean(view.revision.profile?.audience, 180)
    if (!description && !audience) return
    return {
      asOf,
      ...(description && { description }),
      ...(audience && { audience }),
    }
  }

  function lines(rows: unknown, field: 'detail' | 'summary') {
    const values: string[] = []
    if (!Array.isArray(rows)) return values
    for (const row of rows.slice(0, 8)) {
      const text = clean(row?.[field], 160)
      if (text && !values.includes(text)) values.push(text)
      if (values.length === 2) break
    }
    return values
  }

  async function briefData(): Promise<Background['brief'] | 'denied'> {
    const { status, brief } = await readExecutiveBriefForPrincipal({
      db,
      userId: owner,
      projectId: id,
    })
    if (status === 'project_denied' || status === 'no_principal' || status === 'portfolio_denied')
      return 'denied'
    if (
      signal.aborted ||
      status !== 'ok' ||
      brief?.kind !== 'executive_brief' ||
      brief.projectId !== id ||
      brief.supersededBy !== null ||
      (brief.subject && (brief.subject.kind !== 'project' || brief.subject.id !== id)) ||
      brief.body?.scope !== 'project' ||
      brief.body.projectId !== id
    )
      return
    const asOf = date(brief.producedAt)
    if (!asOf) return
    const { body } = brief
    // A total across channels cannot establish a trend when reporting coverage changes.
    // Prefer the dated per-channel readings to generated statements about that total.
    const changes = lines(body.whatChanged, 'detail')
    const acrossChannels = changes.some((text) => /\btotal_followers\b/i.test(text))
    const raw = clean(body.situation, 260)
    const situation = acrossChannels
      ? 'Rapportens samlade följarsiffra är svår att tolka. Jämför varje kanal för sig.'
      : raw?.startsWith('No material change in this project')
        ? 'Rapporten noterade ingen större förändring i de källor som granskades.'
        : raw?.includes('material change in this project across the window')
          ? null
          : raw
    const whatChanged = changes.filter((text) => !/\btotal_followers\b/i.test(text))
    const recommendations = lines(body.recommendations, 'summary').filter(
      (s) => !acrossChannels || !/tillväxtmomentum|total_followers/i.test(s),
    )
    const whatNeedsYou = lines(body.whatNeedsYou, 'detail').filter((text) => !recommendations.includes(text))
    if (!situation && !whatChanged.length && !recommendations.length && !whatNeedsYou.length) return
    return {
      asOf,
      ...(situation && { situation }),
      ...(whatChanged.length && { whatChanged }),
      ...(recommendations.length && { recommendations }),
      ...(whatNeedsYou.length && { whatNeedsYou }),
      ...(body.noMaterialChange === true &&
        !whatChanged.length &&
        Array.isArray(body.sourcedFrom) &&
        body.sourcedFrom.length > 0 && { noMaterialChange: true }),
    }
  }

  const [profile, brief] = await Promise.all([
    profileData().catch(() => undefined),
    briefData().catch(() => undefined),
  ])
  if (signal.aborted || brief === 'denied') return {}
  return { ...(profile && { profile }), ...(brief && { brief }) }
}
