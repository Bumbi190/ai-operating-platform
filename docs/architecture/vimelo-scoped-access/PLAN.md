# VIMELO-only collaborator foundation

## Design accepted for local verification only
No Supabase Auth account, organization role, or global project ACL is created. The scoped workspace is a separate capability-based login at /vimelo-workspace; an owner-only endpoint issues a 256-bit single-use link, intended for the email address verified directly by the owner. Proof of possession of the privately delivered link is the authentication mechanism; never call shared Supabase Auth. The token exists only in URL fragment until user taps acceptance, then is erased before POST. No token in query, path, logging or storage. The secure HttpOnly host-only SameSite Strict cookie is a random opaque session; only its SHA-256 digest is persisted. The owner can revoke immediately, reissue invalidates earlier grants, fixed seven-day expiry, 24-hour invite expiry. A single active scoped collaborator per VIMELO project for this pilot. No billing/Atlas/social/CRM/outbound features, no directory or account update. No auto-contact. Feature disabled by default.

## Tasks
- [ ] Red middleware tests exact route/method and deny all global APIs/pages with scoped cookie; preserve old auth denies/owner.
- [ ] Green route containment, cookie and bounded request helpers; verify existing middleware tests.
- [ ] Red tests for invite controls, redemption, logout and no secret in response.
- [ ] Green owner issue/revoke via authenticated operator + service-only RPC; redemption/logout explicit POST and origin/JSON bound; session resolution.
- [ ] Red synthetic SQL tests; schema proposal service-only invoker RPCs, unique seat, rate bound, transaction lock, expiration/revocation, active ownership/lifecycle recheck; test in isolated PostgreSQL 17 then remove fixture container.
- [ ] Scope shell (server validation per refresh), client invite fragment erased before explicit redemption, no shared layout/navbar or direct Supabase connection, logout only.
- [ ] Verify TypeScript, unit and synthetic DB tests. Separately review worklist integration: service-role RPC must validate session hash in the SAME transaction and use actor membership UUID not owner. Do not expose worklist until integration. User email delivery/production DDL/deploy require separate review.
