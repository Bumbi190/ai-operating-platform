import { notFound } from 'next/navigation'
import { ArrowLeft, ArrowRight, AudioLines } from 'lucide-react'
import { liveProject, liveProjects } from '@/lib/atlas/voice-pilot/live-owner-data'
import { runtimeAssistantConfig } from '@/lib/atlas/voice-pilot/owner-gemini-runtime-free.mjs'
import { resolveOwnerGeminiPreview } from '@/lib/atlas/voice-pilot/owner-gemini-access'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Projektunderlag · Atlas Live', robots: { index: false, follow: false } }

type Card = NonNullable<Awaited<ReturnType<typeof liveProjects>>>[number]
type Detail = NonNullable<Awaited<ReturnType<typeof liveProject>>>
const modes = { active: 'Atlas är aktiv', hibernate: 'Atlas vilar', observer: 'Atlas observerar' }
const path = '/atlas/projektunderlag'
const link = 'inline-flex items-center gap-2 text-sm text-cyan-200 hover:underline underline-offset-4'
const date = (iso: string) =>
  new Intl.DateTimeFormat('sv-SE', { dateStyle: 'medium', timeZone: 'Europe/Stockholm' }).format(
    new Date(iso),
  )

function ProjectCard({ item, detail }: { item: Card; detail?: Detail }) {
  const { profile, facts: f } = item
  const { brief, profile: approved } = detail?.background ?? {}
  const site = f?.sitePlan
  const subs = f?.subscriptions
  const purpose = approved?.description ?? site?.purpose ?? profile?.purpose
  const audience =
    approved?.audience ?? site?.audience ?? (profile && 'audience' in profile ? profile.audience : null)
  const muted = 'text-sm text-slate-300'
  return (
    <article className="flex min-w-0 flex-col gap-3 rounded-2xl border border-sky-200/20 bg-slate-950/60 p-5 text-slate-100 sm:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-xl font-semibold text-white">{item.name}</h2>
        <span className="text-xs text-cyan-200">
          {item.mode ? modes[item.mode] : 'Okänt driftläge'}
          {item.executionPaused ? ' · Körningar pausade' : ''}
        </span>
      </div>
      <p>{purpose ?? 'Projektet saknar en beskrivning som Atlas kan använda.'}</p>
      {audience && (
        <p className={muted}>
          <strong>Målgrupp</strong> · {audience}
        </p>
      )}
      {profile && 'goal' in profile && (
        <p className={muted}>
          <strong>Mål</strong> · {profile.goal}
        </p>
      )}
      {detail && profile && 'offering' in profile && <p>{profile.offering}</p>}
      {approved && <p className={muted}>Projektprofil från {date(approved.asOf)}</p>}
      {site && (
        <p className={muted}>
          Webbplan {site.revision} · {date(site.asOf)} · Planen visar avsikten. Publicering är inte
          verifierad.
        </p>
      )}
      {f ? (
        <div className="space-y-2 border-t border-sky-100/15 pt-3 text-sm text-slate-200">
          <p className="text-xs uppercase tracking-wider text-sky-200">Omnira · {date(f.asOf)}</p>
          <p>
            {f.activeWorkflows ?? '–'} aktiva arbetsflöden · {f.running ?? '–'} pågående körningar ·{' '}
            {f.pendingApprovals ?? '–'} väntande beslut
          </p>
          {!!f.failed24h && (
            <p className="text-amber-200">Misslyckade körningar senaste dygnet · {f.failed24h}</p>
          )}
          {detail && !!f.activeWorkflowNames?.length && (
            <p>Aktiva flöden · {f.activeWorkflowNames.join(', ')}</p>
          )}
          {f.socialDeliveries && (
            <p>
              Bekräftade publiceringar i sociala kanaler senaste veckan · {f.socialDeliveries.confirmed7d} ·
              Senast {date(f.socialDeliveries.lastAt)}
            </p>
          )}
          {f.lastMediaAt && (
            <p>
              Publicerade medieposter senaste veckan · {f.publishedMedia7d} · Senast {date(f.lastMediaAt)}
            </p>
          )}
          {f.lastArticleAt && (
            <p>
              Publicerade artiklar senaste veckan · {f.publishedArticles7d} · Senast {date(f.lastArticleAt)}
            </p>
          )}
          {f.channels?.map((c) => (
            <p key={c.platform}>
              <span className="capitalize">{c.platform === 'youtube' ? 'YouTube' : c.platform}</span> ·{' '}
              {c.followers} {c.platform === 'youtube' ? 'prenumeranter' : 'följare'} den {date(c.date)}
              {c.change7d !== undefined && ' · ' + (c.change7d > 0 ? '+' : '') + c.change7d + ' på sju dagar'}
              {c.stale ? ' · Äldre uppgift' : ''}
            </p>
          ))}
          {subs && (
            <p>
              Abonnemang {date(subs.date)}
              {subs.stale ? ' (äldre uppgift)' : ''} · {subs.active ?? '–'} aktiva · {subs.trialing ?? '–'} på
              prov
            </p>
          )}
          {f.marketplace?.scope === 'includes_tests' && (
            <p className="text-amber-200">
              Rapporten från {date(f.marketplace.date)} innehåller testbolag. Antalet riktiga handlare går
              inte att fastställa.
            </p>
          )}
          {f.partial && (
            <p className="text-amber-200">Delar av underlaget saknas eller går inte att verifiera.</p>
          )}
        </div>
      ) : (
        <p className="text-amber-200">Aktuella mätvärden kunde inte hämtas.</p>
      )}
      {detail ? (
        brief ? (
          <section className="space-y-3 border-t border-sky-100/15 pt-4">
            <h3 className="font-semibold">Lägesrapport · {date(brief.asOf)}</h3>
            {brief.situation && <p>{brief.situation}</p>}
            {brief.recommendations?.length ? (
              <p className={muted}>Rapportens förslag är inte fattade beslut.</p>
            ) : null}
            {brief.whatChanged?.map((s) => (
              <p key={'c' + s}>
                <strong>Förändring</strong> · {s}
              </p>
            ))}
            {brief.whatNeedsYou?.map((s) => (
              <p key={'a' + s}>
                <strong>Behöver dig</strong> · {s}
              </p>
            ))}
            {brief.recommendations?.map((s) => (
              <p key={'r' + s}>
                <strong>Förslag</strong> · {s}
              </p>
            ))}
          </section>
        ) : (
          <p className={muted}>Ingen läsbar lägesrapport kunde hämtas för projektet.</p>
        )
      ) : (
        <a className={link + ' mt-auto pt-2'} href={path + '?project=' + encodeURIComponent(item.slug)}>
          Mer om {item.name} <ArrowRight size={16} aria-hidden />
        </a>
      )}
    </article>
  )
}

// This is an on-demand, read-only view of the same tools. No Gemini session,
// background prefetch, microphone access or retrieval of private conversations.
export default async function ProjectMaterial({
  searchParams,
}: {
  searchParams?: { project?: string | string[] }
}) {
  const config = runtimeAssistantConfig(process.env)
  if (!config?.owner || !(await resolveOwnerGeminiPreview(config.owner))) notFound()
  const query = searchParams?.project
  if (query !== undefined && (typeof query !== 'string' || !query || query.length > 90)) notFound()
  const signal = AbortSignal.timeout(12500)
  const detail = query ? await liveProject(config.owner, query, signal) : null
  const projects = query ? null : await liveProjects(config.owner, signal)
  const regular = (p: Card) => p.kind !== 'test' && p.kind !== 'preview'
  const main = projects?.filter(regular) ?? []
  const other = projects?.filter((p) => !regular(p)) ?? []
  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-8 text-slate-100 sm:px-8">
      <a className={link} href={query ? path : '/atlas?ui=vnext&live=1'}>
        <ArrowLeft size={16} aria-hidden />
        {query ? 'Alla projekt' : 'Till Atlas Live'}
      </a>
      <header className="space-y-3">
        <p className="flex items-center gap-2 text-sm font-medium text-cyan-200">
          <AudioLines size={18} aria-hidden /> Atlas Live
        </p>
        <h1 className="text-3xl font-semibold tracking-tight text-white">Projektunderlag</h1>
        <p className="max-w-2xl text-slate-300">
          Här ser du vad Atlas kan hämta när du frågar om dina projekt. Den här vyn startar inget samtal och
          söker inte i dina chattar.
        </p>
        <a className={link} href={path + '/marknad'}>
          Öppna marknad och webbsökning <ArrowRight size={16} aria-hidden />
        </a>
      </header>
      {detail ? (
        <ProjectCard item={detail} detail={detail} />
      ) : projects ? (
        <>
          {!projects.length && <p>Inga aktiva projekt hittades.</p>}
          <div className="grid gap-4 lg:grid-cols-2">
            {main.map((item) => (
              <ProjectCard key={item.slug} item={item} />
            ))}
          </div>
          {!!other.length && (
            <details>
              <summary className="cursor-pointer text-slate-300">
                Tester och förhandsvisningar ({other.length})
              </summary>
              <div className="mt-4 grid gap-4 lg:grid-cols-2">
                {other.map((item) => (
                  <ProjectCard key={item.slug} item={item} />
                ))}
              </div>
            </details>
          )}
        </>
      ) : (
        <p role="status">Underlaget gick inte att läsa. Kontrollera projektvalet eller försök igen.</p>
      )}
    </div>
  )
}
