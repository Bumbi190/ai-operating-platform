import 'server-only'
import { createHash } from 'node:crypto'
import { MAX_SUPPORT_TEXT } from '@/lib/atlas/support-draft'
import { THE_PROMPT_COMMENT_PROJECT } from '@/lib/media/manual-instagram-comments'

const PREFIX = 'manual_instagram_'
const ROUTE = /^\/(p|reel|tv)\/([A-Za-z0-9_-]{1,32})\/?$/
const POST_REFERENCE = /^manual_instagram_(p|reel|tv)_([A-Za-z0-9_-]{1,32})$/
const COMMENT_REFERENCE = /^manual_instagram_[0-9a-f]{64}$/
const INPUT_FIELDS = new Set(['postUrl', 'commentText', 'commenter'])

/** Create only synthetic references. An operator-provided URL is not proof of
 * ownership or a provider dispatch ID, and is never fetched by this feature. */
export function manualInstagramReviewRow(input: unknown) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null
  const body = input as Record<string, unknown>
  if (Object.keys(body).some(key => !INPUT_FIELDS.has(key)) ||
      typeof body.postUrl !== 'string' || body.postUrl.length > 1024 ||
      typeof body.commentText !== 'string' || body.commentText.length > MAX_SUPPORT_TEXT ||
      (body.commenter !== undefined && typeof body.commenter !== 'string')) return null

  const commentText = body.commentText.trim().normalize('NFC')
  const commenter = (typeof body.commenter === 'string' ? body.commenter : '')
    .trim().replace(/^@/, '').toLowerCase()
  if (!commentText || commentText.length > MAX_SUPPORT_TEXT || commentText.includes('\0') ||
      (commenter && !/^[a-z0-9._]{1,30}$/.test(commenter))) return null

  let url: URL
  try { url = new URL(body.postUrl.trim()) } catch { return null }
  if (url.protocol !== 'https:' || !['www.instagram.com', 'instagram.com'].includes(url.hostname) ||
      url.username || url.password || url.port) return null
  const match = ROUTE.exec(url.pathname)
  if (!match) return null
  const [, kind, shortcode] = match
  const suppliedId = url.searchParams.get('comment_id')
  const hasCommentId = suppliedId && /^[0-9]{1,32}$/.test(suppliedId)
  const identity = hasCommentId ? [shortcode, suppliedId] : [shortcode, commenter, commentText]
  const digest = createHash('sha256').update(JSON.stringify([THE_PROMPT_COMMENT_PROJECT, identity])).digest('hex')

  return {
    project_id: THE_PROMPT_COMMENT_PROJECT,
    platform: 'instagram',
    comment_id: PREFIX + digest,
    post_id: PREFIX + kind + '_' + shortcode,
    comment_text: commentText,
    commenter_name: commenter || null,
    reply_status: 'manual_review',
  } as const
}

export function manualInstagramPostLink(comment: { platform: string; comment_id: string; post_id: string }) {
  if (comment.platform !== 'instagram' || !COMMENT_REFERENCE.test(comment.comment_id)) return null
  const match = POST_REFERENCE.exec(comment.post_id)
  return match ? 'https://www.instagram.com/' + match[1] + '/' + match[2] + '/' : null
}
