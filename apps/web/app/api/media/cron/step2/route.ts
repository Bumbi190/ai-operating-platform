/**
 * GET /api/media/cron/step2
 *
 * Autonomous pipeline — Step 2 of 3 (< 60s, runs on Vercel Hobby)
 * Schedule: 07:25 UTC and 17:25 UTC
 *
 * Does: Finds step1 output → generates voiceover → uploads audio + timing
 * Next: /api/media/cron/step3 picks up 5 min later
 *
 * Protected by: Authorization: Bearer {CRON_SECRET}
 */

import { dispatchedGenerationIsNotRetryable } from '@/lib/media/orchestrator/retry-authority'
import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { generateVoiceover } from '@/lib/media/elevenlabs'
import { uploadAudio, uploadTimingData, uploadSceneImage } from '@/lib/media/storage'
import { generateNewsImages } from '@/lib/media/ideogram'
import { logRun } from '@/lib/media/run-log'
import { withRetry, nextRetryDelayMs } from '@/lib/media/retry'
import { sendPipelineAlert } from '@/lib/media/alert'
import { isSpendGateEnforced } from '@/lib/cost/spend-gate-flag'
import { admitsVoiceCanary, isActiveVoiceCanaryReceipt, isFreshVoiceCanaryScript, readVoiceCanaryReceipt, voiceCanaryContentSha256, VOICE_CANARY_RENDER_HOLD } from '@/lib/media/voice-canary-policy'
import { MEDIA_PIPELINE_PROJECT } from '@/lib/cost/governed-spend'
import { GLOBAL_ONLY, projectScope } from '@/lib/governance/execution-stop'

export const dynamic    = 'force-dynamic'
export const maxDuration = 60

export async function GET(request: Request) {
  const authHeader = request.headers.get('authorization')
  const cronSecret = process.env.CRON_SECRET
  if (!cronSecret || authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const { searchParams } = new URL(request.url)
  const scriptIdParam = searchParams.get('scriptId')
  const ticket = readVoiceCanaryReceipt(process.env.MEDIA_PROMPT_VOICE_CANARY_RECEIPT)
  const canary = searchParams.has('voiceCanary')
  const now = Date.now()
  const reservedId = isActiveVoiceCanaryReceipt(ticket, now) ? ticket.scriptId : null
  if (canary && !admitsVoiceCanary(ticket, searchParams, isSpendGateEnforced(), now)) {
    return NextResponse.json({ status: 'voice_canary_refused' }, { status: 409 })
  }
  if (!canary && reservedId && scriptIdParam === reservedId) {
    return NextResponse.json({ status: 'nothing_to_do', reason: 'Reserved voice canary' })
  }

  const db = createAdminClient()
  const canaryProject = canary
    ? await db.from('projects').select('id').eq('slug', 'ai-media-automation').maybeSingle()
    : null
  if (canary && (canaryProject?.error || !canaryProject?.data?.id)) {
    return NextResponse.json({ status: 'voice_canary_refused' }, { status: 409 })
  }

  let query = db
    .from('media_scripts')
    .select('id, project_id, hook, script, voice_status, voice_attempts, video_status, generated_at, version, quality_score, updated_at, media_news_items(title)')
    .eq('status', 'approved')
    .order('generated_at', { ascending: false })
    .limit(1)

  if (canary && ticket && canaryProject?.data) {
    query = query.eq('id', ticket.scriptId).eq('project_id', canaryProject.data.id).eq('version', ticket.version)
  } else if (scriptIdParam) {
    // Ordinary manual override finds by ID regardless of age.
    query = query.eq('id', scriptIdParam)
  } else {
    if (reservedId) query = query.neq('id', reservedId)
    // Automatic cron — only look at last 60 min, voice not yet generated
    const cutoff = new Date(Date.now() - 60 * 60 * 1000).toISOString()
    query = query
      .or('voice_status.eq.none,voice_status.is.null')
      .gte('generated_at', cutoff)
  }

  const { data: script } = await query.single()

  if (!script) {
    return NextResponse.json({ status: 'nothing_to_do', reason: 'No script waiting for voice in last 15 min' })
  }

  if (!canary && (script.id === reservedId || script.video_status === VOICE_CANARY_RENDER_HOLD)) {
    return NextResponse.json({ status: 'nothing_to_do', reason: 'Reserved voice canary' })
  }
  const claimTime = Date.now()
  if (canary && (!isActiveVoiceCanaryReceipt(ticket, claimTime) || script.id !== ticket.scriptId
      || script.project_id !== canaryProject?.data?.id || script.version !== ticket.version
      || !script.updated_at || !script.hook || !script.script
      || voiceCanaryContentSha256(script.hook, script.script) !== ticket.contentSha256
      || !isFreshVoiceCanaryScript(script.generated_at, claimTime) || script.voice_attempts !== 0
      || (script.voice_status !== 'none' && script.voice_status !== null)
      || (script.video_status !== 'none' && script.video_status !== null)
      || !script.quality_score || typeof script.quality_score !== 'object'
      || Array.isArray(script.quality_score) || script.quality_score.passed !== true)) {
    return NextResponse.json({ status: 'voice_canary_refused' }, { status: 409 })
  }

  // Claim this exact observed voice status and attempt generation atomically.
  // Two cron/recovery invocations may select the same approved script. A blind
  // UPDATE lets both pay for a voice + three images before either observes the
  // other's progress. Never spend until the conditional write returns our row.
  const status = script.voice_status
  const attempts = script.voice_attempts
  if ((status !== null && status !== 'none' && status !== 'failed')
      || (attempts ?? 0) >= 3) {
    return NextResponse.json({ status: 'nothing_to_do', reason: 'Voice is not claimable' })
  }

  let claim = db.from('media_scripts')
    .update(canary
      ? { voice_status: 'generating', status: 'draft', video_status: VOICE_CANARY_RENDER_HOLD }
      : { voice_status: 'generating' })
    .eq('id', script.id)
    .eq('project_id', script.project_id)
    .eq('status', 'approved')
    .is('published_at', null)
    .is('audio_url', null)
    .is('timing_url', null)
  if (canary && ticket) {
    // The row's UPDATE trigger refreshes updated_at for edits even when
    // version is not bumped. Fence the exact row snapshot without putting
    // the manuscript body in a PostgREST URL.
    claim = claim.eq('version', ticket.version).eq('updated_at', script.updated_at ?? '')
      .or('video_status.eq.none,video_status.is.null')
      .is('video_url', null).is('render_id', null)
  }
  claim = status === null ? claim.is('voice_status', null) : claim.eq('voice_status', status)
  claim = attempts === null ? claim.is('voice_attempts', null) : claim.eq('voice_attempts', attempts)
  const { data: claimed, error: claimError } = await claim.select('id').maybeSingle()
  if (claimError) {
    // A failed CAS read is NOT permission to dispatch expensive provider work.
    return NextResponse.json({ error: 'Voice claim unavailable' }, { status: 503 })
  }
  if (!claimed) {
    return NextResponse.json({ status: 'nothing_to_do', reason: 'Voice already claimed' })
  }
  if (canary && !isActiveVoiceCanaryReceipt(ticket, Date.now())) {
    // The durable hold is already applied; do not dispatch after expiry.
    return NextResponse.json({ status: 'voice_canary_reconcile', rendering: false }, { status: 409 })
  }
  console.log(`[cron/step2] Generating voice for claimed script ${script.id}`)

  try {
    const { script: scriptText, project_id: projectId, hook } = script
    if (!scriptText || !projectId || !hook) throw new Error('Script saknar obligatoriskt fält: script, project_id eller hook')

    // Get news title for image generation
    const newsTitle = Array.isArray(script.media_news_items)
      ? (script.media_news_items[0] as { title?: string })?.title ?? hook
      : (script.media_news_items as { title?: string } | null)?.title ?? hook

    // Generate voice + images in parallel (independent operations)
    console.log(`[cron/step2] Generating voice + 3 images in parallel...`)
    const [voiceResult, rawImageUrls] = await Promise.all([
      // NO idempotency key — deliberately, and proven rather than assumed.
      // `withRetry` sits OUTSIDE the governed boundary, so attempt 1 has already
      // settled (5xx) or released (transport failure) its reservation before the
      // error reaches the retry loop. A stable key therefore makes attempt 2
      // `replay_settled` / `replay_released` — it does not reuse the reservation,
      // it DESTROYS the retry and replaces the real 503 with a spend refusal.
      // Measured in `budget-retry-lifecycle.test.ts` against this exact stack.
      //
      // A key here would also hand one reservation to two dispatches under
      // concurrency. Budget idempotency is not provider-dispatch idempotency.
      // The identity helper and the SQL replay machine are both ready; runtime
      // activation waits for a dispatch-claim design (G3+), because a retry that
      // is refused is worse than a retry that reserves twice.
      withRetry(() => generateVoiceover(scriptText, { context: 'AUTONOMOUS' as const, scope: projectScope({ projectId }) }, 'victoria', MEDIA_PIPELINE_PROJECT),
        // A retry here re-enters `generateVoiceover`, which synthesises again.
        // Only a failure that PROVES nothing was synthesised may repeat it.
        { attempts: canary ? 1 : 2, label: 'ElevenLabs voice',
          isPermanent: dispatchedGenerationIsNotRetryable() }),
      withRetry(() => generateNewsImages(newsTitle, scriptText, 3, { context: 'AUTONOMOUS' as const, scope: projectScope({ projectId }) }, MEDIA_PIPELINE_PROJECT),
        // Three renders per call, so a blind retry buys three more.
        { attempts: canary ? 1 : 2, label: 'Ideogram images',
          isPermanent: dispatchedGenerationIsNotRetryable() }),
    ])

    // Upload everything in parallel
    const [audioUrl, timingUrl, ...storedImageUrls] = await Promise.all([
      uploadAudio(projectId, script.id, voiceResult.audioBuffer),
      uploadTimingData(projectId, script.id, { words: voiceResult.words, durationMs: voiceResult.durationMs }),
      ...rawImageUrls.map((url, i) => uploadSceneImage(projectId, script.id, i, url)),
    ])

    const saveVoice = db.from('media_scripts').update({
      audio_url:    audioUrl,
      timing_url:   timingUrl,
      duration_ms:  voiceResult.durationMs,
      images:       storedImageUrls,
      composition:  'SimpleNewsReel',
      voice_status: 'ready',
    }).eq('id', script.id)

    if (canary) {
      // The hold was set atomically before provider work and is not released here.
      const saved = await saveVoice.eq('project_id', projectId).eq('status', 'draft')
        .eq('video_status', VOICE_CANARY_RENDER_HOLD).eq('voice_status', 'generating')
        .select('id').maybeSingle()
      if (saved.error || !saved.data) throw new Error('Canary output save requires reconciliation')
      return NextResponse.json({ status: 'voice_canary_held', scriptId: script.id, rendering: false })
    }
    await saveVoice

    console.log(`[cron/step2] Done — ${(voiceResult.durationMs / 1000).toFixed(1)}s voice + ${storedImageUrls.length} images for script ${script.id}`)

    await logRun({ workflow: 'Generate Voiceover', context: { scriptId: script.id, durationMs: voiceResult.durationMs, imageCount: storedImageUrls.length } })

    return NextResponse.json({
      status:     'step2_done',
      scriptId:   script.id,
      durationMs: voiceResult.durationMs,
      imageCount: storedImageUrls.length,
      next:       'step3 will run in 5 min',
    })
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'unknown'
    if (canary) {
      console.error('[cron/step2] Canary held for reconciliation')
      return NextResponse.json({ status: 'voice_canary_reconcile', rendering: false }, { status: 500 })
    }
    const attempts  = (script.voice_attempts ?? 0) + 1
    const escalated = attempts >= 3
    // Durabel retry: markera 'failed' + schemalägg nästa försök (drainern tar det).
    // Vid max försök → ingen mer auto-retry, eskalera till operatör (Action Center + mail).
    await db.from('media_scripts').update({
      voice_status:           'failed',
      voice_attempts:         attempts,
      pipeline_next_retry_at: escalated ? null : new Date(Date.now() + nextRetryDelayMs(attempts - 1)).toISOString(),
      pipeline_failed_reason: msg,
    }).eq('id', script.id)
    console.error(`[cron/step2] Failed (försök ${attempts}/3): ${msg}`)
    await sendPipelineAlert({
      cronRoute: 'cron/step2', step: 'voiceover', error: msg,
      severity:  escalated ? undefined : 'warning',
      context:   { scriptId: script.id, attempts, max: 3, escalated, note: escalated ? 'Max försök nått — kräver åtgärd' : 'Återförsök schemalagt' },
    })
    return NextResponse.json({ status: 'voice_failed', error: msg, attempts, escalated }, { status: 500 })
  }
}
