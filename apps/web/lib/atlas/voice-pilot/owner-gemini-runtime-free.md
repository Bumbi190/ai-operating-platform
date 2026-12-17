# Atlas Live: owner-only free trial

This runtime path is dark by default and has no paid fallback when selected. The ordinary Atlas session is unchanged.

## Before activating the flag

1. Verify the isolated Gemini test project `gen-lang-client-0937852879` (number `582565416077`) has no billing account. Do not link billing or enable automatic reload.
2. Create a Google workload-identity provider with team issuer `https://oidc.vercel.com/bumbi190s-projects` and only the custom audience `https://app.omniraos.se/atlas/free-live`. Restrict its subject condition to the exact Omnira web project and **production** environment. The dedicated service account has only `resourcemanager.projects.get` and `apikeys.keys.getKeyString` on the isolated project. Bind only that exact federated subject to impersonation of this service account. Do not create a service-account key.
3. Restrict the single designated test API key to the Gemini API. Only the key **resource name**, not its string, is configured in Vercel. OIDC and Google access tokens are used in memory and never logged.
4. Apply the migration through normal guardrails. Confirm the grants table is inaccessible to anonymous and ordinary authenticated roles. Keep all legacy paid owner-test variables unset.
5. Set the runtime flag, owner, identity provider, service account and API key **resource names** in the production server environment. Verify the deployment fails closed without an active grant. This is the one deployment needed for the reusable path.

## When the owner is ready

Issue exactly one unclaimed ticket for the verified owner from the trusted administration path, with an expiry no more than five minutes out. Clear only an expired unclaimed ticket for that owner before issuing another. Creating a ticket doesn't deploy code, start a model request, or turn on billing. The owner chooses **Atlas Live** then **Starta Atlas Live**. On start, Google must independently confirm the exact isolated project has no billing link; any error stops before key retrieval or a Gemini connection. Only one web request can claim the ticket. The server closes after at most fifteen seconds. Use a made-up phrase; no screen sharing or private information is needed.

Afterward verify the ticket was consumed only once and that the isolated project still has no billing link. A database claim by itself is not proof of audio playback. If verification fails or the request is abandoned, let the ticket expire and do not fall back to a paid provider.
