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

function eligibleArticleRows(script: ArticleScriptIdentity, rows: readonly ArticleCaptionRow[], timestamp: number) {
  return rows.filter(row => {
    const released = Date.parse(row.published_at ?? '')
    return row.project_id === script.project_id &&
      row.news_item_id === script.news_item_id &&
      row.destination_key === 'the-prompt' &&
      row.status === 'published' &&
      Number.isFinite(released) && released <= timestamp
  })
}

export function previewCompanionCaptions(
  script: ArticleScriptIdentity,
  rows: readonly ArticleCaptionRow[],
  now: Date,
  profiles: ProfileRouteEvidence = {},
): CompanionCaptionPreview {
  if (!script.news_item_id) return { ok: false, reason: 'no_news_id', articleUrl: null }
  const timestamp = now.getTime()
  const matching = eligibleArticleRows(script, rows, timestamp)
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

export type ArticleCaptionAdditions = { facebook: string | null; instagram: string | null; youtube_shorts: string | null }

function verifiedProfileRoutes(
  row: ArticleCaptionRow,
  now: Date,
  expectedAccounts: { instagram?: string; youtube_shorts?: string },
): ProfileRouteEvidence {
  const routes = record(record(record(row.meta).companion_video).profile_routes)
  const result: ProfileRouteEvidence = {}
  for (const channel of ['instagram', 'youtube_shorts'] as const) {
    const route = record(routes[channel])
    const check = typeof route.checked_at === 'string' ? Date.parse(route.checked_at) : NaN
    const age = now.getTime() - check
    // A homepage route is contextual. Do not promise the article is visible
    // from a profile when that path has not recently been checked.
    if (
      route.reachable === true && typeof route.article_url === 'string' &&
      expectedAccounts[channel] && route.external_account_id === expectedAccounts[channel] &&
      Number.isFinite(age) && age >= 0 && age <= 24 * 60 * 60 * 1000
    ) result[channel] = { reachable: true, articleUrl: route.article_url }
  }
  return result
}

export async function resolvePublishingArticleAdditions(
  script: ArticleScriptIdentity,
  options: {
    enabled: boolean
    now: Date
    readArticles: (scope: ArticleScriptIdentity) => Promise<readonly ArticleCaptionRow[]>
    verifyPublicArticle?: (row: ArticleCaptionRow) => Promise<boolean>
    readProfileAccounts: (projectId: string) => Promise<{ instagram?: string; youtube_shorts?: string }>
  },
): Promise<ArticleCaptionAdditions> {
  const empty = { facebook: null, instagram: null, youtube_shorts: null }
  if (!options.enabled || !script.news_item_id) return empty
  try {
    let rows = await options.readArticles(script)
    let preview = previewCompanionCaptions(script, rows, options.now)
    // Only the single exact published match can trigger a read of the
    // public article. No proof is written to the database here.
    if (!preview.ok && preview.reason === 'article_address_unverified' && options.verifyPublicArticle) {
      const row = eligibleArticleRows(script, rows, options.now.getTime())[0]!
      const canonical = canonicalArticleUrl(row.destination_url, row.slug ?? '')
      if (!canonical || !await options.verifyPublicArticle(row)) return empty
      const old = record(record(row.meta).companion_video)
      rows = [{
        ...row,
        meta: {
          ...record(row.meta),
          companion_video: {
            ...(old.news_item_id === script.news_item_id ? old : {}),
            news_item_id: script.news_item_id,
            article_link_status: 'verified_public_article',
            verified_public_url: canonical,
            article_url_verified_at: options.now.toISOString(),
          },
        },
      }]
      preview = previewCompanionCaptions(script, rows, options.now)
    }
    if (!preview.ok) return empty
    const row = rows.find(candidate => candidate.id === preview.articleId)
    if (!row || !record(record(row.meta).companion_video).profile_routes) return preview.captions
    let accounts: { instagram?: string; youtube_shorts?: string }
    try {
      accounts = await options.readProfileAccounts(script.project_id)
    } catch {
      return preview.captions
    }
    const withProfiles = previewCompanionCaptions(script, rows, options.now, verifiedProfileRoutes(row, options.now, accounts))
    return withProfiles.ok ? withProfiles.captions : preview.captions
  } catch {
    // Article lookup is optional enrichment, never the source of authorization
    // or a reason to interrupt an otherwise eligible original caption.
    return empty
  }
}

export function appendPublishingArticleCaption(base: string, addition: string | null, maxUtf8Bytes = 2_200): string {
  if (!addition || base.includes(addition)) return base
  // Do not add a second direct article link when an editor already supplied it.
  const link = addition.match(/https:\/\/\S+$/)?.[0]
  if (link && base.includes(link)) return base
  const proposed = base ? base + '\n\n' + addition : addition
  return new TextEncoder().encode(proposed).byteLength <= maxUtf8Bytes ? proposed : base
}

const MAX_ARTICLE_MARKUP_BYTES = 192 * 1024
const LINK_PREVIEW_AGENT = 'OmniraArticleVerification/1.0 (Slackbot-compatible link preview)'

/** Verify the public link-preview HTML, not a 200 response for the router shell. */
export function matchesPublicArticleMarkup(html: string, row: ArticleCaptionRow): boolean {
  const expected = canonicalArticleUrl(row.destination_url, row.slug ?? '')
  if (!expected || !row.title || !row.published_at) return false
  const head = html.match(/<head(?:\s[^>]*)?>([\s\S]*?)<\/head>/i)?.[1]
  const article = html.match(/<article(?:\s[^>]*)?>([\s\S]*?)<\/article>/i)?.[1]
  if (!head || !article) return false
  const hasText = [...article.matchAll(/<p(?:\s[^>]*)?>([\s\S]*?)<\/p>/gi)]
    .some(([, paragraph]) => paragraph!.replace(/<[^>]*>|&nbsp;|&#160;|&#x0*a0;/gi, '').trim().length > 0)
  if (!hasText) return false
  const canonical = head.match(/<link\s+rel="canonical"\s+href="([^"]+)"\s*\/?>/i)?.[1]
  if (canonicalArticleUrl(canonical, row.slug ?? '') !== expected) return false
  const blocks = [...head.matchAll(/<script\s+type="application\/ld\+json"\s*>([\s\S]*?)<\/script>/gi)]
  if (blocks.length !== 1) return false
  try {
    const ld = record(JSON.parse(blocks[0]![1]!))
    return ld['@type'] === 'NewsArticle' &&
      canonicalArticleUrl(ld.mainEntityOfPage, row.slug ?? '') === expected &&
      typeof ld.headline === 'string' && ld.headline.normalize('NFC') === row.title.normalize('NFC') &&
      typeof ld.datePublished === 'string' && Date.parse(ld.datePublished) === Date.parse(row.published_at)
  } catch {
    return false
  }
}

/** Fixed public domain, no credentials, no redirects and no database writes. */
export async function verifyPublicArticleForCaption(row: ArticleCaptionRow, read: typeof fetch = fetch): Promise<boolean> {
  const url = canonicalArticleUrl(row.destination_url, row.slug ?? '')
  if (!url || row.destination_key !== 'the-prompt' || row.status !== 'published' || !row.title || !row.published_at) return false
  try {
    const res = await read(url, {
      method: 'GET',
      redirect: 'error',
      credentials: 'omit',
      cache: 'no-store',
      signal: AbortSignal.timeout(1_800),
      headers: { accept: 'text/html', 'user-agent': LINK_PREVIEW_AGENT },
    })
    if (!res.ok || res.redirected || (res.url && res.url !== url) ||
        !res.headers.get('content-type')?.toLowerCase().startsWith('text/html') ||
        Number(res.headers.get('content-length') ?? '0') > MAX_ARTICLE_MARKUP_BYTES || !res.body) return false
    const reader = res.body.getReader()
    const decoder = new TextDecoder()
    let bytes = 0
    let html = ''
    try {
      while (true) {
        const { value, done } = await reader.read()
        if (done) break
        bytes += value.byteLength
        if (bytes > MAX_ARTICLE_MARKUP_BYTES) {
          void reader.cancel().catch(() => undefined)
          return false
        }
        html += decoder.decode(value, { stream: true })
      }
      return matchesPublicArticleMarkup(html + decoder.decode(), row)
    } finally {
      reader.releaseLock()
    }
  } catch {
    return false
  }
}
