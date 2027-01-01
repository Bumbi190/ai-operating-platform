# VIMELO weekly leads: isolated review candidate

Goal: Five genuinely new company leads per Stockholm week, check each off when reviewed, carry unfinished companies forward. No lead enters another project's pipeline; checking off does not assert contact, permission, CRM promotion, sale or consent.

Approaches: (1) reuse OSM discovery rows -- rejected, because their provenance and promotion lifecycle cannot express manual company evidence or review completion; (2) browser-only list -- rejected, because reload loses history, caps and cross-week dedupe; (3) separate VIMELO-only manual provenance register and review RPC -- selected. Real discovery is not connected; new companies must have an owner-reviewed public source and company identity. Later, an approved free source job can propose five, with admission through the same cap and dedupe. No provider, send policy, mailbox, history/spam opt-out or contact permissions changed.

Tasks:
- [x] Unit tests for strict manual inputs, Swedish AB/orgnr and URLs; validate before any write.
- [x] Local-only SQL proposal, owner-checked RPC, transactional week number/slot and unique orgnr/name/domain, versioned review checkoff, bounded worklist/history; local PG fixture for privilege isolation, rollovers, dedupe, cap, replay/stale and concurrency.
- [x] Owner-gated project page, same-origin API, display only DB values with unavailable and empty distinctly; client submits only explicit actions, rechecks canonical state. Link only from VIMELO overview, no other project.
- [x] Typecheck, existing VIMELO suite, fixture tests, mobile/desktop local visual QA as available. No application deployment or live migration. Do not copy previous SCB local flag into production. Register/apply migration and enable manual worklist only after separate authorization and green deployment review.