/**
 * Read-only caption preview. This module has no database, upload, or publish
 * capability. A future caller must obtain article and profile evidence server-side.
 */
type RecordValue = Record<string, unknown>
export type ArticleScriptIdentity = {
  project_id: string
  news_item_id: string | null
}

export type ArticleCaptionRow = {
  id: string
  project_id: string
  news_item_id: string | null
  destination_key: string | null
  title: string | null
  slug: string | null
  status: string | null
  published_at: string | null
  destination_url: string | null
  meta: unknown
}

export type ProfileRouteEvidence = {
  instagram?: { articleUrl: string; reachable: boolean }
  youtube_shorts?: { articleUrl: string; reachable: boolean }
}

export type CompanionCaptionPreview =
  | { ok: false; reason: 'no_news_id' | 'no_published_match' | 'multiple_published_matches' | 'article_address_unverified'; articleUrl: null }
  | {
    ok: true
    articleId: string
    articleUrl: string
    captions: { facebook: string; instagram: string | null; youtube_shorts: string | null }
  }

function record(value: unknown): RecordValue {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as RecordValue : {}
}

function canonicalArticleUrl(raw: unknown, slug: string): string | null {
  if (
    typeof raw !== 'string' ||
    !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) ||
    !/^https:\/\/(?:www\.)?theprompt\.nu\/articles\/[a-z0-9-]+\/?$/.test(raw)
  ) return null
  const url = new URL(raw)
  if (url.pathname !== '/articles/' + slug && url.pathname !== '/articles/' + slug + '/') return null
  return 'https://www.theprompt.nu/articles/' + slug
}

export function previewCompanionCaptions(
  script: ArticleScriptIdentity,
  rows: readonly ArticleCaptionRow[],
  now: Date,
  profiles: ProfileRouteEvidence = {},
): CompanionCaptionPreview {
  if (!script.news_item_id) return { ok: false, reason: 'no_news_id', articleUrl: null }
  const timestamp = now.getTime()
  const matching = rows.filter(row => {
    const released = Date.parse(row.published_at ?? '')
    return row.project_id === script.project_id &&
      row.news_item_id === script.news_item_id &&
      row.destination_key === 'the-prompt' &&
      row.status === 'published' &&
      Number.isFinite(released) && released <= timestamp
  })
  if (!matching.length) return { ok: false, reason: 'no_published_match', articleUrl: null }
  if (matching.length !== 1) return { ok: false, reason: 'multiple_published_matches', articleUrl: null }
  const article = matching[0]!
  const proof = record(record(article.meta).companion_video)
  const receipt = canonicalArticleUrl(article.destination_url, article.slug ?? '')
  const verified = canonicalArticleUrl(proof.verified_public_url, article.slug ?? '')
  const verifiedAt = typeof proof.article_url_verified_at === 'string' ? Date.parse(proof.article_url_verified_at) : NaN
  if (
    !receipt || !verified || receipt !== verified ||
    proof.article_link_status !== 'verified_public_article' ||
    proof.news_item_id !== script.news_item_id ||
    !Number.isFinite(verifiedAt) || verifiedAt < Date.parse(article.published_at ?? '') || verifiedAt > timestamp
  ) return { ok: false, reason: 'article_address_unverified', articleUrl: null }

  const title = (article.title ?? '').replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ')
    .replace(/\s+/g, ' ').trim().slice(0, 130)
  const hint = title ? ' Look for “' + title + '”.' : ''
  function routeVerified(route: { articleUrl: string; reachable: boolean } | undefined): boolean {
    return route?.reachable === true && canonicalArticleUrl(route.articleUrl, article.slug ?? '') === verified
  }
  return {
    ok: true,
    articleId: article.id,
    articleUrl: verified,
    captions: {
      facebook: 'Read the full article: ' + verified,
      instagram: routeVerified(profiles.instagram) ? 'Read the full article via ThePrompt.nu in our bio.' + hint : null,
      youtube_shorts: routeVerified(profiles.youtube_shorts) ? 'Read the full article via ThePrompt.nu on our channel profile.' + hint : null,
    },
  }
}
