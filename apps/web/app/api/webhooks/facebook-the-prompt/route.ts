import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import { createAdminClient } from '@/lib/supabase/admin'
import { readActiveBinding } from '@/lib/media/social-bindings'

export const dynamic = 'force-dynamic'

const PROJECT = 'a8a1b1f6-c222-4893-9399-b1fb3bc2fa52'
const PAGE = '1138612202672850'
const privateHeaders = { 'Cache-Control': 'private, no-store' }

const obj = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null
const text = (value: unknown) => typeof value === 'string' ? value : ''
const id = (value: unknown) => typeof value === 'string' ? value :
  typeof value === 'number' && Number.isSafeInteger(value) ? String(value) : ''
const array = (value: unknown): unknown[] => Array.isArray(value) ? value : []
const reply = (status: number, result: string) => Response.json({ status: result }, { status, headers: privateHeaders })

export function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const expected = process.env.META_THE_PROMPT_WEBHOOK_VERIFY_TOKEN || process.env.WEBHOOK_VERIFY_TOKEN
  const proposed = searchParams.get('hub.verify_token')
  const challenge = searchParams.get('hub.challenge')
  const digest = (s: string) => createHash('sha256').update(s).digest()
  if (!expected || !proposed || !challenge || searchParams.get('hub.mode') !== 'subscribe' ||
      !timingSafeEqual(digest(proposed), digest(expected))) {
    return reply(403, 'not_allowed')
  }
  return new Response(challenge, { headers: privateHeaders })
}

export async function POST(request: Request) {
  const secret = process.env.META_APP_SECRET
  if (!secret) return reply(503, 'unavailable')
  const raw = Buffer.from(await request.arrayBuffer())
  const signature = request.headers.get('x-hub-signature-256')
  if (!/^sha256=[a-f0-9]{64}$/i.test(signature ?? '') || !signature ||
      !timingSafeEqual(createHmac('sha256', secret).update(raw).digest(), Buffer.from(signature.slice(7), 'hex'))) {
    return reply(401, 'not_allowed')
  }

  let payload: Record<string, unknown> | null
  try { payload = obj(JSON.parse(raw.toString('utf8'))) }
  catch { return reply(400, 'invalid_json') }
  if (payload?.object !== 'page') return reply(200, 'ok')

  const comments = new Map<string, {
    platform: 'facebook'; project_id: string; comment_id: string; post_id: string
    commenter_name: string; comment_text: string; reply_status: 'manual_review'
  }>()
  for (const rawEntry of array(payload.entry)) {
    const entry = obj(rawEntry)
    if (!entry || id(entry.id) !== PAGE) continue
    for (const rawChange of array(entry.changes)) {
      const change = obj(rawChange)
      if (change?.field !== 'feed') continue
      const value = obj(change.value)
      if (value?.item !== 'comment' || value.verb !== 'add') continue
      const from = obj(value.from)
      const commentId = id(value.comment_id), postId = id(value.post_id), commentText = text(value.message)
      const parent = id(value.parent_id)
      if (!commentId || !postId || !commentText.trim() || (parent && parent !== postId) || id(from?.id) === PAGE) continue
      if (!comments.has(commentId)) comments.set(commentId, {
        platform: 'facebook', project_id: PROJECT, comment_id: commentId, post_id: postId,
        commenter_name: text(from?.name), comment_text: commentText, reply_status: 'manual_review',
      })
    }
  }
  if (!comments.size) return reply(200, 'ok')

  const db = createAdminClient()
  const check = await readActiveBinding(PROJECT, 'facebook', db)
  if (!check.ok) return reply(503, 'binding_unavailable')
  const binding = check.binding
  if (!binding || binding.blockedAt || binding.projectId !== PROJECT ||
      binding.platform !== 'facebook' || binding.externalAccountId !== PAGE) return reply(200, 'ok')
  const now = new Date().toISOString()
  const { error } = await db.from('comment_replies').upsert(
    Array.from(comments.values(), item => ({ ...item, received_at: now })),
    { onConflict: 'comment_id', ignoreDuplicates: true },
  )
  return error ? reply(503, 'queue_unavailable') : reply(200, 'ok')
}
