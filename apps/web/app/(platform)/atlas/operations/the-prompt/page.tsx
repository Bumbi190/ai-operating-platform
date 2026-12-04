import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { OSLayer, OSPage } from '@/components/platform/os'
import { getAllowedProjectIds } from '@/lib/atlas/isolation'
import { PROMPT_PERFORMANCE_POST_LIMIT, readPromptSocialPerformance } from '@/lib/atlas/prompt-social-performance'
import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import { LiveRefresh } from '../../activity/LiveRefresh'

export const dynamic = 'force-dynamic'

const number = new Intl.NumberFormat('sv-SE', { maximumFractionDigits: 1 })
const date = new Intl.DateTimeFormat('sv-SE', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Stockholm',
})
const statusLabels = {
  current: 'Aktuell',
  stale: 'Äldre statistik',
  missing: 'Statistik saknas',
  unknown_time: 'Hämtningstid saknas',
}

function formatDate(value: string) {
  const timestamp = Date.parse(value)
  return Number.isFinite(timestamp) ? date.format(timestamp) : 'Tid saknas'
}

export default async function ThePromptStatistics() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const db = createAdminClient()
  const allowedProjectIds = await getAllowedProjectIds(supabase, user.id)
  const performance = await readPromptSocialPerformance(db, allowedProjectIds)
  if (performance.status === 'denied') notFound()

  return (
    <OSPage>
      <LiveRefresh seconds={60} />
      <OSLayer layer="hero">
        <Link href="/atlas/operations" className="text-sm text-muted-foreground underline">Atlas Operations</Link>
        <h1 className="mt-2 text-2xl font-bold tracking-tight">The Prompt · Kanalstatistik</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Upp till {PROMPT_PERFORMANCE_POST_LIMIT} av de senaste publicerade videorna. Den dagliga insamlingen startar kl. 10 svensk vintertid. Tiderna visas i svensk lokal tid.
        </p>
      </OSLayer>
      <OSLayer layer="operational" className="space-y-4">
        {performance.status === 'unavailable' && (
          <p role="status" className="text-sm text-amber-300">Statistiken kunde inte läsas just nu. Vyn försöker igen automatiskt.</p>
        )}
        {performance.status === 'ready' && !performance.posts.length && (
          <p className="text-sm text-muted-foreground">Det finns inga publicerade videor med kanalinformation ännu.</p>
        )}
        {performance.status === 'ready' && performance.posts.map(post => (
          <article key={post.id} className="rounded-xl border border-border bg-card p-4">
            <h2 className="font-semibold">{post.title}</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {post.publishedAt ? <>Publicerad <time dateTime={post.publishedAt}>{formatDate(post.publishedAt)}</time></> : 'Publiceringstid saknas'}
            </p>
            <div className="mt-3 grid gap-3 lg:grid-cols-3">
              {post.channels.map(row => (
                <section key={row.platform} className="rounded-lg border border-border p-3">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h3 className="text-sm font-semibold">{row.channel}</h3>
                    <span className={row.status === 'current' ? 'text-xs text-muted-foreground' : 'text-xs font-medium text-amber-300'}>
                      {statusLabels[row.status]}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {row.fetchedAt ? <>Senast hämtat <time dateTime={row.fetchedAt}>{formatDate(row.fetchedAt)}</time></> : 'Ingen verifierad hämtningstid'}
                  </p>
                  <dl className="mt-3 space-y-1 text-sm">
                    {row.metrics.map(metric => (
                      <div key={metric.key} className="flex justify-between gap-2">
                        <dt className="text-muted-foreground">{metric.label}</dt>
                        <dd className="tabular-nums">{metric.value === null ? 'Saknas' : number.format(metric.value) + (metric.key === 'avg_view_pct' ? ' %' : '')}</dd>
                      </div>
                    ))}
                  </dl>
                </section>
              ))}
            </div>
          </article>
        ))}
      </OSLayer>
    </OSPage>
  )
}
