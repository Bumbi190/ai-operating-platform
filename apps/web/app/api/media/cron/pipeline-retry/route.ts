/**
 * GET /api/media/cron/pipeline-retry
 *
 * Lager B — durabel steg-retry för media-pipelinen. Körs var 5:e minut
 * (cron: omnira_pipeline_retry). Ersätter den smala reset_stuck_images.
 *
 * Gör tre saker så inget innehåll kan utebli tyst:
 *   1. STUCK: steg som fastnat i 'generating'/'generating_images' >8 min → markeras
 *      failed (med attempts++) så de retrias.
 *   2. RETRY: steg i 'failed' med attempts<3 och förfallen next_retry_at → körs om
 *      via step2/step3 (?scriptId kringgår tidsfönstret). Färska (≤4 dagar) endast.
 *   3. STEP1-VAKT: rapportera dagsstatus utan ny jakt eller extra modellkostnad.
 *
 * Max attempts (3) nådda → ingen mer auto-retry; ytas i Operations Center + Action
 * Center (steget förblir 'failed' med next_retry_at = null).
 *
 * Skyddad med: Authorization: Bearer {CRON_SECRET}
 */
import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { eligibleForTechnicalQualityRetry } from '@/lib/media/quality-retry-policy'
import { MIRA_NARRATION_LIMIT } from '@/lib/media/script-prompt'
import { PLATFORM_SOCIAL_PROJECT_SLUG } from '@/lib/media/social-destination'
import { isSpendGateEnforced } from '@/lib/cost/spend-gate-flag'
import { validatedVoiceOrphanRecoveryStartAt } from '@/lib/media/voice-orphan-recovery-policy'
import { IDEOGRAM_RETIREMENT_RENDER_FILTER, isThePromptImageProject, THE_PROMPT_IMAGE_PROJECT } from '@/lib/media/prompt-image-policy'

export const dynamic     = 'force-dynamic'
export const maxDuration = 300

const PROMPT_SLUG = 'ai-media-automation'
const MAX_ATTEMPTS = 3
const FRESH_DAYS   = 4
const PER_TICK     = 2   // max omkörningar per steg-typ per tick (skyddar budgeten)

function log(msg: string) { console.log(`[cron/pipeline-retry] ${msg}`) }

export async function GET(request: Request) {
  const cronSecret = process.env.CRON_SECRET
  if (!cronSecret || request.headers.get('authorization') !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const db   = createAdminClient()
  const base = process.env.NEXT_PUBLIC_SITE_URL ?? 'https://ai-operating-platform-web.vercel.app'
  const nowIso       = new Date().toISOString()
  const eightMinAgo  = new Date(Date.now() - 8 * 60_000).toISOString()
  const tenMinAgo    = new Date(Date.now() - 10 * 60_000).toISOString()
  const sixHoursAgo  = new Date(Date.now() - 6 * 60 * 60_000).toISOString()
  const freshCutoff  = new Date(Date.now() - FRESH_DAYS * 86_400_000).toISOString()
  const results: Record<string, unknown> = {}

  const callStep = async (path: string, scriptId: string) => {
    try {
      const res = await fetch(`${base}${path}?scriptId=${scriptId}`, {
        method: 'GET',
        headers: cronSecret ? { Authorization: `Bearer ${cronSecret}` } : {},
        signal: AbortSignal.timeout(90_000),
      })
      return { scriptId, ok: res.ok, status: res.status }
    } catch (e) {
      return { scriptId, ok: false, error: e instanceof Error ? e.message : 'fel' }
    }
  }

  // ── 1. STUCK → failed (med attempts++) ────────────────────────────────────────
  await db.from('media_scripts')
    .update({ voice_status: 'failed', pipeline_next_retry_at: nowIso, pipeline_failed_reason: 'Fastnade i voice-generering (>8 min)' })
    .eq('voice_status', 'generating').eq('status', 'approved').lt('updated_at', eightMinAgo)
  await db.from('media_scripts')
    .update({ video_status: 'failed', pipeline_next_retry_at: nowIso, pipeline_failed_reason: 'Fastnade i bild-/render-start (>8 min)' })
    .eq('video_status', 'generating_images').eq('status', 'approved').lt('updated_at', eightMinAgo)

  // ── 2a. RETRY step2 (voice 'failed', attempts kvar, förfallen) ────────────────
  const { data: voiceDue } = await db.from('media_scripts')
    .select('id')
    .eq('voice_status', 'failed').eq('status', 'approved')
    .neq('project_id', THE_PROMPT_IMAGE_PROJECT)
    .lt('voice_attempts', MAX_ATTEMPTS)
    .gte('generated_at', freshCutoff)
    .or(`pipeline_next_retry_at.is.null,pipeline_next_retry_at.lte.${nowIso}`)
    .order('generated_at', { ascending: true })
    .limit(PER_TICK)
  results.voiceRetried = []
  for (const s of (voiceDue ?? [])) {
    log(`Retry step2 för ${s.id}`)
    ;(results.voiceRetried as unknown[]).push(await callStep('/api/media/cron/step2', s.id))
  }

  // ── 2a-rescue. APPROVED but voice never started after a delayed step1 ────
  // Cron step2 normally runs 5 minutes after step1 and sees only a 60-minute
  // window. A step1 rescued AFTER its slot can be left in voice_status=none
  // forever: failed-voice retry and ready-voice render recovery both miss it.
  // Observe such candidates, but do NOT spend or replay missed content unless
  // the operator explicitly enables this narrowly scoped recovery. A strict
  // spend gate AND an operator-provided UTC creation cutoff are required.
  // Activation must never buy assets for missed slots created before cutover.
  const voiceRescueCutover = validatedVoiceOrphanRecoveryStartAt(
    process.env.MEDIA_PROMPT_VOICE_ORPHAN_RECOVERY_FROM_UTC, new Date(),
  )
  const voiceRescueMayDispatch =
    process.env.MEDIA_PROMPT_VOICE_ORPHAN_RECOVERY_ENABLED === 'true'
    && isSpendGateEnforced()
    && voiceRescueCutover !== null
  results.voiceOrphanRescued = []
  results.voiceOrphanCandidates = 0
  const { data: voiceProject, error: voiceProjectError } = await db.from('projects')
    .select('id').eq('slug', PROMPT_SLUG).maybeSingle()

  // A technically failed editorial gate must never silently kill both daily
  // publications. Recheck ONE recent draft in a separate budgeted request.
  // The recheck route uses a single versioned CAS claim and never bypasses QA.
  results.qualityRechecked = []
  results.qualityRecoveryVoice = []
  if (!voiceProjectError && voiceProject?.id) {
    const { data: qualityDue, error: qualityFindError } = await db.from('media_scripts')
      .select('id,project_id,news_item_id,status,version,hook,script,quality_score,generated_at,published_at,voice_status,video_status,audio_url,video_url,media_news_items(project_id,raw_output)')
      .eq('project_id', voiceProject.id)
      .eq('status', 'pending_review').in('version', [1, 2])
      .gte('generated_at', sixHoursAgo).lt('generated_at', tenMinAgo)
      .order('generated_at', { ascending: false }).limit(1)
    if (!qualityFindError) {
      for (const script of qualityDue ?? []) {
        // Rechecks score the exact text. They cannot shorten a narration or
        // repair a factual rejection. The endpoint still revalidates and claims.
        if (!eligibleForTechnicalQualityRetry(script, THE_PROMPT_IMAGE_PROJECT, Date.now())
          || !script.news_item_id || !script.hook?.trim() || !script.script?.trim()
          || script.script.length > MIRA_NARRATION_LIMIT) continue
        // Mira's v1 snapshot requires primary evidence. The legacy summary
        // evaluator advances to v3 and cannot recover that exact slot.
        const news = script.media_news_items
        const data = news?.raw_output
        if (news?.project_id !== script.project_id || !data || typeof data !== 'object'
          || Array.isArray(data) || 'mira_source_observation' in data) continue
        const result = await callStep('/api/media/cron/quality-recheck', script.id)
        ;(results.qualityRechecked as unknown[]).push(result)
        if (result.ok) {
          const { data: rechecked } = await db.from('media_scripts')
            .select('status').eq('id', script.id)
            .eq('project_id', voiceProject.id).maybeSingle()
          if (rechecked?.status === 'approved' && !isThePromptImageProject(voiceProject.id)) {
            // The original step2 slot may already have passed. Its CAS claim
            // prevents double audio/image spending against a concurrent cron.
            ;(results.qualityRecoveryVoice as unknown[]).push(
              await callStep('/api/media/cron/step2', script.id),
            )
          }
        }
      }
    }
  }

  if (!voiceProjectError && voiceProject?.id) {
    let voiceQuery = db.from('media_scripts')
      .select('id')
      .eq('project_id', voiceProject.id)
      .eq('status', 'approved')
      .or('voice_status.eq.none,voice_status.is.null')
      .is('audio_url', null).is('timing_url', null).is('published_at', null)
      .lt('voice_attempts', MAX_ATTEMPTS)
      .gte('generated_at', sixHoursAgo)
      .lt('generated_at', tenMinAgo)
    const eligibleVoiceRescue = voiceRescueMayDispatch && !isThePromptImageProject(voiceProject.id)
    if (eligibleVoiceRescue && voiceRescueCutover) {
      voiceQuery = voiceQuery.gte('generated_at', voiceRescueCutover)
    }
    const { data: voiceOrphans, error: voiceOrphanError } = await voiceQuery
      .order('generated_at', { ascending: true })
      .limit(PER_TICK)
    if (!voiceOrphanError) {
      results.voiceOrphanCandidates = voiceOrphans?.length ?? 0
      if (eligibleVoiceRescue) {
        for (const s of (voiceOrphans ?? [])) {
          log(`Rescue newly approved voice orphan (step2) för ${s.id}`)
          ;(results.voiceOrphanRescued as unknown[]).push(await callStep('/api/media/cron/step2', s.id))
        }
      }
    }
  }

  // ── 2b. RETRY step3 (video 'failed', voice klar, attempts kvar, förfallen) ────
  const { data: renderDue } = await db.from('media_scripts')
    .select('id')
    .eq('video_status', 'failed').eq('voice_status', 'ready').eq('status', 'approved')
    .or(IDEOGRAM_RETIREMENT_RENDER_FILTER)
    .lt('render_attempts', MAX_ATTEMPTS)
    .gte('generated_at', freshCutoff)
    .or(`pipeline_next_retry_at.is.null,pipeline_next_retry_at.lte.${nowIso}`)
    .order('generated_at', { ascending: true })
    .limit(PER_TICK)
  results.renderRetried = []
  for (const s of (renderDue ?? [])) {
    log(`Retry step3 för ${s.id}`)
    ;(results.renderRetried as unknown[]).push(await callStep('/api/media/cron/step3', s.id))
  }

  // ── 2b-rescue. ORPHAN: voice klar men render startade ALDRIG (video_status 'none'/null) ─
  // Dött tillstånd som ingen annan regel täcker: 2b kräver video_status='failed', och den
  // schemalagda step3 tittar bara på scripts < 60 min. Om step3:s ordinarie slot missas/
  // hinner inte (t.ex. voice blev klart sent efter en STUCK-flaggning) blir scriptet kvar
  // med video_status='none' och fastnar tyst. Vi kräver ≥10 min ålder så vi inte krockar med
  // den ordinarie step3-körningen (step3 går ~10 min efter generering). Färska (≤4 dagar).
  const { data: orphanDue } = await db.from('media_scripts')
    .select('id')
    .or('video_status.eq.none,video_status.is.null')
    .eq('voice_status', 'ready').eq('status', 'approved')
    .is('published_at', null)
    .or(IDEOGRAM_RETIREMENT_RENDER_FILTER)
    .lt('render_attempts', MAX_ATTEMPTS)
    .gte('generated_at', freshCutoff)
    .lt('generated_at', tenMinAgo)
    .order('generated_at', { ascending: true })
    .limit(PER_TICK)
  results.renderOrphanRescued = []
  for (const s of (orphanDue ?? [])) {
    log(`Rescue orphan render (step3) för ${s.id}`)
    ;(results.renderOrphanRescued as unknown[]).push(await callStep('/api/media/cron/step3', s.id))
  }

  // ── 2b2. BREAKING: polla render för videos som fastnat i 'rendering' (seg Lambda) ─
  const { data: breakingRendering } = await db.from('media_scripts')
    .select('id')
    .eq('breaking', true).eq('video_status', 'rendering').eq('status', 'approved')
    .is('published_at', null)
    .gte('generated_at', freshCutoff)
    .order('generated_at', { ascending: true })
    .limit(PER_TICK)
  results.breakingRenderPolled = []
  for (const s of (breakingRendering ?? [])) {
    log(`Breaking render-poll (step4) för ${s.id}`)
    ;(results.breakingRenderPolled as unknown[]).push(await callStep('/api/media/cron/step4', s.id))
  }

  // ── 2c. BREAKING: publicera ready newsjacking-videos OMEDELBART (ej 08/18-slot) ─
  // DESTINATION (Phase 9AC, closure audit #6 A6-3): these hops post to the
  // PLATFORM's own accounts, so only the platform social project's breaking
  // videos are due here. Another tenant's breaking video is theirs to render
  // (9W), not the platform's to post.
  const { data: breakingDue } = await db.from('media_scripts')
    .select('id, projects!inner ( slug )')
    .eq('breaking', true).eq('video_status', 'ready').eq('status', 'approved')
    .is('published_at', null)
    .eq('projects.slug', PLATFORM_SOCIAL_PROJECT_SLUG)
    .gte('generated_at', freshCutoff)
    .order('generated_at', { ascending: true })
    .limit(PER_TICK)
  results.breakingPublished = []
  for (const s of (breakingDue ?? [])) {
    log(`Breaking-publicering för ${s.id}`)
    const pub = await callStep('/api/media/cron/publish', s.id)
    const yt  = await callStep('/api/media/cron/youtube', s.id)
    ;(results.breakingPublished as unknown[]).push({ scriptId: s.id, publish: pub, youtube: yt })
  }

  // 3. Observe only. The scheduled morning and evening jobs own Step 1.
  // Never run another hunt from a five-minute tick, even on a failed lookup.
  const day = new Date(nowIso)
  if ([9, 12, 15].includes(day.getUTCHours()) && !voiceProjectError && voiceProject?.id) {
    day.setUTCHours(0, 0, 0, 0)
    const { count, error } = await db.from('media_scripts')
      .select('id', { count: 'exact', head: true })
      .eq('project_id', voiceProject.id)
      .gte('generated_at', day.toISOString())
    results.step1Guard = error || count == null
      ? { ok: false, status: 'lookup_unavailable' }
      : { ok: count > 0, scriptsToday: count, status: 'observation_only' }
  }

  return NextResponse.json({ ranAt: nowIso, ...results })
}
