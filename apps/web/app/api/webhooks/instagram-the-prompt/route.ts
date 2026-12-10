import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import { createAdminClient } from '@/lib/supabase/admin'
import { readActiveBinding } from '@/lib/media/social-bindings'
import {
  isManualInstagramProject,
  THE_PROMPT_COMMENT_PROJECT as PROJECT,
  THE_PROMPT_INSTAGRAM_ACCOUNT as ACCOUNT,
} from '@/lib/media/manual-instagram-comments'

export const dynamic = 'force-dynamic'
const headers = { 'Cache-Control': 'private, no-store' }
const reply = (status: number, result: string) => Response.json({ status: result }, { status, headers })
const record = (value: unknown) =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null
const text = (value: unknown) => typeof value === 'string' ? value : ''
const list = (value: unknown): unknown[] => Array.isArray(value) ? value : []
const id = (value: unknown) => typeof value === 'string' && /^[0-9]{1,32}$/.test(value) ? value : ''

export function GET(request: Request) {
  // Meta uses an app-level secret. These settings are dedicated to Comment
  // Intake, not to the existing publishing app and its callback.
  const expected = process.env.META_THE_PROMPT_WEBHOOK_VERIFY_TOKEN
  const { searchParams } = new URL(request.url)
  const proposed = searchParams.get('hub.verify_token')
  const challenge = searchParams.get('hub.challenge')
  const digest = (s: string) => createHash('sha256').update(s).digest()
  if (!expected || !proposed || !challenge || searchParams.get('hub.mode') !== 'subscribe' ||
      !timingSafeEqual(digest(proposed), digest(expected))) return reply(403, 'not_allowed')
  return new Response(challenge, { headers })
}

type Input = { comment_id: string; post_id: string; commenter_name: string; comment_text: string }

export async function POST(request: Request) {
  const secret = process.env.META_THE_PROMPT_WEBHOOK_APP_SECRET
  if (!secret) return reply(503, 'unavailable')
  const signature = request.headers.get('x-hub-signature-256')
  if (!signature || !/^sha256=[a-f0-9]{64}$/i.test(signature)) return reply(401, 'not_allowed')
  const raw = Buffer.from(await request.arrayBuffer())
  if (!timingSafeEqual(createHmac('sha256', secret).update(raw).digest(), Buffer.from(signature.slice(7), 'hex'))) {
    return reply(401, 'not_allowed')
  }
  let payload: ReturnType<typeof record>
  try { payload = record(JSON.parse(raw.toString('utf8'))) }
  catch { return reply(400, 'invalid_json') }
  if (payload?.object !== 'instagram') return reply(200, 'ok')

  const comments = new Map<string, Input>()
  for (const rawEntry of list(payload.entry)) {
    const entry = record(rawEntry)
    if (!entry || id(entry.id) !== ACCOUNT) continue
    for (const rawChange of list(entry.changes)) {
      const change = record(rawChange)
      if (change?.field !== 'comments') continue
      const value = record(change.value)
      if (!value || (value.parent_id != null && value.parent_id !== '')) continue
      const from = record(value.from)
      const commentId = id(value.id), mediaId = id(record(value.media)?.id)
      const username = text(from?.username).trim(), message = text(value.text)
      const author = id(from?.id)
      if (!commentId || !mediaId || !message.trim() || (!author && !username) || author === ACCOUNT) continue
      if (!comments.has(commentId)) comments.set(commentId, {
        comment_id: commentId, post_id: mediaId, commenter_name: username, comment_text: message,
      })
    }
  }
  if (!comments.size) return reply(200, 'ok')

  // The same switch protects the legacy reply worker before credentials,
  // generation or dispatch. Do not silently drop valid deliveries if paused.
  if (!isManualInstagramProject(PROJECT)) return reply(503, 'intake_disabled')
  const db = createAdminClient()
  const check = await readActiveBinding(PROJECT, 'instagram', db)
  if (!check.ok) return reply(503, 'binding_unavailable')
  const binding = check.binding
  if (!binding || binding.blockedAt || binding.projectId !== PROJECT ||
      binding.platform !== 'instagram' || binding.externalAccountId !== ACCOUNT) return reply(200, 'ok')

  const self = binding.accountLabel?.toLowerCase()
  const items = Array.from(comments.values()).filter(item => !self || item.commenter_name.toLowerCase() !== self)
  if (!items.length) return reply(200, 'ok')
  const now = new Date().toISOString()
  const { data: inserted, error } = await db.from('comment_replies').upsert(
    items.map(item => ({ ...item, platform: 'instagram', project_id: PROJECT, reply_status: 'manual_review', received_at: now })),
    { onConflict: 'comment_id', ignoreDuplicates: true },
  ).select('comment_id')
  if (error) return reply(503, 'queue_unavailable')

  // Two Meta apps can deliver the same comment. If the existing receiver got
  // there first, only move the verified exact still-pending item to review.
  // Never overwrite another project, platform, post or terminal reply record.
  const newIds = new Set((inserted ?? []).map(row => row.comment_id))
  for (const item of items) {
    if (newIds.has(item.comment_id)) continue
    const { error: promotionError } = await db.from('comment_replies')
      .update({ project_id: PROJECT, reply_status: 'manual_review' })
      .eq('platform', 'instagram').eq('comment_id', item.comment_id).eq('post_id', item.post_id)
      .eq('reply_status', 'pending').is('replied_at', null).or('project_id.is.null,project_id.eq.' + PROJECT)
    if (promotionError) return reply(503, 'queue_unavailable')
  }
  return reply(200, 'ok')
}
