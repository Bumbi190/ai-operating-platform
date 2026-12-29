# Pixel Alibi: read-only analytics
- Dedicated operator-only page for the verified channel UCMwQt5LpVye6qIVo5uS-z_w; no connection record shared with publishing.
- Use only youtube.readonly and yt-analytics.readonly; use dedicated OAuth configuration, with no inherited grants. Reuse Omnira's OAuth state/PKCE primitives. Refuse missing or additional scopes and refuse mismatched channel before storage or any analytics read.
- Read channel metrics from YouTube Analytics API: views, estimatedMinutesWatched, subscribersGained, subscribersLost; use a clear 28-day range with data-through date. Missing reports are not zero.
- Server-only decryption of a browser-bound credential, protected start/finish/display, a no-credential UI state, and mock coverage for scope, channel, no-data and authorization. Existing publishing remains unchanged.
- Production gates: confirm OAuth client settings, secrets, redirect URL and operator consent, then compare live metrics with Studio before declaring ready.


## Operator setup and release gates
1. Use a distinct Google OAuth web client for Pixel Alibi Analytics, separate from publishing. Enable the YouTube Data and Analytics APIs and register exactly https://app.omniraos.se/api/media/pixel-alibi-analytics as callback. Set the two allowed scopes and, if the Google app is in test mode, grant the owner account test access. Do not edit the existing publishing client's consent.
2. Set server-only PIXEL_ALIBI_ANALYTICS_CLIENT_ID, PIXEL_ALIBI_ANALYTICS_CLIENT_SECRET and PIXEL_ALIBI_ANALYTICS_SESSION_KEY (fresh base64url 32-byte value) using the deployment secret manager. Never transmit a secret in chat. Without all three, the connection is unavailable. Publishing remains unchanged.
3. In Settings under Project and social accounts, open Pixel Alibi: YouTube-statistik. Owner selects Pixel Alibi at Google and confirms the two read scopes. Sign-in requires no permission to change videos.
4. Verify the resulting report against YouTube Studio for the same dates; test a wrong channel, missing scope and a non-operator. Confirm existing publishing credentials and automated jobs are unaffected.
5. The local v1 connection is deliberately browser-bound for up to 30 days: only authenticated encrypted HttpOnly cookie data, no shared production token table, no other project can read it. Disconnect clears this browser's connection. To remove the Google grant as well, the owner can revoke the dedicated app through Google account access. No recurring background calls are scheduled.
