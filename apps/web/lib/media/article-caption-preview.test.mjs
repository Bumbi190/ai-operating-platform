import assert from 'node:assert/strict'
import { test } from 'node:test'
import { matchesPublicArticleMarkup, previewCompanionCaptions, verifyPublicArticleForCaption } from './article-caption-preview.ts'

const articleUrl = 'https://www.theprompt.nu/articles/example-story'
const now = new Date('2026-12-08T14:00:00Z')
const script = { project_id: 'p1', news_item_id: 'n1' }
const proof = { article_link_status: 'verified_public_article', verified_public_url: articleUrl, article_url_verified_at: '2026-12-08T12:00:00Z', news_item_id: 'n1' }
const article = {
  ...script, id: 'a1', destination_key: 'the-prompt', slug: 'example-story', title: 'The exact story',
  status: 'published', published_at: '2026-12-08T11:00:00Z',
  destination_url: 'https://theprompt.nu/articles/example-story',
  meta: { companion_video: proof },
}
const no = (row, reason) => assert.deepEqual(previewCompanionCaptions(script, [row], now), { ok: false, reason, articleUrl: null })
test('a verified article uses the direct Facebook link, not the site home', () => {
  const x = previewCompanionCaptions(script, [article], now)
  assert.equal(x.articleUrl, articleUrl)
  assert.equal(x.captions.facebook, 'Read the full article: ' + articleUrl)
})
test('unverified profile destinations are not advertised', () => {
  const x = previewCompanionCaptions(script, [article], now)
  assert.equal(x.captions.instagram, null)
  assert.equal(x.captions.youtube_shorts, null)
})
test('verified profile routes get separate instructions for Instagram and Shorts', () => {
  const route = { reachable: true, articleUrl }
  const x = previewCompanionCaptions(script, [article], now, { instagram: route, youtube_shorts: route })
  assert.match(x.captions.instagram, /in our bio/)
  assert.match(x.captions.youtube_shorts, /channel profile/)
  assert.doesNotMatch(x.captions.youtube_shorts, /https?:\/\//)
})
test('cannot reuse another story’s verified profile route', () => {
  const x = previewCompanionCaptions(script, [article], now, {
    instagram: { reachable: true, articleUrl: 'https://www.theprompt.nu/articles/other-story' },
    youtube_shorts: { reachable: false, articleUrl },
  })
  assert.equal(x.captions.instagram, null)
  assert.equal(x.captions.youtube_shorts, null)
})
test('a missing script news ID produces no link', () => {
  assert.equal(previewCompanionCaptions({ ...script, news_item_id: null }, [article], now).reason, 'no_news_id')
})
test('a different news item or project cannot match', () => {
  no({ ...article, news_item_id: 'n2' }, 'no_published_match')
  no({ ...article, project_id: 'p2' }, 'no_published_match')
})
test('draft, future and non-website rows cannot match', () => {
  no({ ...article, status: 'pending_review' }, 'no_published_match')
  no({ ...article, published_at: '2026-12-09T12:00:00Z' }, 'no_published_match')
  no({ ...article, destination_key: 'another-site' }, 'no_published_match')
})
test('ambiguous matches do not pick one at random', () => {
  assert.equal(previewCompanionCaptions(script, [article, { ...article, id: 'a2' }], now).reason, 'multiple_published_matches')
})
test('the homepage, external origins and malformed variants cannot replace an article', () => {
  for (const destination_url of [
    'https://theprompt.nu/', 'https://theprompt.nu.invalid/articles/example-story',
    'https://theprompt.nu@invalid.test/articles/example-story',
    'https://theprompt.nu/articles/example-story?redirect=https://invalid.test',
    'https://theprompt.nu/articles/another-story',
  ]) no({ ...article, destination_url }, 'article_address_unverified')
})
test('must have matching public verification for this release', () => {
  for (const partial of [
    { news_item_id: 'n2' }, { verified_public_url: 'https://theprompt.nu/articles/another-story' },
    { article_link_status: 'pending' }, { article_url_verified_at: '2026-12-08T10:00:00Z' },
  ]) no({ ...article, meta: { companion_video: { ...proof, ...partial } } }, 'article_address_unverified')
})
test('unverified fresh articles stay ordinary posts without an article CTA', () => {
  no({ ...article, meta: null }, 'article_address_unverified')
})

import { resolvePublishingArticleAdditions, appendPublishingArticleCaption } from './article-caption-preview.ts'
import { readFile } from 'node:fs/promises'

const empty = { facebook: null, instagram: null, youtube_shorts: null }
const opts = (overrides = {}) => ({
  enabled: true, now,
  readArticles: async () => [article],
  readProfileAccounts: async () => ({ instagram: 'ig-1', youtube_shorts: 'yt-1' }),
  ...overrides,
})
const route = (account, overrides = {}) => ({
  external_account_id: account, article_url: articleUrl, reachable: true,
  checked_at: '2026-12-08T13:00:00Z', ...overrides,
})
const withProfiles = (instagram, youtube) => ({
  ...article, meta: { companion_video: { ...proof, profile_routes: { instagram, youtube_shorts: youtube } } },
})
test('feature off or missing news ID makes no reads', async () => {
  const forbidRead = () => { throw new Error('must never read') }
  let reads = 0
  const readArticles = () => { reads++; return forbidRead() }
  const readProfileAccounts = () => { reads++; return forbidRead() }
  assert.deepEqual(await resolvePublishingArticleAdditions(script, opts({ enabled: false, readArticles, readProfileAccounts })), empty)
  assert.deepEqual(await resolvePublishingArticleAdditions({ ...script, news_item_id: null }, opts({ readArticles, readProfileAccounts })), empty)
  assert.equal(reads, 0)
})
test('uses the exact script scope and authoritative profile account IDs', async () => {
  const x = await resolvePublishingArticleAdditions(script, opts({
    readArticles: async scope => {
      assert.deepEqual(scope, script)
      return [withProfiles(route('ig-1'), route('yt-1'))]
    },
    readProfileAccounts: async projectId => {
      assert.equal(projectId, script.project_id)
      return { instagram: 'ig-1', youtube_shorts: 'yt-1' }
    },
  }))
  assert.equal(x.facebook, 'Read the full article: ' + articleUrl)
  assert.match(x.instagram, /in our bio/)
  assert.match(x.youtube_shorts, /channel profile/)
})
test('wrong channel, stale or wrong article proof does not make a profile promise', async () => {
  const x = await resolvePublishingArticleAdditions(script, opts({
    readArticles: async () => [withProfiles(route('ig-other'), route('yt-1', { checked_at: '2026-12-07T12:00:00Z' }))],
  }))
  assert.equal(x.instagram, null)
  assert.equal(x.youtube_shorts, null)
  assert.ok(x.facebook)
  const y = await resolvePublishingArticleAdditions(script, opts({
    readArticles: async () => [withProfiles(route('ig-1', { article_url: 'https://theprompt.nu/articles/other' }), route('yt-1', { checked_at: '2026-12-09T12:00:00Z' }))],
  }))
  assert.equal(y.instagram, null)
  assert.equal(y.youtube_shorts, null)
})
test('read errors leave original text usable, with no promise of a profile route', async () => {
  const fail = async () => { throw new Error('timeout') }
  assert.deepEqual(await resolvePublishingArticleAdditions(script, opts({ readArticles: fail })), empty)
  const x = await resolvePublishingArticleAdditions(script, opts({
    readArticles: async () => [withProfiles(route('ig-1'), route('yt-1'))], readProfileAccounts: fail,
  }))
  assert.ok(x.facebook)
  assert.equal(x.instagram, null)
  assert.equal(x.youtube_shorts, null)
})
test('caption adding preserves the source text and does not exceed the outbound limit or duplicate a link', () => {
  const source = 'Hook\n\nKälla: example.com'
  const addition = 'Read the full article: ' + articleUrl
  assert.equal(appendPublishingArticleCaption(source, null), source)
  assert.equal(appendPublishingArticleCaption(source, addition), source + '\n\n' + addition)
  assert.equal(appendPublishingArticleCaption(source + '\n' + articleUrl, addition), source + '\n' + articleUrl)
  assert.equal(appendPublishingArticleCaption(source, addition, 50), source)
  assert.equal(appendPublishingArticleCaption('ááá', 'abc', 10), 'ááá')
})
test('every configured route has its own caption before the existing dispatch boundary', async () => {
  const prefix = '../../app/api/media/'
  const paths = ['cron/publish', 'publish/instagram', 'cron/step4', 'cron/youtube', 'cron/autonomous']
  const all = await Promise.all(paths.map(p => readFile(new URL(prefix + p + '/route.ts', import.meta.url), 'utf8')))
  for (const [i, text] of all.entries()) {
    assert.match(text, /readPublishingArticleAdditions\(db, /, paths[i])
    assert.match(text, /news_item_id/, paths[i])
    assert.match(text, /appendPublishingArticleCaption\([^;\n]+articleAdditions\./, paths[i])
    assert.match(text, /assertExecutionDispatchAllowed\(/, paths[i])
  }
  assert.match(all[0], /postReelToFacebook\(fb, script.video_url!, facebookCaption\)/)
  assert.match(all[1], /facebook\.credential,\s*videoUrl,\s*facebookCaption,/)
  assert.match(all[2], /createReelContainer\(\s*instagram\.credential, videoUrl, appendPublishingArticleCaption\(caption, articleAdditions.instagram\)/)
  assert.match(all[3], /description: appendPublishingArticleCaption\(description, articleAdditions.youtube_shorts,/)
})


const articleMarkup = (overrides = {}) => {
  const shape = {
    '@type': 'NewsArticle', mainEntityOfPage: articleUrl, headline: article.title,
    datePublished: article.published_at, ...overrides,
  }
  return '<html><head><link rel="canonical" href="' + articleUrl + '"/><script type="application/ld+json">' +
    JSON.stringify(shape) + '</script></head><body><article><p>Full story.</p></article></body></html>'
}
test('checks visible public article and authoritative JSON-LD, not a 200 application shell', () => {
  assert.equal(matchesPublicArticleMarkup(articleMarkup(), article), true)
  assert.equal(matchesPublicArticleMarkup('<html><head></head><body><div id="root"></div></body></html>', article), false)
  assert.equal(matchesPublicArticleMarkup(articleMarkup().replace('<p>Full story.</p>', ''), article), false)
  assert.equal(matchesPublicArticleMarkup(articleMarkup().replace('Full story.', '<em>&nbsp;</em>'), article), false)
  assert.equal(matchesPublicArticleMarkup(articleMarkup().replace('rel="canonical"', 'rel="other"'), article), false)
})
test('rejects a different headline, canonical path, publication or markup type', () => {
  for (const change of [
    { headline: 'Another story' }, { mainEntityOfPage: 'https://theprompt.nu/articles/different' },
    { datePublished: '2026-12-07T11:00:00Z' }, { '@type': 'WebSite' },
  ]) assert.equal(matchesPublicArticleMarkup(articleMarkup(change), article), false)
})
test('requests only the pinned public article with no credentials or redirects', async () => {
  const outside = { ...article, destination_url: 'https://unrelated.test/articles/example-story' }
  let reads = 0
  const get = async (url, opts) => {
    reads++
    assert.equal(url, articleUrl)
    assert.equal(opts.redirect, 'error')
    assert.equal(opts.credentials, 'omit')
    assert.equal(opts.cache, 'no-store')
    assert.equal(opts.headers.authorization, undefined)
    return new Response(articleMarkup(), { headers: { 'content-type': 'text/html; charset=utf-8' } })
  }
  assert.equal(await verifyPublicArticleForCaption(outside, get), false)
  assert.equal(reads, 0)
  assert.equal(await verifyPublicArticleForCaption(article, get), true)
  assert.equal(reads, 1)
})
test('a failed, wrong-type or oversized public response never produces evidence', async () => {
  const respond = (body, options) => async () => new Response(body, options)
  assert.equal(await verifyPublicArticleForCaption(article, respond('No', { status: 404 })), false)
  assert.equal(await verifyPublicArticleForCaption(article, respond(articleMarkup(), { headers: { 'content-type': 'text/plain' } })), false)
  assert.equal(await verifyPublicArticleForCaption(article, respond(articleMarkup() + 'X'.repeat(200_000), { headers: { 'content-type': 'text/html' } })), false)
  assert.equal(await verifyPublicArticleForCaption(article, async () => { throw new Error('timeout') }), false)
})
test('a new published article can use transient public proof without modifying its metadata', async () => {
  const fresh = { ...article, meta: {} }
  let checks = 0
  const result = await resolvePublishingArticleAdditions(script, opts({
    readArticles: async () => [fresh],
    verifyPublicArticle: async row => { checks++; assert.equal(row, fresh); return true },
  }))
  assert.equal(checks, 1)
  assert.equal(result.facebook, 'Read the full article: ' + articleUrl)
  assert.equal(result.instagram, null)
  assert.equal(result.youtube_shorts, null)
  assert.deepEqual(fresh.meta, {})
})
test('the fallback never checks drafts, wrong stories, ambiguous rows or the disabled feature', async () => {
  const fresh = { ...article, meta: {} }
  for (const [rows, enabled] of [
    [[{ ...fresh, status: 'pending_review' }], true],
    [[{ ...fresh, news_item_id: 'wrong-news' }], true],
    [[fresh, { ...fresh, id: 'a2' }], true],
    [[fresh], false],
  ]) {
    let checked = false
    const result = await resolvePublishingArticleAdditions(script, opts({
      enabled, readArticles: async () => rows, verifyPublicArticle: async () => { checked = true; return true },
    }))
    assert.equal(checked, false)
    assert.deepEqual(result, empty)
  }
})
test('a public read error preserves original behavior and existing verified proof needs no read', async () => {
  const fresh = { ...article, meta: {} }
  assert.deepEqual(await resolvePublishingArticleAdditions(script, opts({
    readArticles: async () => [fresh], verifyPublicArticle: async () => false,
  })), empty)
  assert.deepEqual(await resolvePublishingArticleAdditions(script, opts({
    readArticles: async () => [fresh], verifyPublicArticle: async () => { throw new Error('unreachable') },
  })), empty)
  let checks = 0
  const x = await resolvePublishingArticleAdditions(script, opts({ verifyPublicArticle: async () => { checks++; return false } }))
  assert.ok(x.facebook)
  assert.equal(checks, 0)
})
