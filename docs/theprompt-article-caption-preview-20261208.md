# The Prompt – article-caption preview

This local candidate is a pure, read-only module. It cannot change a queue, credentials, a scheduler, a video, a public profile or a website. No publisher imports the module yet.

A caller must restrict website_content to the same project and news item and supply publication proof written by the public-site verification path. The preview checks the publication receipt against that proof and refuses cross-project, cross-story, future, ambiguous and non-article matches. Facebook can use the direct link. For Instagram or YouTube Shorts, the caller must independently verify a reachable profile route for that exact article before including a profile CTA. The current click-through on the homepage can move out of Top stories naturally, and does not become a permanent deep link.

Next integration boundary: the existing scheduled and manual Meta routes currently share an Instagram caption, so they need to pass distinct Facebook/Instagram outputs. YouTube prepares its text in its existing upload route. Keep the original editorial source and all publish authority/approval checks. Do not mark a private media file ready or add it to any public queue.

Run the pure tests with Node 22.18+:
`node --disable-warning=ExperimentalWarning --test apps/web/lib/media/article-caption-preview.test.mjs`
