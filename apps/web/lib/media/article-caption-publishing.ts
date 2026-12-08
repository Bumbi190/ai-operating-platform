import type { createAdminClient } from '@/lib/supabase/admin'
import { PLATFORM_SOCIAL_PROJECT_SLUG } from './social-destination'
import { resolvePublishingArticleAdditions, verifyPublicArticleForCaption, type ArticleScriptIdentity } from './article-caption-preview'

/** Article captions are an optional, read-only addition to the existing publishers. */
export async function readPublishingArticleAdditions(
  db: ReturnType<typeof createAdminClient>,
  script: ArticleScriptIdentity,
  now = new Date(),
) {
  return resolvePublishingArticleAdditions(script, {
    enabled: process.env.THE_PROMPT_COMPANION_CAPTIONS_ENABLED === 'true',
    now,
    verifyPublicArticle: verifyPublicArticleForCaption,
    readArticles: async scope => {
      if (!scope.news_item_id) return []
      const { data, error } = await db.from('website_content')
        .select('id,project_id,news_item_id,destination_key,title,slug,status,published_at,destination_url,meta,projects!inner(slug)')
        .eq('project_id', scope.project_id)
        .eq('news_item_id', scope.news_item_id)
        .eq('projects.slug', PLATFORM_SOCIAL_PROJECT_SLUG)
        .eq('destination_key', 'the-prompt')
        .eq('status', 'published')
        .lte('published_at', now.toISOString())
        // Two is enough to detect and reject an ambiguous pair.
        .limit(2)
        .abortSignal(AbortSignal.timeout(1_500))
      return error ? [] : data ?? []
    },
    readProfileAccounts: async projectId => {
      const { data, error } = await db.from('social_account_bindings')
        .select('platform,external_account_id')
        .eq('project_id', projectId)
        .in('platform', ['instagram', 'youtube'])
        .is('superseded_at', null)
        .is('blocked_at', null)
        .abortSignal(AbortSignal.timeout(1_500))
      if (error || !data) return {}
      const ig = data.filter(x => x.platform === 'instagram')
      const yt = data.filter(x => x.platform === 'youtube')
      return {
        instagram: ig.length === 1 ? ig[0]?.external_account_id : undefined,
        youtube_shorts: yt.length === 1 ? yt[0]?.external_account_id : undefined,
      }
    },
  })
}
