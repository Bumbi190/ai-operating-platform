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
import { isThePromptImageProject, PROMPT_IDEOGRAM_DISABLED, THE_PROMPT_IMAGE_PROJECT } from '@/lib/media/prompt-image-policy'
import { logRun } from '@/lib/media/run-log'
import { withRetry, nextRetryDelayMs } from '@/lib/media/retry'
import { sendPipelineAlert } from '@/lib/media/alert'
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

  const db = createAdminClient()

  // Also support ?scriptId=xxx for manual testing (bypasses time window)
  const { searchParams } = new URL(request.url)
  const scriptIdParam = searchParams.get('scriptId')

  let query = db
    .from('media_scripts')
    .select('id, project_id, hook, script, voice_status, voice_attempts, media_news_items(title)')
    .eq('status', 'approved')
    .order('generated_at', { ascending: false })
    .limit(1)

  if (scriptIdParam) {
    // Manual override — find by ID regardless of age
    query = query.eq('id', scriptIdParam)
  } else {
    // Automatic cron — only look at last 60 min, voice not yet generated
    const cutoff = new Date(Date.now() - 60 * 60 * 1000).toISOString()
    query = query
      .neq('project_id', THE_PROMPT_IMAGE_PROJECT)
      .or('voice_status.eq.none,voice_status.is.null')
      .gte('generated_at', cutoff)
  }

  const { data: script } = await query.single()

  if (!script) {
    return NextResponse.json({ status: 'nothing_to_do', reason: 'No script waiting for voice in last 15 min' })
  }

  // Voice and images are acquired together. Do not start either for this project.
  if (isThePromptImageProject(script.project_id)) {
    return NextResponse.json({ status: 'blocked', reason: PROMPT_IDEOGRAM_DISABLED })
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
    .update({ voice_status: 'generating' })
    .eq('id', script.id)
    .eq('project_id', script.project_id)
    .eq('status', 'approved')
    .is('published_at', null)
    .is('audio_url', null)
    .is('timing_url', null)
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
        { attempts: 2, label: 'ElevenLabs voice',
          isPermanent: dispatchedGenerationIsNotRetryable() }),
      withRetry(() => generateNewsImages(newsTitle, scriptText, 3, { context: 'AUTONOMOUS' as const, scope: projectScope({ projectId }) }, MEDIA_PIPELINE_PROJECT),
        // Three renders per call, so a blind retry buys three more.
        { attempts: 2, label: 'Ideogram images',
          isPermanent: dispatchedGenerationIsNotRetryable() }),
    ])

    // Upload everything in parallel
    const [audioUrl, timingUrl, ...storedImageUrls] = await Promise.all([
      uploadAudio(projectId, script.id, voiceResult.audioBuffer),
      uploadTimingData(projectId, script.id, { words: voiceResult.words, durationMs: voiceResult.durationMs }),
      ...rawImageUrls.map((url, i) => uploadSceneImage(projectId, script.id, i, url)),
    ])

    await db.from('media_scripts').update({
      audio_url:    audioUrl,
      timing_url:   timingUrl,
      duration_ms:  voiceResult.durationMs,
      images:       storedImageUrls,
      composition:  'SimpleNewsReel',
      voice_status: 'ready',
    }).eq('id', script.id)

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
