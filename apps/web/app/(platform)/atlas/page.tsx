/**
 * Atlas Home — voice-first entry point for Omnira.
 *
 * Above the fold: Atlas orb, greeting, conversation.
 * Below the fold: platform pulse, attention items, businesses.
 * No big dashboard cards visible without scrolling.
 */

import { createAdminClient } from '@/lib/supabase/admin'
import { getAllowedProjectIds } from '@/lib/atlas/isolation'
import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import Link from 'next/link'
import { gatherAtlasContext } from '@/lib/atlas/context'
import { readExecutiveBriefForPrincipal } from '@/lib/atlas/intelligence/principal-read'
import { executiveBriefColumns } from '@/lib/atlas/intelligence/brief-view'
import { OPERATOR_NAME } from '@/lib/atlas/identity'
import { collectAttentionItems } from '@/lib/os/attention'
import { formatEta } from '@/lib/os/priority'
import type { Project } from '@/lib/supabase/types'
import { AtlasVoiceHome } from './AtlasVoiceHome'
import { atlasVoiceConversationEntryEnabled } from '@/lib/atlas/voice-pilot/entry'
import { NightlyFindings } from '@/components/platform/os/NightlyFindings'
import { AgenticButton } from '@/components/platform/os'
import { getMorningBugDigest } from '@/lib/bugs/digest'
import { isPlatformOperatorEmail, resolvePlatformOperator } from '@/lib/auth/platform-operator'
import { AlertTriangle, ArrowRight, Clock } from 'lucide-react'
import { loadAtlasHomeViewModel } from '@/lib/atlas/home-view-model'
import { projectVoiceOwner } from '@/lib/atlas/voice-pilot/owner-projects'
import { resolveOwnerGeminiPreview } from '@/lib/atlas/voice-pilot/owner-gemini-access'
import { AtlasHomeVNext } from '@/components/platform/vnext/AtlasHomeVNext'
import { cookies } from 'next/headers'
import { OMNIRA_UI_COOKIE, isVNext, resolveUiGeneration } from '@/lib/ui/generation'

export const dynamic = 'force-dynamic'

function fmtSEK(n: number): string {
  return new Intl.NumberFormat('sv-SE', { maximumFractionDigits: 0 }).format(Math.round(n)) + ' kr'
}

interface AtlasHomeProps {
  searchParams?: { ui?: string | string[] }
}

export default async function AtlasHome({ searchParams }: AtlasHomeProps) {
  // ?ui= still wins for the request that enters Atlas, exactly as before; the
  // cookie only decides when no explicit choice is present. Both are read
  // through the one canonical resolver rather than compared inline.
  const uiCookies = await cookies()
  const generation = resolveUiGeneration({
    query: searchParams?.ui,
    cookie: uiCookies.get(OMNIRA_UI_COOKIE)?.value ?? null,
  })
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  if (isVNext(generation)) {
    const model = await loadAtlasHomeViewModel()
    if (!model) redirect('/login')
    const [owner,preview] = await Promise.all([projectVoiceOwner(user.id).catch(()=>null),resolveOwnerGeminiPreview(user.id)])
    return <AtlasHomeVNext model={model} voiceHref={atlasVoiceConversationEntryEnabled(user.email) ? '/atlas/rost' : undefined} projectVoice={!!owner} geminiOwnerPreview={preview} showTradingLinks={isPlatformOperatorEmail(user.email)} />
  }


  const db        = createAdminClient()

  // Legacy (rollback) render path. The vNext path above returns earlier and is
  // already scoped inside `loadAtlasHomeViewModel`; this branch was not.
  const allowedProjectIds = await getAllowedProjectIds(db, user.id)
  const ctx       = await gatherAtlasContext(db, allowedProjectIds)

  // The morning bug digest is PLATFORM diagnostics: every project's scan
  // findings and open critical reports, read through the service-role client
  // (Phase 9AC, closure audit #6 A6-2). Its audience is the platform operator,
  // the same one the bug scanner mails. Resolved from the verified session
  // BEFORE any digest read; `?ui=legacy` and the omnira_ui cookie only chose
  // this render path and are not consulted here. Anyone else gets no digest and
  // causes no digest read — the section renders nothing, as on a quiet night.
  const operator  = await resolvePlatformOperator()
  const bugDigest = operator.ok
    ? await getMorningBugDigest(db, operator)
    : { findings: [], reports: [], runAt: null }

  // Executive Brief — conformant apex artifact (EI-S1.2).
  //
  // Read through the principal-scoped boundary, never through the shared-secret
  // internal cron route: a signed-in principal only ever sees a brief they are
  // authorised for, and an unauthorised or not-yet-produced brief degrades to a
  // notice rather than to unscoped data. The legacy executive-summary path is
  // gone: it recomputed its own data on every render (P1/P6) and carried no
  // evidence chain, confidence or provenance.
  const executive = await readExecutiveBriefForPrincipal({ db, userId: user.id })
  const briefColumns = executive.brief ? executiveBriefColumns(executive.brief.body) : null

  // Attention items
  const { data: projectsRaw } = await supabase
    .from('projects')
    .select('id, owner_id, name, slug, color, settings, created_at')
    .order('created_at', { ascending: true })
  // Two independent input paths, so both are scoped independently: `projectsRaw`
  // comes from the RLS client (the database enforces ownership on that read),
  // and the allow-list covers the service-role queries inside the collector.
  const attention  = await collectAttentionItems(db, (projectsRaw ?? []) as Project[], allowedProjectIds)
  const topActions = [...attention.urgent, ...attention.important].slice(0, 5)

  return (
    <div className="min-h-screen">

      {/* ══ VOICE HERO — above the fold ═══════════════════════════════════ */}
      <AtlasVoiceHome operatorName={OPERATOR_NAME} voiceHref={atlasVoiceConversationEntryEnabled(user.email) ? '/atlas/rost' : undefined} />

      {/* ══ SECONDARY DATA — scroll to see ═══════════════════════════════ */}
      <div className="relative z-10 px-4 lg:px-8 pb-16 space-y-6 max-w-3xl mx-auto">

        {/* Divider */}
        <div className="flex items-center gap-4">
          <div className="h-px flex-1 bg-white/[0.05]" />
          <span className="text-[10px] uppercase tracking-[0.15em] text-zinc-700 font-mono">
            Plattformsöversikt
          </span>
          <div className="h-px flex-1 bg-white/[0.05]" />
        </div>

        {/* ── Platform Pulse ──────────────────────────────────────────── */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <PulseStat label="Intäkt (mån)"     value={fmtSEK(ctx.totals.revenueMonthSek)} accent="emerald" />
          <PulseStat label="AI-kostnad (mån)" value={fmtSEK(ctx.totals.costMonthSek)}    accent="indigo" />
          <PulseStat
            label="Väntar godkännande"
            value={String(ctx.totals.pendingApprovals)}
            accent={ctx.totals.pendingApprovals > 0 ? 'amber' : 'muted'}
          />
          <PulseStat
            label="Fel senaste 24h"
            value={String(ctx.totals.failedRuns24h)}
            accent={ctx.totals.failedRuns24h > 0 ? 'red' : 'muted'}
            icon={ctx.totals.failedRuns24h > 0 ? <AlertTriangle className="w-3 h-3" /> : undefined}
          />
        </div>

        {/* ── Prioriterade åtgärder ────────────────────────────────────── */}
        {topActions.length > 0 && (
          <div className="space-y-2">
            <p className="text-[10px] uppercase tracking-[0.15em] text-zinc-600 font-mono">
              Kräver uppmärksamhet · {attention.actionable}
            </p>
            {topActions.map((a) => (
              <div
                key={a.id}
                className="flex items-center gap-3 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3.5 py-2.5 hover:border-white/[0.10] transition-colors"
              >
                <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  a.severity === 'urgent'    ? 'bg-red-400' :
                  a.severity === 'important' ? 'bg-amber-400' : 'bg-indigo-400'
                }`} />
                <div className="flex-1 min-w-0">
                  <p className="text-[13px] font-medium text-zinc-200 truncate">{a.title}</p>
                  <p className="text-[11px] text-zinc-600 truncate">
                    {a.reason}
                    {a.etaMin != null && (
                      <span className="inline-flex items-center gap-1 ml-2 text-zinc-600">
                        <Clock className="w-2.5 h-2.5" /> {formatEta(a.etaMin)}
                      </span>
                    )}
                  </p>
                </div>
                {a.agentic && (
                  <AgenticButton
                    endpoint={a.agentic.endpoint}
                    body={a.agentic.body}
                    label={a.agentic.label}
                  />
                )}
                {a.action && (
                  <Link
                    href={a.action.href}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-400 hover:text-indigo-300 shrink-0"
                  >
                    {a.action.label} <ArrowRight className="w-3 h-3" />
                  </Link>
                )}
              </div>
            ))}
          </div>
        )}

        {/* ── Nattens systemfynd ───────────────────────────────────────── */}
        <NightlyFindings findings={bugDigest.findings} reports={bugDigest.reports} />

        {/* ── Verksamheter ─────────────────────────────────────────────── */}
        <div className="space-y-3">
          <p className="text-[10px] uppercase tracking-[0.15em] text-zinc-600 font-mono">
            Verksamheter
          </p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {ctx.businesses.map((b) => (
              <div
                key={b.id}
                className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-4 space-y-3 hover:border-white/[0.10] transition-colors"
              >
                <div className="flex items-center gap-2">
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: b.color }}
                  />
                  <h3 className="text-[13px] font-medium text-zinc-200 truncate">{b.name}</h3>
                </div>
                {b.focus && (
                  <p className="text-[11px] text-zinc-600 leading-relaxed">{b.focus}</p>
                )}
                <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 pt-1">
                  <BizMetric label="Intäkt (mån)"  value={fmtSEK(b.revenueMonthSek)} />
                  <BizMetric label="Kostnad (mån)" value={fmtSEK(b.costMonthSek)} />
                  <BizMetric label="Leads"         value={String(b.qualifiedLeads)} />
                  <BizMetric label="Publicerat (v)" value={String(b.publishedThisWeek)} />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* ── Briefing-kolumner ────────────────────────────────────────── */}
        {!briefColumns ? (
          <ExecutiveBriefNotice status={executive.status} />
        ) : (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {([
            { title: 'Vad funkade',          items: briefColumns.whatWorked,     dot: 'bg-emerald-400' },
            { title: 'Vad föll',             items: briefColumns.whatFailed,     dot: 'bg-red-400'     },
            { title: 'Kräver uppmärksamhet', items: briefColumns.needsAttention, dot: 'bg-amber-400'   },
          ] as const).map((col) => (
            <div
              key={col.title}
              className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-4 space-y-2"
            >
              <p className="text-[10px] uppercase tracking-[0.15em] text-zinc-600 font-mono">
                {col.title}
              </p>
              {col.items.slice(0, 4).map((t, i) => (
                <div key={i} className="flex items-start gap-2">
                  <span className={`mt-1.5 w-1 h-1 rounded-full shrink-0 ${col.dot}`} />
                  <p className="text-[12px] text-zinc-400 leading-relaxed">{t}</p>
                </div>
              ))}
            </div>
          ))}
        </div>
        )}

      </div>
    </div>
  )
}

// ── Hjälpkomponenter ──────────────────────────────────────────────────────────

/**
 * Static notice shown when no Executive Brief is available to this principal.
 * Deliberately a static message and never a live recomputation: falling back to
 * a direct data call is exactly the P1/P6 violation this migration removed.
 */
function ExecutiveBriefNotice({ status }: { status: string }) {
  const message =
    status === 'not_produced'
      ? 'Executive Brief genereras 06:00 UTC. Ingen brief finns ännu för perioden.'
      : status === 'portfolio_denied' || status === 'project_denied'
        ? 'Executive Brief är inte tillgänglig för ditt konto.'
        : 'Executive Brief är tillfälligt otillgänglig.'

  return (
    <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-4">
      <p className="text-[10px] uppercase tracking-[0.15em] text-zinc-600 font-mono">
        Executive Brief
      </p>
      <p className="mt-2 text-[12px] text-zinc-500 leading-relaxed">{message}</p>
    </div>
  )
}

function PulseStat({
  label, value, accent = 'muted', icon,
}: {
  label: string
  value: string
  accent?: 'emerald' | 'indigo' | 'amber' | 'red' | 'muted'
  icon?: React.ReactNode
}) {
  const color =
    accent === 'emerald' ? 'text-emerald-400' :
    accent === 'indigo'  ? 'text-indigo-400'  :
    accent === 'amber'   ? 'text-amber-400'   :
    accent === 'red'     ? 'text-red-400'     : 'text-zinc-300'

  return (
    <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-4 space-y-1.5">
      <div className="flex items-center gap-1.5">
        <span className="text-[10px] uppercase tracking-[0.12em] text-zinc-600 font-mono">{label}</span>
        {icon && <span className={color}>{icon}</span>}
      </div>
      <div className={`text-xl font-bold tracking-tight font-mono ${color}`}>{value}</div>
    </div>
  )
}

function BizMetric({ label, value }: { label: string; value: string }) {
  return (
    <div className="space-y-0.5">
      <p className="text-[10px] uppercase tracking-[0.12em] text-zinc-700 font-mono">{label}</p>
      <p className="text-[12px] font-semibold font-mono text-zinc-300">{value}</p>
    </div>
  )
}
