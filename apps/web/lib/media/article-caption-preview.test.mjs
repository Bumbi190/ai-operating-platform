import assert from 'node:assert/strict'
import { test } from 'node:test'
import { previewCompanionCaptions } from './article-caption-preview.ts'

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
