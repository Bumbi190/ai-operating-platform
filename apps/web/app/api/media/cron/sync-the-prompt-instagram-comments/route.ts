import { requireCronAuth } from '@/lib/api-auth'
import { isManualInstagramProject, THE_PROMPT_COMMENT_PROJECT as PROJECT, THE_PROMPT_INSTAGRAM_ACCOUNT as ACCOUNT } from '@/lib/media/manual-instagram-comments'
import { readActiveBinding } from '@/lib/media/social-bindings'
import { createAdminClient } from '@/lib/supabase/admin'
import type { Database } from '@/lib/supabase/types'

export const dynamic = 'force-dynamic'
export const maxDuration = 30

const PROFILE = 'theprompt.news'
const MEDIA_WINDOW = 100
const COMMENTS_PER_PAGE = 50
const MAX_COMMENT_PAGES = 3
const GRAPH = 'https://graph.facebook.com/v27.0/'
const payload = (value: unknown) =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null
const providerId = (value: unknown): value is string => typeof value === 'string' && /^[0-9]{1,32}$/.test(value)
const cursor = (value: unknown): value is string => typeof value === 'string' && /^[a-zA-Z0-9_=-]{1,500}$/.test(value)
const reply = (code: number, status: string, counts?: { found: number; imported: number; capped: boolean }) =>
  Response.json({ status, ...counts }, { status: code, headers: { 'Cache-Control': 'private, no-store' } })
type PendingReview = Database['public']['Tables']['comment_replies']['Insert']

async function graph(path: string, params: Record<string, string>, credential: string, signal: AbortSignal) {
  const url = new URL(GRAPH + path)
  url.search = new URLSearchParams(params).toString()
  const response = await fetch(url, {
    method: 'GET', headers: { authorization: 'Bearer ' + credential },
    cache: 'no-store', redirect: 'error', signal,
  })
  if (!response.ok) throw new Error('Instagram read unavailable')
  const result = payload(await response.json())
  if (!result || !Array.isArray(result.data)) throw new Error('Invalid Instagram data')
  const paging = payload(result.paging)
  const after = payload(paging?.cursors)?.after
  // Never send a credential with a URL from Meta's response.
  return { rows: result.data.map(payload), more: Boolean(paging?.next), after: cursor(after) ? after : null }
}

export async function GET(request: Request) {
  const auth = requireCronAuth(request)
  if (!auth.ok) return auth.response
  const credential = process.env.META_THE_PROMPT_IG_COMMENT_READ_TOKEN?.trim()
  if (!credential || !isManualInstagramProject(PROJECT)) return reply(503, 'intake_disabled')

  try {
    const db = createAdminClient()
    const check = await readActiveBinding(PROJECT, 'instagram', db)
    if (!check.ok || !check.binding || check.binding.blockedAt || check.binding.projectId !== PROJECT ||
        check.binding.platform !== 'instagram' || check.binding.externalAccountId !== ACCOUNT) {
      return reply(503, 'binding_unavailable')
    }

    const signal = AbortSignal.timeout(20_000)
    const read = (path: string, params: Record<string, string>) => graph(path, params, credential, signal)
    const assignment = await read('me/assigned_instagram_accounts', { fields: 'id,username' })
    if (assignment.rows.length !== 1 || assignment.rows[0]?.id !== ACCOUNT ||
        assignment.rows[0]?.username !== PROFILE || assignment.more) return reply(503, 'account_not_scoped')

    const media = await read(ACCOUNT + '/media', { fields: 'id,comments_count', limit: String(MEDIA_WINDOW) })
    const posts = [...new Set(media.rows.slice(0, MEDIA_WINDOW)
      .filter(row => typeof row?.comments_count === 'number' && row.comments_count > 0)
      .map(row => row?.id).filter(providerId))]
    const review = new Map<string, PendingReview>()
    let capped = false
    for (let start = 0; start < posts.length; start += 4) {
      await Promise.all(posts.slice(start, start + 4).map(async post => {
        let after: string | null = null
        const seen = new Set<string>()
        for (let page = 0; page < MAX_COMMENT_PAGES; page++) {
          const batch = await read(post + '/comments', {
            fields: 'id,text,username,timestamp', limit: String(COMMENTS_PER_PAGE), ...(after ? { after } : {}),
          })
          for (const comment of batch.rows.slice(0, COMMENTS_PER_PAGE)) {
            const id = comment?.id
            const text = typeof comment?.text === 'string' ? comment.text.trim() : ''
            const username = typeof comment?.username === 'string' ? comment.username.trim() : ''
            if (!providerId(id) || !text || !username || username.toLowerCase() === PROFILE || review.has(id)) continue
            review.set(id, {
              comment_id: id, post_id: post, commenter_name: username, comment_text: text,
              project_id: PROJECT, platform: 'instagram', reply_status: 'manual_review',
            })
          }
          if (!batch.more) return
          if (!batch.after || seen.has(batch.after)) { capped = true; return }
          after = batch.after
          seen.add(after)
        }
        capped = true
      }))
    }
    const items = [...review.values()]
    let imported = 0
    for (let start = 0; start < items.length; start += 100) {
      const { error, count } = await db.from('comment_replies').upsert(items.slice(start, start + 100), {
        onConflict: 'comment_id', ignoreDuplicates: true, count: 'exact',
      })
      if (error || count === null) return reply(503, 'queue_unavailable')
      imported += count
    }
    return reply(200, 'ok', { found: items.length, imported, capped })
  } catch {
    // Transport errors can contain URLs or upstream data. Never forward them.
    return reply(503, 'intake_unavailable')
  }
}
