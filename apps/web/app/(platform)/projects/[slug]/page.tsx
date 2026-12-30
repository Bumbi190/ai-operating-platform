import { loadHandlarborsenAnalysisSource } from '@/lib/atlas/project-analytics/handlarborsen-marketplace-source'
import { analysisDraftsEnabled } from '@/lib/atlas/project-analytics/analysis-draft-feature'
import {
  buildAnalysisReviewDraft,
  type AnalysisRuleId,
  type SaveSelector,
} from '@/lib/atlas/project-analytics/analysis-review-contract'
import { hashAnalysisSource } from '@/lib/atlas/project-analytics/analysis-source-binding'
import { HANDLARBORSEN_INSIGHT_RULE_VERSION } from '@/lib/atlas/project-analytics/handlarborsen-insights'
import Link from 'next/link'
import { Suspense } from 'react'
import { notFound } from 'next/navigation'
import { cookies } from 'next/headers'
import { getProjectBySlug, type ResolvedProject } from '@/lib/project/get-project'
import {
  isHandlarborsenProject,
  loadProjectCommandCenter,
  type ProjectCommandCenterModel,
} from '@/lib/os/project-command-center'
import { loadHandlarborsenMarketplaceReport } from '@/lib/atlas/project-analytics/handlarborsen-marketplace-read'
import { readRealDealerMetricsV3 } from '@/lib/atlas/project-analytics/handlarborsen-real-dealer-v3'
import { loadHandlarborsenTraffic } from '@/lib/atlas/project-analytics/handlarborsen-posthog-traffic'
import { HandlarborsenOverview } from '@/components/platform/vnext/HandlarborsenOverview'
import { candidateMemoryEnabled, loadCandidateMemory } from '@/lib/atlas/project-analytics/handlarborsen-competitor-memory-service'
import { candidateReviewEnabled, loadCandidateReviews } from '@/lib/atlas/project-analytics/handlarborsen-candidate-review-service'
import { HandlarborsenOwnerBrief } from '@/components/platform/vnext/HandlarborsenOwnerBrief'
import { ProjectCommandCenter, ProjectCommandCenterLoading } from '@/components/platform/vnext/ProjectCommandCenter'
import { OMNIRA_UI_COOKIE, isVNext, resolveUiGeneration } from '@/lib/ui/generation'
import { ProjectLegacy } from './ProjectLegacy'
import { readProjectStatistics } from '@/lib/overview/project-statistics-reader'
import { ProjectCommandMetrics } from '@/components/platform/vnext/ProjectCommandMetrics'
import { isVimeloProject } from '@/lib/vimelo-sales/hub.mjs'
import { loadVimeloHub } from '@/lib/vimelo-sales/hub-server'
import { VimeloOverview } from '@/components/platform/vnext/VimeloOverview'

/**
 * `/projects/[slug]` — the project.
 *
 * vNext renders the Project Command Center; `?ui=legacy` renders the previous
 * body, moved verbatim into `ProjectLegacy`. Both start from the same guard:
 * the project is resolved through the RLS-bound `getProjectBySlug`, so a slug
 * the session does not own and a slug that does not exist are the same 404, and
 * there is no path to any other project.
 *
 * The legacy branch returns before the Command Center loader is even reached,
 * so a rollback costs nothing and cannot fail on a read it does not use.
 */
export default async function ProjectPage({ params }: { params: { slug: string } }) {
  const { slug } = params

  const project = await getProjectBySlug(slug)
  if (!project) notFound()

  const cookieStore = await cookies()
  const generation = resolveUiGeneration({
    cookie: cookieStore.get(OMNIRA_UI_COOKIE)?.value ?? null,
  })

  if (!isVNext(generation)) return <ProjectLegacy slug={slug} project={project} />

  return (
    <Suspense fallback={<ProjectCommandCenterLoading name={project.name} color={project.color} />}>
      <Link className="inline-flex m-4 px-4 py-2 rounded-full border border-cyan-300/30 text-cyan-200" href={'/projects/'+encodeURIComponent(slug)+'/statistics'}>Projektstatistik ↗</Link>
      <LoadedProjectCommandCenter project={project} />
    </Suspense>
  )
}

async function LoadedProjectCommandCenter({ project }: { project: ResolvedProject }) {
  // Start the existing scoped report beside the workspace model. The fallback
  // keeps the workspace readable while the same report loads for both the
  // overview and owner brief; a refused read unlocks neither.
  const reportPromise = isHandlarborsenProject(project)
    ? analysisDraftsEnabled()
      ? loadHandlarborsenAnalysisSource(project, { allowedProjectIds: [project.id] })
      : loadHandlarborsenMarketplaceReport(project, { allowedProjectIds: [project.id] })
    : null
  const model = await loadProjectCommandCenter(project)
  const metrics = (
    <Suspense fallback={<p role="status">Läser projektstatistik…</p>}>
      <LoadedProjectMetrics project={project} />
    </Suspense>
  )

  if (isVimeloProject(project)) {
    const view = await loadVimeloHub(project, model.links)
    return <ProjectCommandCenter model={model} metrics={metrics} overview={view ? <VimeloOverview view={view} /> : undefined} />
  }

  if (!reportPromise) return <ProjectCommandCenter model={model} metrics={metrics} />

  return (
    <Suspense fallback={<ProjectCommandCenter model={model} overview={<HandlarborsenStatsLoading />} metrics={metrics} />}>
      <LoadedHandlarborsenCommandCenter reportPromise={reportPromise} model={model} project={project} metrics={metrics} />
    </Suspense>
  )
}

async function LoadedProjectMetrics({ project }: { project: ResolvedProject }) {
  // The reader repeats the authenticated project/owner check before using service reads.
  const stats = await readProjectStatistics(project.slug, 7, [project.id]).catch(() => null)
  return <ProjectCommandMetrics stats={stats} href={'/projects/' + encodeURIComponent(project.slug) + '/statistics'} />
}

/** One report feeds both slots after authorization. Until then the boundary
 * streams the existing workspace, without an owner brief or fictional data. */
async function LoadedHandlarborsenCommandCenter({
  reportPromise,
  model,
  project,
  metrics,
}: {
  reportPromise:
    | ReturnType<typeof loadHandlarborsenMarketplaceReport>
    | ReturnType<typeof loadHandlarborsenAnalysisSource>
  model: ProjectCommandCenterModel
  project: ResolvedProject
  metrics: React.ReactNode
}) {
  const result = await reportPromise
  const now = new Date(),
    analysisSelectors: Partial<Record<AnalysisRuleId, SaveSelector>> = {}
  if (analysisDraftsEnabled() && result.status === 'ok' && 'source' in result && result.source) {
    for (const ruleId of ['company-status', 'bid-window'] as const) {
      const selector = {
        ruleId,
        ruleVersion: HANDLARBORSEN_INSIGHT_RULE_VERSION,
        expectedEvidenceHash: hashAnalysisSource(result.source),
      }
      if (buildAnalysisReviewDraft(result.source, result.report, selector, now).status === 'ok')
        analysisSelectors[ruleId] = selector
    }
  }
  const [traffic, realDealerMetrics] = result.status === 'ok'
    ? await Promise.all([
        loadHandlarborsenTraffic(project, { allowedProjectIds: [project.id] }),
        readRealDealerMetricsV3([project.id], now),
      ])
    : [null, null]
  const candidateMemoryFlag = candidateMemoryEnabled()
  const candidateMemory = result.status === 'ok' && candidateMemoryFlag ? await loadCandidateMemory() : null
  const reviewFlag = candidateReviewEnabled()
  const reviews = result.status === 'ok' && reviewFlag ? await loadCandidateReviews() : null
  const overview =
    result.status === 'ok' ? (
      <HandlarborsenOverview
        report={result.report}
        reportHref={model.links.marketplace}
        traffic={traffic}
        realDealerMetrics={realDealerMetrics}
        now={now}
        projectSlug={project.slug}
        analysisSelectors={analysisSelectors}
        candidateMemory={candidateMemory}
        candidateMemoryEnabled={candidateMemoryFlag}
        candidateReviews={reviews}
        candidateReviewEnabled={reviewFlag}
        candidateAudience="owner"
      />
    ) : undefined
  const briefing = result.status === 'ok' ? <HandlarborsenOwnerBrief model={model} report={result.report} /> : undefined
  return <ProjectCommandCenter model={model} overview={overview} briefing={briefing} metrics={metrics} />
}

function HandlarborsenStatsLoading() {
  return (
    <section aria-busy="true" role="status" className="rounded-xl border border-white/10 bg-white/[0.025] p-5">
      <p className="text-sm text-muted-foreground">Läser Handlarbörsens senaste verifierade statistik…</p>
    </section>
  )
}
