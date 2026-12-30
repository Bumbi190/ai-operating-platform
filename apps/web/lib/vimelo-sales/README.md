# VIMELO sales pilot · fixture only

This candidate runs synthetic leads through review, shared digest deduplication,
demo matching and deterministic email drafts. It does not create an Omnira project,
perform lead discovery on real businesses, call a provider, connect a mailbox,
send email/social posts or write to the database. All synthetic addresses use
.example. Demo links are current fictional showroom examples, allowed only for
preview—not sales approval or evidence of live integration.

## Run now (Node 20+; no install or credentials)

From the repository root:

```sh
npm run test:vimelo-sales-pilot --workspace=apps/web
node apps/web/lib/vimelo-sales/runner.mjs > vimelo-sales-review.html
node apps/web/lib/vimelo-sales/runner.mjs --json > vimelo-sales-preview.json
```

Open the HTML locally. The sample has five queued drafts and five blocked
candidates, with a five/week cap and zero real sends.

## Omnira project route (not deployed)

When a VIMELO project has been created **separately in an authorized test
database**, run Omnira locally with
`VIMELO_SALES_FIXTURE_ENABLED=true`. The path
`/projects/vimelo/sales-preview` is GET-only, disabled outside development,
requires project resolution + verified owner, queries the canonical global and
project execution-stop state and fails closed if unavailable. No project row,
environment variable, deployment or new live permission was created.

## Production handoff, before any real outreach

Do not convert this fixture preview into a send queue. Existing migrations:
- `20261031110000_sales_discovery_candidates.sql`: finite, owner-requested
  discovery; candidates have partial contact history and no outreach eligibility.
- `20261017100633_atlas_sales_pilot.sql`: owner/project gate, stop authority,
  project-scoped contact/history checks, five-contact per-job cap.
- `20261102090200_sales_editorial_only_drafts.sql` and
  `20261103074241_sales_initial_sending.sql`: existing separate editorial and
  initial-send job/policy/receipt boundaries.
- `20261108094559_webbuilder_prospects.sql`: existing prospect revisions and
  owner review decisions.

Before real activation, explicitly authorize creation of a paused separate VIMELO
project and its own provider/verified @vimelo.se mailbox. Review a narrowly scoped,
owner-authorized cross-brand identity/opt-out check (only a decision or opaque
key crosses project scope; no other-brand records). The local `identityDigests`
adapter simulates this using synthetic keys, not live owner-wide access.
Enforce the cumulative weekly cap and replay/dedup transactionally at the real
admission boundary; the current `weekReservations` is a fixture ledger, not
persisted or concurrency-safe across real sessions. Verify legal contact scope,
sources, role/firma classification and opt-outs; positive fixture flags do not
prove consent or contact permission. Only separately reviewed recipients and
approved template/draft revisions can use the existing send-policy/receipt
mechanism. The placeholder `salj@vimelo.se` is unverified and is never used to send.

## Native VIMELO project overview (second local candidate)

The owner created a separate VIMELO project (`bfe68a52-7ccf-4c8e-8304-2e0414b69e36`,
slug `vimelo`) and paused project execution. This patch does not create, change
or unpause it. The native vNext Command Center overview is scoped to the exact
project and its verified session owner. It links the already verified showroom,
private film preview and separate private synthetic sales-test preview. Those
Sites retain their own access control; this hub does not change it. Private links
are set only by server-side VIMELO_PRIVATE_FILM_URL and VIMELO_PRIVATE_SALES_PREVIEW_URL
configuration (HTTPS Sites URLs); absent or invalid links are non-clickable.

The overview imports no synthetic fixture engine. It shows only exact HEAD
counts from VIMELO's own, session-RLS-scoped prospect/mailbox and project-owned discovery, contact, draft, mailbox,
send-policy/job and channel tables, with unavailable/inconsistent values marked
unknown. Existing Omnira project links for Build, Workflows, Outputs and
Social are reused. The old leadfinder and Communications pages are specifically
Handlarbörsen-only, so the hub does not send the owner to those pages or claim
that VIMELO's actual search/mail integration is live. The new route has no
write controls or send capability. Its focused checks are in `hub.test.mjs`;
full application build and authenticated staging runtime remain separate
verification steps.
