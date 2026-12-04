import 'server-only'

import { assertProjectAllowed, scopeProjectFilter } from './isolation'
import { PLATFORM_SOCIAL_PROJECT_SLUG } from '../media/social-destination'
import type { createAdminClient } from '../supabase/admin'

const channels = [
  { id: 'instagram', label: 'Instagram', postId: 'instagram_media_id', url: 'instagram_url', metrics: ['views', 'reach', 'likes', 'comments', 'saved', 'shares', 'total_interactions'] },
  { id: 'facebook', label: 'Facebook', postId: 'facebook_post_id', url: 'facebook_url', metrics: ['views', 'reach', 'impressions', 'likes', 'comments', 'shares', 'total_interactions'] },
  { id: 'youtube', label: 'YouTube', postId: 'youtube_video_id', url: 'youtube_url', metrics: ['views', 'likes', 'comments', 'total_interactions', 'avg_view_pct'] },
] as const

const metricLabels = {
  views: 'Visningar',
  reach: 'Räckvidd',
  impressions: 'Exponeringar',
  likes: 'Gilla-markeringar',
  comments: 'Kommentarer',
  saved: 'Sparningar',
  shares: 'Delningar',
  total_interactions: 'Interaktioner',
  avg_view_pct: 'Genomsnittlig visad andel',
} as const

type Platform = typeof channels[number]['id']
type Metric = keyof typeof metricLabels
type PostId = typeof channels[number]['postId']
type PostUrl = typeof channels[number]['url']
type Script = Record<PostId | PostUrl, string | null> & {
  id: string
  hook: string | null
  published_at: string | null
}
type Insight = Record<PostId, string | null> & Record<Metric, number | null> & {
  script_id: string
  platform: Platform
  fetched_at: string | null
}

type PerformanceRow = {
  platform: Platform
  channel: typeof channels[number]['label']
  metrics: { key: Metric; label: string; value: number | null }[]
  fetchedAt: string | null
  status: 'current' | 'stale' | 'missing' | 'unknown_time'
}
type PerformancePost = {
  id: string
  title: string
  publishedAt: string | null
  channels: PerformanceRow[]
}
type Performance = { status: 'denied' | 'unavailable' } | { status: 'ready'; posts: PerformancePost[] }

export const PROMPT_PERFORMANCE_POST_LIMIT = 30

function latestExpectedCollection(now: number): number {
  const cutoff = new Date(now)
  cutoff.setUTCHours(9, 0, 0, 0)
  // The job starts at 09 UTC; give it time to finish before marking yesterday's result as old.
  if (now < cutoff.getTime() + 15 * 60_000) cutoff.setUTCDate(cutoff.getUTCDate() - 1)
  return cutoff.getTime()
}

function assemblePosts(scripts: Script[], insights: Insight[], now: number): PerformancePost[] {
  const byPost = new Map(insights.map(row => [row.script_id + ':' + row.platform, row]))
  const expected = latestExpectedCollection(now)

  return scripts.flatMap(script => {
    const rows = channels.flatMap((channel): PerformanceRow[] => {
      const postId = script[channel.postId]
      if (!postId && !script[channel.url]) return []
      const candidate = byPost.get(script.id + ':' + channel.id)
      // A retry can republish a script with a new provider ID. Never attach the old post's metrics.
      const insight = postId && candidate?.[channel.postId] === postId ? candidate : undefined
      const metrics = channel.metrics.map(key => {
        const value = insight?.[key]
        return { key, label: metricLabels[key], value: typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null }
      })
      const timestamp = insight?.fetched_at ? Date.parse(insight.fetched_at) : NaN
      const fetchedAt = Number.isFinite(timestamp) && timestamp <= now ? insight?.fetched_at ?? null : null
      const status = metrics.every(metric => metric.value === null) ? 'missing'
        : !fetchedAt ? 'unknown_time'
        : timestamp < expected ? 'stale' : 'current'
      return [{ platform: channel.id, channel: channel.label, metrics, fetchedAt, status }]
    })
    if (!rows.length) return []
    return [{ id: script.id, title: script.hook?.trim() || 'Publicerad video', publishedAt: script.published_at, channels: rows }]
  })
}

export async function readPromptSocialPerformance(
  db: ReturnType<typeof createAdminClient>,
  allowedProjectIds: string[],
  now = Date.now(),
): Promise<Performance> {
  if (!allowedProjectIds.length) return { status: 'denied' }
  try {
    const { data: project, error: projectError } = await db.from('projects')
      .select('id').eq('slug', PLATFORM_SOCIAL_PROJECT_SLUG)
      .in('id', scopeProjectFilter(allowedProjectIds)).maybeSingle()
    if (projectError || !assertProjectAllowed(project?.id, allowedProjectIds) || !project) return { status: 'denied' }

    // The existing collector uses fields added after the generated Supabase types.
    const { data: scripts, error: scriptsError } = await db.from('media_scripts')
      .select('id,hook,published_at,instagram_media_id,facebook_post_id,youtube_video_id,instagram_url,facebook_url,youtube_url')
      .eq('project_id', project.id).eq('status', 'published')
      .or('instagram_media_id.not.is.null,facebook_post_id.not.is.null,youtube_video_id.not.is.null,instagram_url.not.is.null,facebook_url.not.is.null,youtube_url.not.is.null')
      .order('published_at', { ascending: false, nullsFirst: false }).order('id')
      .limit(PROMPT_PERFORMANCE_POST_LIMIT).overrideTypes<Script[], { merge: false }>()
    if (scriptsError || !scripts) return { status: 'unavailable' }
    if (!scripts.length) return { status: 'ready', posts: [] }

    const { data: insights, error: insightsError } = await db.from('media_insights')
      .select('script_id,platform,fetched_at,instagram_media_id,facebook_post_id,youtube_video_id,views,reach,impressions,likes,comments,saved,shares,total_interactions,avg_view_pct')
      .eq('project_id', project.id).in('script_id', scripts.map(script => script.id))
      .in('platform', channels.map(channel => channel.id))
      .overrideTypes<Insight[], { merge: false }>()
    if (insightsError || !insights) return { status: 'unavailable' }
    return { status: 'ready', posts: assemblePosts(scripts, insights, now) }
  } catch {
    return { status: 'unavailable' }
  }
}
