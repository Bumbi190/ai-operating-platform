# The Prompt – article-caption preview

This local candidate is a pure, read-only module. It cannot change a queue, credentials, a scheduler, a video, a public profile or a website. No publisher imports the module yet.

A caller must restrict website_content to the same project and news item and supply publication proof written by the public-site verification path. The preview checks the publication receipt against that proof and refuses cross-project, cross-story, future, ambiguous and non-article matches. Facebook can use the direct link. For Instagram or YouTube Shorts, the caller must independently verify a reachable profile route for that exact article before including a profile CTA. The current click-through on the homepage can move out of Top stories naturally, and does not become a permanent deep link.

Next integration boundary: the existing scheduled and manual Meta routes currently share an Instagram caption, so they need to pass distinct Facebook/Instagram outputs. YouTube prepares its text in its existing upload route. Keep the original editorial source and all publish authority/approval checks. Do not mark a private media file ready or add it to any public queue.

Run the pure tests with Node 22.18+:
`node --disable-warning=ExperimentalWarning --test apps/web/lib/media/article-caption-preview.test.mjs`

## Publisher wiring (local candidate)

Set THE_PROMPT_COMPANION_CAPTIONS_ENABLED=true only in an explicitly approved release. With no flag the new helper does not read article or profile data, and outgoing captions are unchanged. The lookup is limited to the exact script project, news ID, published The Prompt destination and recorded public URL evidence. Error and timeout preserve the existing caption.

Scheduled Meta, manual Meta, Instagram container preparation, legacy autonomous creation, and YouTube now consume channel-specific additions; the existing checks for authority, stop, queue eligibility, credentials, and publication idempotency are unchanged. An older prepared container retains the caption it was created with. It is not replaced or republished to retrofit article text. Existing source attributions remain.

Facebook can append the verified deep link without a profile route. Instagram and YouTube require machine-readable companion_video.profile_routes entries for that exact article and the active channel account. Each entry holds external_account_id, article_url, reachable, and checked_at from a public click-through verification. Since a story on a homepage can move, profile checks are used for up to 24 hours; do not infer them from prose notes. Missing or older profile proof means no profile CTA, not a failed post. This candidate does not generate or update that evidence.

## On-demand public article proof (local follow-up)

When a new published article has an exact project/news match and a valid ThePrompt.nu publication receipt, but lacks saved verification, the caption reader can check the public article itself. It requests the website's public link-preview HTML, with a pinned host, no redirects or credentials, a time limit and a body cap. A generic HTTP 200 SPA shell is insufficient: canonical path, NewsArticle JSON-LD, headline, publication time and visible article text must match. If the check fails, the original caption stays unchanged.

This is transient read-only proof. It adds no stored metadata, schema change, schedule change or media provider call. Profile links remain independent: Facebook can use a verified new article; Instagram and YouTube will still omit profile CTAs until the exact profile-to-article route is verified.
