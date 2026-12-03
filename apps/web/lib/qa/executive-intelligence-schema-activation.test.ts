/**
 * lib/qa/executive-intelligence-schema-activation.test.ts — EI-S1.6A
 *
 * The EI-S1.5B conformance review found the Executive Brief apex had no storage
 * in production: `atlas_intelligence` and `atlas_entities` did not exist and the
 * generation cron had never been scheduled. The cause was not a missing file —
 * all three migrations existed — but a missing DIRECTORY: they sat under the
 * repo-root `supabase/migrations/`, which `check-migrations.mjs` does not scan.
 * The guard reported "39 enforced / 0 missing" truthfully while being blind to
 * the entire Executive Intelligence schema.
 *
 * These tests hold the dependency closure together. They assert on migration
 * SOURCE, because that is what the guard enforces and what a reviewer can check
 * before anything touches production — but they deliberately also assert the
 * runtime/schema AGREEMENT that source-only tests historically missed: every
 * column the store reads, and the exact conflict target the registry upserts on.
 */

import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { reviewedM4History, M4_HISTORY_END } from './reviewed-migration-history'

const REPO_ROOT = resolve(__dirname, '../../../..')
const CANON = resolve(REPO_ROOT, 'apps/web/supabase/migrations')
const LEGACY = resolve(REPO_ROOT, 'supabase/migrations')

/** Lazy so a MISSING bundle member fails as a clear assertion, not a collect crash. */
const read = (dir: string, f: string): string => {
  try { return readFileSync(resolve(dir, f), 'utf8') } catch { return '' }
}
const ledgerName = (file: string) => file.replace(/^\d+_/, '').replace(/\.sql$/, '')

const INTEL = '20260821_atlas_intelligence.sql'
const ENTITIES = '20260821_atlas_entities.sql'
const CRON = '20260821_atlas_intelligence_cron.sql'
const BUNDLE = [INTEL, ENTITIES, CRON]

/** The 14-name frozen baseline in check-migrations.mjs. */
const GRANDFATHERED_COUNT = 14

describe('EI-S1.6A — Executive Intelligence schema activation bundle', () => {
  const canonFiles = readdirSync(CANON).filter(f => f.endsWith('.sql'))

  it('activates all three closure members in the guarded directory', () => {
    for (const f of BUNDLE) expect(canonFiles, `${f} must be canonical`).toContain(f)
  })

  it('derives unique, collision-free ledger names', () => {
    const names = canonFiles.map(ledgerName)
    expect(new Set(names).size).toBe(names.length)
    expect(BUNDLE.map(ledgerName)).toEqual([
      'atlas_intelligence', 'atlas_entities', 'atlas_intelligence_cron',
    ])
  })

  it('orders the bundle so the cron schedule applies last', () => {
    const applied = canonFiles.filter(f => BUNDLE.includes(f)).sort()
    expect(applied[applied.length - 1]).toBe(CRON)
  })

  /**
   * TRIPWIRE, not a delta assertion.
   *
   * Despite its original name this pins the ABSOLUTE number of enforced
   * migrations, so any migration added anywhere in the repository fails it
   * until the number is raised deliberately. That is worth keeping: a new
   * enforced migration is production state the build guard will demand, and it
   * should never arrive unnoticed. Raising the number is an acknowledgement.
   *
   * 42 → 43: `project_api_credentials` (Security Credential Phase 1).
   * 43 → 44: `workflow_instance_core` (Workflow Instance Core, PR1).
   * 44 → 45: `workflow_instance_core_hardening` (advisor fixes for the above).
   * 45 → 46: `workflow_gate_authorization` (PR2 — gate check inside the append RPC).
   * 46 → 47: `workflow_scheduled_continuation` (PR3 — wake/claim/tick + guardian).
   * 47 → 48: `workflow_scheduler_project_pause` (PR3 — projects.execution_paused,
   *          which turned out never to have been applied; see that file).
   * 48 → 49: `workflow_attested_evidence` (PR5 — attestation envelope, wider
   *          result vocabulary, replay index).
   * 49 → 50: `workflow_escalation_index` (PR6 — partial index for the
   *          signal_key lifecycle lookup; no column, constraint or trigger).
   * 50 → 51: `execution_stop_safety` (PR9a — merges the kill switch INTO
   *          claim_runs without dropping claim_id fencing; adds
   *          request_run_cancel, set_project_execution_paused, cancel
   *          provenance columns and workflow_rearm).
   * 51 → 52: `spend_budget_gate` (PR9b — spend_reservations ledger plus
   *          budget_reserve/settle/release/headroom. Reuses project_budgets;
   *          creates no second budget table).
   * 52 → 53: `workflow_action_binding` (PR9c — immutable action-binding columns
   *          on runs, all-or-nothing CHECK, binding-immutability trigger,
   *          action-identity unique index, and claim_runs lease default 280→320).
   * 53 → 54: `action_failure_model` (PR9d — UNKNOWN/PARTIAL statuses, action
   *          phase/outcome columns, outcome state-machine trigger, append-only
   *          reconciliation ledger, and a reaper that never requeues a bound
   *          action past DISPATCH_STARTED).
   * 54 → 55: `readonly_action_authorization` (PR9f — authorization is required
   *          exactly when ACTION_CLASS_POLICY says so: every class except
   *          READ_ONLY. Narrower, not weaker; the nine identity columns keep
   *          all-or-nothing).
   * 55 → 56: `budget_scopes` (G2 — six atomic budget scopes with one headroom
   *          definition, advisory-lock reservation, and a replay state machine
   *          in which zero states return allowed. Entry added retroactively in
   *          G3A: G2 bumped the count without recording the reason here.)
   * 56 → 57: `unified_stop_authority` (G3A — append-only stop_events ledger plus
   *          the two audited setters and the stop_state read model. Retires
   *          set_project_execution_paused, the unaudited alternate path.)
   * 57 → 58: `workflow_transition_stop_guard` (G3B — closes F-107. The
   *          authoritative workflow_append_transition now re-reads BOTH stop
   *          authorities under FOR SHARE row locks inside its own transaction,
   *          so a transition can no longer commit on a stale pre-pause read
   *          after a pause has committed. CREATE OR REPLACE: same signature,
   *          same return type, gate and CAS untouched.)
   * 58 → 59: `stop_atomic_execution_admission` (G3C-2A — makes execution
   *          ADMISSION stop-atomic. claim_runs and workflow_claim_due lock their
   *          WORK rows first, then take platform_config and each candidate
   *          project FOR SHARE before deciding, so a claim can no longer commit
   *          on a pre-pause read; workflow_instantiate gains the same barrier
   *          before it creates an active instance and its opening transition,
   *          which G3B structurally cannot see because that transition is
   *          written directly rather than through workflow_append_transition.
   *          workflow_rearm's pre-existing project rule becomes lock-atomic and
   *          deliberately gains NO global rule — re-arm is control, not
   *          execution. CREATE OR REPLACE only: same signatures, defaults,
   *          return types, owners, ACLs and search_path.)
   * 59 → 60: `media_asset_foundation` (Media Runtime Phase 1 — canonical asset
   *          identity. Adds public.assets and public.asset_provenance, one
   *          nullable website_content.hero_asset_id, and the NON-PUBLIC storage
   *          bucket `media-assets-private`. Closes the §21.7 defect that
   *          generated media existed only as URL strings, and the companion
   *          defect that a draft had nowhere private to live — `media-assets` is
   *          public, so `visibility='internal'` beside bytes in it would have
   *          been false privacy. Provenance is append-only by trigger, the same
   *          construction as workflow_evidence; assets themselves are mutable
   *          because location, visibility and status are meant to change.
   *          Additive only — one new bucket, no existing bucket altered, no
   *          existing row rewritten, no backfill — so applying it changes no
   *          current behaviour. Private-storage hardening is folded into this
   *          same file rather than a follow-up migration, and this entry was
   *          renumbered 58→59 → 59→60 when the branch was rebased onto
   *          `stop_atomic_execution_admission`. Both are allowed by the same
   *          rule: doctrine scopes migration immutability to "already-applied"
   *          migrations, and this one has never been applied anywhere
   *          (docs/memory/2.0/stage-1/MEMORY_STAGE_1_FOUNDATION_PLAN.md:223).)
   * 60 → 61: `media_job_lifecycle` (Media Runtime Phase 4 — durable persistence
   *          for the async provider job lifecycle. Adds public.media_jobs and the
   *          append-only public.media_job_reconciliations. UNKNOWN becomes a
   *          durable, terminal state that survives a serverless restart, and it
   *          may leave that state ONLY when a recorded, non-STILL_UNKNOWN
   *          reconciliation already exists — enforced by media_jobs_guard, not
   *          by convention, because an UNKNOWN represents money that may already
   *          have been spent. Deliberately NOT public.runs: that table's
   *          ambiguity guards apply only to rows bound to a workflow instance
   *          with a human authorization_id, and its reaper REQUEUES an expired
   *          dispatched row — a second paid generation. RLS is SELECT-only, with
   *          no write policy at all, so an owner cannot clear an UNKNOWN by hand.
   *          Additive only: two new tables, no existing table altered, no
   *          backfill. Applied to production 2026-09-03 BEFORE this file was
   *          committed, per the check-migrations.mjs ordering — the guard checks
   *          file→ledger only, so committing first is the outage.
   *          Two defects the SQL suite found in the applied file are pinned in
   *          media-job-lifecycle-sql.test.ts as F4-01/F4-02 and are fixed by a
   *          FORWARD migration, never by editing this one.)
   * 61 → 62: `media_job_lifecycle_repairs` (Media Runtime Phase 4, forward-only
   *          correction. Three CREATE OR REPLACE functions and two grants; no
   *          table altered, no row rewritten, no backfill. Fixes F4-01 (the
   *          assets ON DELETE SET NULL cascade was blocked by media_jobs_guard)
   *          and F4-02 (the append-only ledger blocked its own ON DELETE
   *          CASCADE, so projects with reconciliations could not be deleted),
   *          and adds media_job_record_reconciliation() — the atomic ledger
   *          INSERT + CAS transition that PostgREST cannot express from two
   *          calls.
   *          THE CASCADE EXEMPTIONS ARE REGRESSION-SENSITIVE. They require TWO
   *          signals — pg_trigger_depth() > 1 AND the referenced parent already
   *          gone — because an earlier draft used only the shape of the change,
   *          which ordinary application SQL could reproduce. That rejected draft
   *          is preserved as a permanent regression in
   *          media-job-lifecycle-sql.test.ts. pg_trigger_depth() is NOT a
   *          reusable security primitive; adding or reordering triggers on
   *          media_jobs requires re-running that suite. Applied to production
   *          2026-09-03 BEFORE this file was committed.)
   */
  it('keeps the reviewed EI-to-M4 history and current canonical migration policy', () => {
    // 66: `workflow_manual_privileged_provenance` (65) and Phase 2B-3C's
    // `spend_advisory_overrides` (66) landed in parallel branches, and BOTH bumped
    // this line to 65 independently. The merge conflict is the tripwire working:
    // the count is pinned rather than derived precisely so two concurrent
    // migrations cannot both look reviewed while only one was counted.
    //
    // 67: Phase 9Y's `workflow_stories_rls`. The tripwire caught it on the first
    // full run, which is the point — and there is some irony in where it landed.
    // This suite exists because three migrations sat in the repo-root directory
    // that the guard did not scan; Phase 9Y's finding was a table whose creation
    // migration sat in THIS directory and simply never mentioned row level
    // security. Two different blind spots, one lesson: a migration corpus is only
    // as good as what is actually counted.
    //
    // 68: Phase 9Z's `declarative_rls_parity`. Phase 9Y's entry above notes the
    // irony of where that one landed; this one is the follow-through — three more
    // tables whose RLS lived only in production, now declared in the corpus that
    // this counter guards.
    //
    // 69: Phase 9AB's `cost_ledger_rls_isolation` — five policies whose
    // `project_id IS NULL OR …` branch let anon into platform-level cost rows.
    //
    // 70: Phase 9AA's `agent_scorecards_view_isolation` — a view that ran as its
    // owner over agents, runs and run_logs. It changes nothing in production,
    // where the view never existed, but it is enforced like any other: the
    // guard will block the deploy until it is recorded in the ledger.
    //
    // 71: Settings S0's `platform_tokens_client_revoke` — the platform's publishing
    // credentials were denied to clients by RLS alone while anon and authenticated
    // still held the table grants. Privilege only; no row or token is touched.
    //
    // 72: Settings S0's `platform_credential_events` — the append-only, credential-blind
    // audit of platform credential replacement: `attempted` before any provider call or
    // store, then `replaced` or `failed` under the same server-generated operation id.
    //
    // 73: Settings S0's `platform_credential_events_search_path` — the Supabase advisor
    // flagged the table's append-only trigger function for a mutable search_path once
    // it was live; function configuration only.
    //
    // 74–78: project-scoped social credentials (owner decisions 1A · 2Y1 · 3O1) —
    // `social_account_bindings` (Project → Platform → Verified External Account, one
    // project per account), `platform_credential_events_account_binding` (the audit
    // names the attested account; event_version 2 makes a pre-v2 writer refuse),
    // `social_credential_health` (per-project verification, closed codes only),
    // `platform_tokens_project_binding` (no credential without a project) and
    // `social_account_bindings_the_prompt_evidence` (The Prompt's accounts bound from
    // evidence re-checked at apply time; no credential touched).
    //
    // 79: project-scoped YouTube (Y2a) — `youtube_project_oauth`: platform_tokens, the
    // bindings and the credential audit accept a project's own YouTube connection, and
    // `social_oauth_states` holds the single-use state of one Google consent. The Y1
    // binding, every existing row and every Instagram and Facebook rule are unchanged.
    // 80: SDF-1B1's `sdf1b1_code_work_control_plane` — durable control-plane
    // persistence and invariants only; it adds no code-execution capability.
    // 81: canonical Dream issue reconciliation — the append-only evidence ledger
    // owns finding disposition without deriving it from task status or model prose.
    // 82: Atlas Survival Phase 2A `survival_state_events` — an append-only history
    // of survival observations. It records what the derivation observed; it gates
    // nothing, pauses nothing and grants nothing. The migration is in the corpus
    // and enforced from the day it is written, which is why this count moves even
    // though production has not received it yet.
    // 83: Phase 1C1A's `sdf1c1_trusted_broker_identity` — device identity and
    // enrollment only. It adds no claim, token, heartbeat, evidence or lifecycle
    // route, and the dormant broker-token columns on atlas_code_work_runs are
    // untouched; activating them is explicitly Phase 1C1B's job.
    // 84: Phase 1C1B's `sdf1c1b_broker_claim_credentials` — activates that seam: one
    // claim-scoped credential whose hash lives exactly as long as the claim lease, and
    // atlas_code_work_claim now requires it. No table, route or execution capability.
    // 85: Atlas Survival Phase 2B `survival_funding_events` + the funding and
    // coverage RPCs — one narrow append-only audit ledger for owner funding
    // declarations, plus a server-side scope-completeness boolean. It grants no
    // authority, enables no enforcement and adds no scheduler.
    //
    // 86 → 87: two arrivals, each on its own branch — reconciled to 87, which is neither
    // branch's figure, because both were written against main's 85.
    //
    // Phase 1C2's `sdf1c2_broker_control_channel` — the database side of the
    // authenticated broker control channel: a credential-bearing heartbeat (the
    // credential-less signature is dropped), handshake-only same-broker credential
    // recovery, a `claim_credential_reissued` control receipt and a bounded closed-shape
    // discovery read. No table, no execution. Merged to main and applied to production.
    //
    // Atlas Autonomy Licensing Phase 2C `autonomy_license_phase2c` — the Chapter 18
    // licence ledger, its narrowing write boundary and the derived read model. APPLIED
    // to production on 2026-09-25, so it now establishes Chapter 18 licence truth there.
    // That apply changed only the database: it still grants no authority by itself,
    // enables no runtime enforcement, adds no scheduler, and Phase 3B has NOT been
    // started by it.
    //
    // 88: Phase 3B1A's `autonomy_trace_decisions` — the append-only, server-only
    // provenance ledger for what the autonomy layer observed at one execution
    // boundary, plus the single SECURITY DEFINER writer.
    //
    // APPLIED to production on 2026-09-26 (production ledger version
    // 20260926082643 — assigned at apply time, and deliberately NOT the
    // filename's timestamp). The production ledger contains it exactly once and
    // now totals 125 rows, of which 88 are canonical enforced migrations. The
    // apply changed database STRUCTURE ONLY: the table holds zero rows, and it
    // still authorizes nothing. No execution module consumes the trace
    // substrate, no rollout flag exists, and no runtime wiring exists — the
    // phase is inert by construction.
    //
    // 89: Phase 3B1B's `autonomy_bind_atomic` — the atomic bind RPC that creates a run
    // and its bind provenance in ONE transaction. NOT applied to production on its branch.
    //
    // 1C1A, 1C1B, 2B, 1C2, 2C, 3B1A and 3B1B each arrived on their own branch and each
    // moved this count by one, so the reconciled value is 89 and none may be dropped to
    // make another fit.
    // 90: M0's `m0_durable_spend_settlement` — durable spend settlement. APPLIED to
    // production on 2026-10-02 (ledger version 20261002062908).
    // 91: Phase 3B1B2 M1's `autonomy_authority_serialization` — the Decision lineage
    // head and the licence writer's instance-first lock. APPLIED to production on
    // 2026-10-02 (ledger version 20261002134227).
    // 92: Phase 3B1B2 M2's `survival_input_epoch` — the sharded Survival input epoch.
    // APPLIED to production on 2026-10-03 (ledger version 20261003053532).
    // 93: Phase 3B1B2 M3's `survival_commit_fence` — commit clock + self-probing fence.
    // APPLIED to production on 2026-10-03 (ledger version 20261003183855).
    // 94, 95: Phase 3B1B2 M4-A's `survival_threshold_status_canonical` and
    // `m4a_licensed_authority_substrate`. APPLIED to production on 2026-10-07 (ledger
    // versions 20261007094814 and 20261007095425).
    // 96: Phase 3B1B2 M4-B's `m4b_licensed_bind`. APPLIED to production on 2026-10-07
    // (ledger version 20261007100001).
    // Migration Guard v2 owns the repository-wide 110/96 count contract. This
    // older assertion remains as an independent EI activation companion so a
    // canonical migration cannot move or disappear without both gates noticing.
    const historical = reviewedM4History(CANON)
    expect(historical.at(-1)).toBe(M4_HISTORY_END)
    const enforced = historical.map(ledgerName).length - GRANDFATHERED_COUNT
    expect(enforced).toBe(96)
    // The EI-S1.6A bundle is still exactly three of them, all canonical.
    expect(BUNDLE).toHaveLength(3)
    expect(BUNDLE.every(f => canonFiles.includes(f))).toBe(true)
  })

  it('does not newly enforce any unrelated legacy migration', () => {
    // The repo-root directory stays historical and unscanned. If a future change
    // pointed the guard at it, dozens of stale migrations would silently become
    // required production state.
    const guard = read(resolve(REPO_ROOT, 'apps/web/scripts'), 'check-migrations.mjs')
    expect(guard).toContain("new URL('../supabase/migrations/', import.meta.url)")
    expect(guard).not.toMatch(/\.\.\/\.\.\/\.\.\/supabase\/migrations/)
    // The legacy originals are preserved for provenance, not deleted.
    for (const f of [
      '20260629_120000_atlas_intelligence.sql',
      '20260629_120100_atlas_entities.sql',
      '20260629_200000_atlas_intelligence_cron.sql',
    ]) expect(readdirSync(LEGACY)).toContain(f)
  })
})

describe('EI-S1.6A — schema matches what the runtime actually requires', () => {
  const intel = () => read(CANON, INTEL)
  const entities = () => read(CANON, ENTITIES)

  /**
   * Reads the column list the runtime actually uses, in either form the codebase
   * writes it: a joined array (postgres-store) or a plain string (entity-registry).
   * Parsing the real declaration rather than restating it is the point — a
   * hand-copied list would drift silently, which is the whole failure mode here.
   */
  const columnsOf = (file: string, symbol: string): string[] => {
    const src = readFileSync(resolve(REPO_ROOT, file), 'utf8')
    const arr = src.match(new RegExp(`const ${symbol}\\s*=\\s*\\[([\\s\\S]*?)\\]`))?.[1]
    const str = src.match(new RegExp(`const ${symbol}\\s*=\\s*'([^']+)'`))?.[1]
    const raw = arr ?? str
    expect(raw, `${symbol} must be discoverable`).toBeTruthy()
    return raw!.split(',').map(c => c.trim().replace(/^'|'$/g, '')).filter(Boolean)
  }

  it('carries every column the intelligence store reads and writes', () => {
    const cols = columnsOf('apps/web/lib/atlas/intelligence/postgres-store.ts', 'SELECT_COLS')
    expect(cols.length).toBeGreaterThan(10)
    for (const col of cols) {
      expect(intel(), `column ${col} missing from schema`).toMatch(new RegExp(`\\b${col}\\b`))
    }
  })

  it('carries every column the entity registry reads and writes', () => {
    const cols = columnsOf('apps/web/lib/atlas/intelligence/entity-registry.ts', 'ENTITY_COLS')
    expect(cols.length).toBeGreaterThan(4)
    for (const col of cols) {
      expect(entities(), `column ${col} missing from schema`).toMatch(new RegExp(`\\b${col}\\b`))
    }
  })

  /**
   * The defect this bundle fixes, and the reason a "table exists" check is not
   * enough. The registry upserts on (kind, key, project_id), and global entities
   * carry project_id NULL. A plain UNIQUE is NULLS DISTINCT, so ON CONFLICT
   * could never fire for them and every reconcile would insert a duplicate.
   */
  it('supports the exact upsert conflict target, including for global entities', () => {
    const reg = readFileSync(
      resolve(REPO_ROOT, 'apps/web/lib/atlas/intelligence/entity-registry.ts'), 'utf8')
    const onConflict = reg.match(/onConflict:\s*'([^']+)'/)?.[1]
    expect(onConflict).toBe('kind,key,project_id')

    const keyCols = onConflict!.split(',').map(c => c.trim()).join(', ')
    expect(entities()).toMatch(
      new RegExp(`unique\\s+nulls\\s+not\\s+distinct\\s*\\(\\s*${keyCols}\\s*\\)`, 'i'),
    )
  })

  it('scopes project evidence with RESTRICT, never re-scoping it to world scope', () => {
    expect(intel()).toMatch(/project_id\s+uuid\s+references\s+public\.projects\(id\)\s+on\s+delete\s+restrict/i)
    expect(intel()).not.toMatch(/references\s+public\.projects\(id\)\s+on\s+delete\s+set\s+null/i)
  })

  it('keeps the store service-role only with no user-facing policy', () => {
    for (const sql of [intel(), entities()]) {
      expect(sql).toMatch(/enable row level security/i)
      expect(sql).toMatch(/revoke all on .* from anon, authenticated/i)
      expect(sql).not.toMatch(/create policy/i)
    }
  })
})

describe('EI-S1.6A — supersession is the only permitted mutation', () => {
  const intel = () => read(CANON, INTEL)

  /**
   * Asserts the trigger NAME is bound to its event and function, all three in one
   * statement. An earlier version matched only the `before update on ...`
   * fragment, which a renamed (and therefore no-longer-installed) trigger still
   * satisfied — the mutation survived. Binding the whole statement kills it.
   */
  const triggerBinding = (name: string, event: string) =>
    new RegExp(
      `create trigger ${name}\\s+before ${event} on public\\.atlas_intelligence` +
      `\\s+for each row execute function public\\.atlas_intelligence_reject_mutation\\(\\)`,
      'i',
    )

  it('binds a DELETE-rejecting trigger by name', () => {
    expect(intel()).toMatch(triggerBinding('atlas_intelligence_no_delete', 'delete'))
  })

  it('binds an UPDATE-guarding trigger by name', () => {
    expect(intel()).toMatch(triggerBinding('atlas_intelligence_supersede_only', 'update'))
  })

  it('permits only an unset→set superseded_by transition', () => {
    expect(intel()).toMatch(/old\.superseded_by is not null/i)   // already closed → immutable
    expect(intel()).toMatch(/new\.superseded_by is null/i)       // must actually supersede
    expect(intel()).toMatch(/is distinct from/i)                 // substance unchanged
  })

  it('freezes the artifact substance', () => {
    for (const col of ['body', 'evidence', 'confidence', 'produced_at', 'produced_by']) {
      expect(intel()).toMatch(new RegExp(`new\\.${col}`))
      expect(intel()).toMatch(new RegExp(`old\\.${col}`))
    }
  })
})

describe('EI-S1.6A — the cron schedule generates and nothing more', () => {
  const cron = () => read(CANON, CRON)

  it('schedules only the generation path', () => {
    expect(cron()).toContain('/api/atlas/intelligence/cron/brief')
    expect(cron()).toMatch(/cron\.schedule\(/)
  })

  it('does not resurrect the retired shared-secret read route', () => {
    const code = cron().replace(/--[^\n]*/g, ' ')
    expect(code).not.toMatch(/call_vercel\('\/api\/atlas\/intelligence\/brief'\)/)
    expect(code).not.toMatch(/'\/api\/atlas\/intelligence\/brief'/)
  })

  it('is idempotent', () => {
    expect(cron()).toMatch(/cron\.unschedule\('omnira_atlas_intelligence_brief'\)/)
  })

  it('names its verified dependencies', () => {
    for (const dep of ['omnira_cron.config', 'omnira_cron.call_vercel', 'atlas_intelligence', 'atlas_entities']) {
      expect(cron()).toContain(dep)
    }
  })

  it('introduces no authority, execution or user-facing surface', () => {
    const code = cron().replace(/--[^\n]*/g, ' ')
    for (const forbidden of [
      'atlas_authorizations', 'atlas_decision_ledger', 'atlas_mission_ledger',
      'atlas_delegation_ledger', 'manager_tasks', 'create policy', 'grant ',
    ]) {
      expect(code.toLowerCase()).not.toContain(forbidden.toLowerCase())
    }
  })
})
