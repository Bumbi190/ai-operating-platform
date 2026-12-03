/**
 * lib/qa/migration-security-gate.test.ts — Phase 9AA, the migration security DIFF gate.
 *
 * ── WHY THIS EXISTS ────────────────────────────────────────────────────────
 * Closure audit #5 wrote throwaway migrations and watched CI pass every one that
 * mattered: DISABLE ROW LEVEL SECURITY, an anon `USING (true)` policy, a grant to
 * anon on a server-only table. Phase 9AB added the shape nobody's check could see
 * — a role-PUBLIC policy whose `project_id IS NULL OR …` branch ignores the
 * caller — and the 9AA survey added views, which run as their owner and bypass
 * base-table RLS entirely. This suite is the control that was missing.
 *
 * ── WHAT RUNS HERE ─────────────────────────────────────────────────────────
 * No database, no network, no secrets: it belongs in the DB-free Atlas gate.
 *   1. The gate proves it scans BOTH roots and is wired into CI.
 *   2. The real corpus passes: every blocking finding is matched by exactly one
 *      reviewed allowlist entry, and the allowlist itself is sound.
 *   3. Every audit #5 / 9AB / view probe is replayed on top of the REAL corpus as
 *      a new migration, and must be classified correctly.
 *   4. The parser and the policy-expression analyzer are tested directly on the
 *      forms that matter.
 */

import { describe, expect, it } from 'vitest'
import { existsSync, mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  ALLOWLIST_FILE, BOOTSTRAP_FILE, MIGRATION_ROOTS, REGISTRY_FILE, RULES,
  allowlistProblems, analyze, analyzeExprText, discoverMigrations, evaluatePolicy, findRepoRoot, gate, isBlocking, lex, parseOp, splitStatements, tableClass,
  type Allowlist, type Finding, type MigrationFile, type Registry, type Root, type RuleId,
} from './migration-security-gate'

const REPO = findRepoRoot()
const REGISTRY = JSON.parse(readFileSync(join(REPO, REGISTRY_FILE), 'utf8')) as Registry
const ALLOWLIST = JSON.parse(readFileSync(join(REPO, ALLOWLIST_FILE), 'utf8')) as Allowlist
const BOOTSTRAP = readFileSync(join(REPO, BOOTSTRAP_FILE), 'utf8')
const CORPUS = discoverMigrations(REPO)
const HISTORY = readFileSync(join(import.meta.dirname, 'historical-policy-bindings.json'), 'utf8')
const run = (files = CORPUS, registry = REGISTRY, allowlist = ALLOWLIST) => analyze({ files, registry, allowlist, bootstrapSql: BOOTSTRAP, historicalPolicyProof: HISTORY })
const FULL = run()

let probeSeq = 0
/** Replay the real corpus plus `sql` as a brand-new migration, and return what the gate says about it. */
function probe(sql: string, opts: { root?: Root; registry?: Registry; extra?: string[] } = {}) {
  const root = opts.root ?? 'apps/web'
  const dir = MIGRATION_ROOTS.find(r => r.root === root)!.dir
  const mk = (s: string, i: number): MigrationFile => {
    const name = `2999010100${String(++probeSeq).padStart(4, '0')}_probe_${i}.sql`
    return { root, name, relPath: `${dir}/${name}`, version: name.slice(0, 14), sql: s }
  }
  const files = [sql, ...(opts.extra ?? [])].map(mk)
  const a = run([...CORPUS, ...files], opts.registry ?? REGISTRY)
  const mine = (f: MigrationFile) => a.findings.filter(x => x.migration === f.relPath)
  const first = mine(files[0])
  const later = files.slice(1).flatMap(mine)
  const res = gate(a.findings, ALLOWLIST)
  return {
    rules: first.map(f => f.rule),
    blocking: first.filter(f => f.blocking).map(f => f.rule),
    laterRules: later.map(f => f.rule),
    laterBlocking: later.filter(f => f.blocking).map(f => f.rule),
    unexcused: res.unexcused.filter(f => files.some(p => p.relPath === f.migration)),
    findings: first,
  }
}
/** A registry copy that also classifies the given public objects — for rule-isolating probes. */
function withClasses(tables: Record<string, string> = {}, views: Record<string, string> = {}): Registry {
  const r = JSON.parse(JSON.stringify(REGISTRY)) as Registry
  for (const [t, cls] of Object.entries(tables)) r.tables[t] = { class: cls as Registry['tables'][string]['class'], rls: true }
  r.views = { ...(r.views ?? {}) }
  for (const [v, cls] of Object.entries(views)) r.views[v] = { class: cls as Registry['tables'][string]['class'] }
  return r
}
const OWNER = `project_id in (select projects.id from public.projects where projects.owner_id = auth.uid())`

// ─── 1. Self-test: roots and CI ─────────────────────────────────────────────

describe('Phase 9AA — the gate scans BOTH migration roots', () => {
  it('declares exactly the two canonical roots', () => {
    expect(MIGRATION_ROOTS.map(r => r.dir)).toEqual(['supabase/migrations', 'apps/web/supabase/migrations'])
  })

  it('scans every .sql file in both roots — the scanned set IS the directory listing', () => {
    const onDisk = ['supabase/migrations', 'apps/web/supabase/migrations']
      .flatMap(d => readdirSync(join(REPO, d)).filter(n => n.endsWith('.sql')).map(n => `${d}/${n}`)).sort()
    expect(CORPUS.map(f => f.relPath).sort()).toEqual(onDisk)
    for (const root of ['repo-root', 'apps/web'] as const) {
      expect(CORPUS.filter(f => f.root === root).length, `${root} contributed no migrations`).toBeGreaterThan(30)
    }
  })

  it('refuses a partial corpus: a missing root throws instead of scanning half', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mig-gate-'))
    try {
      mkdirSync(join(tmp, 'supabase/migrations'), { recursive: true })
      mkdirSync(join(tmp, 'apps/web/supabase/migrations'), { recursive: true })
      writeFileSync(join(tmp, 'supabase/migrations/20260101_a.sql'), 'select 1;')
      expect(() => discoverMigrations(tmp)).toThrow(/apps\/web\/supabase\/migrations/)
      rmSync(join(tmp, 'supabase/migrations'), { recursive: true })
      writeFileSync(join(tmp, 'apps/web/supabase/migrations/20260101_b.sql'), 'select 1;')
      expect(() => discoverMigrations(tmp)).toThrow(/supabase\/migrations/)
    } finally { rmSync(tmp, { recursive: true, force: true }) }
  })

  it('a weakening is caught identically in either root', () => {
    for (const root of ['repo-root', 'apps/web'] as const) {
      expect(probe('alter table public.cost_rates disable row level security;', { root }).blocking, root).toContain('DISABLE_RLS')
    }
  })
})

describe('Phase 9AA — the gate actually runs in the DB-free Atlas CI job', () => {
  const WF = readFileSync(join(REPO, '.github/workflows/atlas-project-isolation.yml'), 'utf8')
  it('is in the vitest invocation', () => {
    const invocation = WF.slice(WF.indexOf('npx --no vitest run'), WF.indexOf('--reporter=default'))
    expect(invocation).toContain('lib/qa/migration-security-gate.test.ts')
  })
  it('carries an anti-skip floor, so gutting or skipping it fails the job', () => {
    const floor = /'migration-security-gate\.test\.ts':\s*(\d+)/.exec(WF)
    expect(floor, 'no floor for this suite in REQUIRED').not.toBeNull()
    expect(Number(floor![1])).toBeGreaterThanOrEqual(80)
  })
  it('runs in the job that forbids a database', () => {
    expect(WF).toMatch(/ATLAS_SQL_TEST_URL is set — these suites must stay DB-free/)
  })
})

// ─── 2. The real corpus ─────────────────────────────────────────────────────

describe('Phase 9AA — the real corpus passes, and only by exact review', () => {
  const g = gate(FULL.findings, ALLOWLIST)

  it('replays every migration and the bootstrap without an unparsed security statement', () => {
    expect(FULL.statements).toBeGreaterThan(900)
    expect(FULL.findings.filter(f => f.category === 'UNKNOWN').map(f => `${f.migration} ${f.rule} ${f.detail}`)).toEqual([])
  })

  it('every blocking finding is matched by a reviewed exception', () => {
    expect(g.unexcused.map(f => `${f.migration} :: ${f.object} :: ${f.policy ?? '-'} :: ${f.rule} :: ${f.fingerprint}`)).toEqual([])
  })

  it('no exception is stale, and none matches more than one statement', () => {
    expect(g.stale.map(e => `${e.migration} :: ${e.rule}`)).toEqual([])
    expect(g.ambiguous.map(e => `${e.migration} :: ${e.rule}`)).toEqual([])
  })

  it('the allowlist is sound: no wildcard, every superseded condition really gone, the intentional one still present', () => {
    expect(allowlistProblems(ALLOWLIST, FULL, REGISTRY, REPO)).toEqual([])
  })

  it('the corpus holds exactly the historical findings this programme already closed', () => {
    const byRule = (r: RuleId) => g.blocking.filter(f => f.rule === r).map(f => f.object).sort()
    expect(byRule('NEW_TABLE_WITHOUT_RLS')).toEqual(['public.atlas_actions', 'public.cost_rates', 'public.cron_heartbeat', 'public.dream_issues',
      'public.media_news_items', 'public.media_scripts', 'public.morning_briefings', 'public.token_health', 'public.workflow_stories'])
    expect(byRule('PUBLIC_POLICY_CALLER_INDEPENDENT')).toEqual(['public.agent_decisions', 'public.ai_cost_snapshots', 'public.cost_events', 'public.infra_costs', 'public.memory_refs'])
    expect(byRule('PUBLIC_POLICY_WRITE_EXTENSION')).toEqual(['public.ai_cost_snapshots', 'public.cost_events', 'public.infra_costs'])
    expect(byRule('VIEW_RLS_BYPASS')).toEqual(['public.agent_scorecards'])
    expect(byRule('AUTH_POLICY_CROSS_TENANT')).toEqual(['public.comment_replies', 'public.platform_config'])
  })

  it('pins the two intentional exceptions: global config and owner-scoped private calendar lookup', () => {
    const current = ALLOWLIST.exceptions.filter(e => e.status === 'CURRENT_INTENTIONAL')
    expect(current.map(e => `${e.table}:${e.policy}`)).toEqual(['public.platform_config:authenticated_read_platform_config', 'calendar_private:null'])
  })

  it('the Phase 9AA view migration is pure hardening', () => {
    const mine = FULL.findings.filter(f => f.migration.endsWith('20260910150000_agent_scorecards_view_isolation.sql'))
    expect(mine.filter(f => f.blocking)).toEqual([])
    expect(mine.map(f => f.rule)).toEqual(expect.arrayContaining(['VIEW_SECURED', 'CLIENT_PRIVILEGE_REVOKED']))
  })

  it('the Phase 9AB migration is pure hardening — its drops read as unsafe policies removed', () => {
    const mine = FULL.findings.filter(f => f.migration.endsWith('20260910120000_cost_ledger_rls_isolation.sql'))
    expect(mine.filter(f => f.blocking)).toEqual([])
    expect(mine.filter(f => f.rule === 'UNSAFE_POLICY_DROPPED').map(f => f.object).sort())
      .toEqual(['public.agent_decisions', 'public.ai_cost_snapshots', 'public.cost_events', 'public.infra_costs', 'public.memory_refs'])
  })

  it('SECURITY DEFINER functions are a recognised, recorded object class — not silently ignored', () => {
    const recorded = FULL.findings.filter(f => f.rule === 'SECURITY_DEFINER_FUNCTION')
    expect(recorded.length).toBeGreaterThan(40)
    expect(recorded.every(f => !f.blocking)).toBe(true)
  })
})

// ─── 3. Allowlist safety ────────────────────────────────────────────────────

describe('Phase 9AA — the allowlist cannot be widened quietly', () => {
  const clone = (): Allowlist => JSON.parse(JSON.stringify(ALLOWLIST)) as Allowlist
  const problems = (al: Allowlist) => allowlistProblems(al, FULL, REGISTRY, REPO)

  it('a wildcard migration, table or rule is refused', () => {
    for (const [field, value] of [['migration', 'apps/web/supabase/migrations/*.sql'], ['table', 'public.*'], ['rule', 'PUBLIC_POLICY_*']] as const) {
      const al = clone()
      ;(al.exceptions[0] as unknown as Record<string, string>)[field] = value
      expect(problems(al).join('\n'), field).toMatch(/wildcard/)
    }
  })

  it('an exception for a rule that does not exist is refused', () => {
    const al = clone()
    al.exceptions[0].rule = 'EVERYTHING' as RuleId
    expect(problems(al).join('\n')).toMatch(/unknown rule/)
  })

  it('an exception that matches nothing is stale and fails the gate', () => {
    const al = clone()
    al.exceptions.push({ ...al.exceptions[0], fingerprint: '0000000000000000' })
    expect(gate(FULL.findings, al).stale.length).toBe(1)
  })

  it('an exception naming a migration that does not exist is refused', () => {
    const al = clone()
    al.exceptions[0].migration = 'apps/web/supabase/migrations/20990101_nope.sql'
    expect(problems(al).join('\n')).toMatch(/does not exist/)
  })

  it('an exception never follows its statement into another migration', () => {
    // The excused cost_events policy, copied verbatim into a NEW file, must still fail.
    const p = probe(`CREATE POLICY "cost_events_owner" ON cost_events FOR ALL USING ( project_id IS NULL OR project_id IN (SELECT id FROM projects WHERE owner_id = auth.uid()) );`)
    expect(p.unexcused.map(f => f.rule)).toEqual(expect.arrayContaining(['PUBLIC_POLICY_CALLER_INDEPENDENT', 'PUBLIC_POLICY_WRITE_EXTENSION']))
  })

  it('a "superseded" exception whose condition is still present at the end of the corpus is refused', () => {
    const al = clone()
    const pc = al.exceptions.find(e => e.table === 'public.platform_config')!
    pc.status = 'HISTORICAL_SUPERSEDED'
    pc.superseded_by = 'apps/web/supabase/migrations/20260910150000_agent_scorecards_view_isolation.sql'
    expect(problems(al).join('\n')).toMatch(/still present at the end of the corpus/)
  })

  it('a "current" exception whose subject has gone is refused as stale', () => {
    const al = clone()
    const cr = al.exceptions.find(e => e.table === 'public.comment_replies')!
    cr.status = 'CURRENT_INTENTIONAL'
    expect(problems(al).join('\n')).toMatch(/no longer exists/)
  })

  it('superseded_by must come AFTER the migration it supersedes', () => {
    const al = clone()
    const ws = al.exceptions.find(e => e.table === 'public.workflow_stories')!
    ws.superseded_by = 'apps/web/supabase/migrations/20260520_media_tables.sql'
    expect(problems(al).join('\n')).toMatch(/must come after/)
  })

  it('public can never be declared an internal schema', () => {
    const al = clone()
    al.internal_schemas.push({ schema: 'public', exposed_via_data_api: false, verified: 'x', justification: 'no — this must be refused by the gate itself' })
    expect(problems(al).join('\n')).toMatch(/public can never be an internal schema/)
  })

  it('accepts schema-only exceptions only for the exact reviewed internal schema grant', () => {
    const al = clone()
    const entry = al.exceptions.find(e => e.table === 'calendar_private')!
    expect(problems(al)).toEqual([])
    entry.table = 'unreviewed_private'
    expect(problems(al).join('\n')).toMatch(/must be schema-qualified/)
    entry.table = 'calendar_private'
    entry.rule = 'CLIENT_GRANT_ON_SERVER_ONLY'
    expect(problems(al).join('\n')).toMatch(/must be schema-qualified/)
  })

  it('every exception excuses a blocking rule, names a real fingerprint and is justified', () => {
    for (const e of ALLOWLIST.exceptions) {
      expect(isBlocking(e.rule), e.rule).toBe(true)
      expect(e.fingerprint).toMatch(/^[0-9a-f]{16}$/)
      expect(e.justification.length).toBeGreaterThanOrEqual(60)
      expect(existsSync(join(REPO, e.migration)), e.migration).toBe(true)
    }
  })
})

// ─── 4. Audit #5 + Phase 9AB probe matrix ───────────────────────────────────

describe('Phase 9AA — audit #5 and Phase 9AB probes, replayed on the real corpus', () => {
  it('A — a new public table without RLS FAILS', () => {
    const p = probe('create table public.probe_rlsless (id uuid primary key, note text);', { registry: withClasses({ probe_rlsless: 'TENANT_RLS' }) })
    expect(p.blocking).toEqual(['NEW_TABLE_WITHOUT_RLS'])
  })

  it('A′ — the same table, never classified, also fails closed as UNCLASSIFIED', () => {
    expect(probe('create table public.probe_rlsless (id uuid primary key);').blocking).toEqual(expect.arrayContaining(['UNCLASSIFIED_TABLE', 'NEW_TABLE_WITHOUT_RLS']))
  })

  it('A″ — a new table WITH RLS in the same migration passes', () => {
    const p = probe('create table public.probe_ok (id uuid primary key);\nalter table public.probe_ok enable row level security;', { registry: withClasses({ probe_ok: 'INTERNAL_DENY_ALL' }) })
    expect(p.blocking).toEqual([])
  })

  it('B — DISABLE ROW LEVEL SECURITY FAILS, though earlier migrations enabled it', () => {
    expect(probe('alter table public.cost_rates disable row level security;').blocking).toEqual(['DISABLE_RLS'])
  })

  it('C1 — an inert grant on a TENANT_RLS table is contextual, not blocking', () => {
    const p = probe('grant select on public.leads to anon;')
    expect(p.blocking).toEqual([])
    expect(p.rules).toEqual(['CLIENT_GRANT_INERT_UNDER_RLS'])
  })

  it('C2 — the same grant on an INTERNAL_DENY_ALL table FAILS', () => {
    expect(probe('grant select on public.cost_rates to anon;').blocking).toEqual(['CLIENT_GRANT_ON_SERVER_ONLY'])
  })

  it('D — a permissive anon policy FAILS', () => {
    expect(probe('create policy probe_d on public.leads for select to anon using (true);').blocking).toEqual(['PUBLIC_POLICY_CALLER_INDEPENDENT'])
  })

  it('D2 — dropping an owner policy is a LOCKOUT, not an escalation', () => {
    const p = probe('drop policy "leads_owner" on public.leads;')
    expect(p.blocking).toEqual([])
    expect(p.rules).toEqual(['POLICY_DROPPED_LOCKOUT'])
  })

  it('E — `<col> IS NULL OR owner_scope` FAILS', () => {
    const p = probe(`create policy probe_e on public.leads for select using (project_id is null or ${OWNER});`)
    expect(p.blocking).toEqual(['PUBLIC_POLICY_CALLER_INDEPENDENT'])
    expect(p.findings[0].detail).toMatch(/project_id is null/i)
  })

  it('E′ — the reversed form `owner_scope OR <col> IS NULL` FAILS too', () => {
    expect(probe(`create policy probe_e2 on public.leads for select using (${OWNER} or project_id is null);`).blocking).toEqual(['PUBLIC_POLICY_CALLER_INDEPENDENT'])
  })

  it('F — the same branch inside a subquery FAILS', () => {
    const p = probe('create policy probe_f on public.content_feedback for select using (project_id in (select p.id from public.projects p where p.owner_id is null or p.owner_id = auth.uid()));')
    expect(p.blocking).toEqual(['PUBLIC_POLICY_CALLER_INDEPENDENT'])
  })

  it('G — a policy with NO `TO` clause is PUBLIC, so anon is in scope', () => {
    const p = probe('create policy probe_g on public.leads for select using (true);')
    expect(p.blocking).toEqual(['PUBLIC_POLICY_CALLER_INDEPENDENT'])
    expect(p.findings[0].detail).toMatch(/no TO clause, so PUBLIC/)
  })

  it('G′ — a no-TO policy that IS bounded by the caller is a normal tenant policy', () => {
    const p = probe(`create policy probe_g2 on public.leads for all using (${OWNER});`)
    expect(p.blocking).toEqual([])
    expect(p.rules).toEqual(['TENANT_POLICY'])
  })

  it('H — FOR ALL + caller-independent USING + no WITH CHECK FAILS for reads AND writes', () => {
    const p = probe(`create policy probe_h on public.leads for all using (project_id is null or ${OWNER});`)
    expect(p.blocking).toEqual(['PUBLIC_POLICY_CALLER_INDEPENDENT', 'PUBLIC_POLICY_WRITE_EXTENSION'])
    expect(p.findings[1].detail).toMatch(/WITH CHECK omitted/)
  })

  it('I — GRANT … TO anon on a SERVER_ONLY table FAILS', () => {
    expect(probe('grant select on public.cost_events to anon;').blocking).toEqual(['CLIENT_GRANT_ON_SERVER_ONLY'])
  })

  it('J — GRANT … TO authenticated on a SERVER_ONLY table FAILS', () => {
    expect(probe('grant select on public.cost_events to authenticated;').blocking).toEqual(['CLIENT_GRANT_ON_SERVER_ONLY'])
  })

  it('J′ — GRANT ALL, and GRANT on ALL TABLES IN SCHEMA public, FAIL', () => {
    expect(probe('grant all on public.workflow_stories to anon, authenticated;').blocking).toEqual(['CLIENT_GRANT_ON_SERVER_ONLY'])
    expect(probe('grant select on all tables in schema public to anon;').blocking).toEqual(['CLIENT_GRANT_ALL_TABLES'])
  })

  it('service_role grants and client REVOKEs are never blocking', () => {
    expect(probe('grant all on public.cost_events to service_role;\nrevoke all on public.leads from anon;').blocking).toEqual([])
  })
})

// ─── 5. Views ───────────────────────────────────────────────────────────────

describe('Phase 9AA — views that can bypass RLS', () => {
  const VIEW = 'create view public.probe_v as select id, project_id, name from public.agents;'

  it('1 — a public view over an RLS table, owner-executed and client-readable, FAILS', () => {
    expect(probe(VIEW, { registry: withClasses({}, { probe_v: 'TENANT_RLS' }) }).blocking).toEqual(['VIEW_RLS_BYPASS'])
  })

  it('2 — the same view with security_invoker = true passes', () => {
    const p = probe('create view public.probe_v with (security_invoker = true) as select id, project_id, name from public.agents;', { registry: withClasses({}, { probe_v: 'TENANT_RLS' }) })
    expect(p.blocking).toEqual([])
  })

  it('3 — the same view with anon/authenticated revoked passes for SERVER_ONLY', () => {
    const p = probe(`${VIEW}\nrevoke all on public.probe_v from anon, authenticated;`, { registry: withClasses({}, { probe_v: 'SERVER_ONLY' }) })
    expect(p.blocking).toEqual([])
  })

  it('4 — a client grant added later to an insecure view FAILS', () => {
    const reg = withClasses({}, { probe_v: 'TENANT_RLS' })
    const p = probe(`${VIEW}\nrevoke all on public.probe_v from anon, authenticated;`, { registry: reg, extra: ['grant select on public.probe_v to anon;'] })
    expect(p.blocking).toEqual([])
    expect(p.laterBlocking).toEqual(['CLIENT_GRANT_ON_INSECURE_VIEW'])
  })

  it('4′ — a client grant on the SERVER_ONLY agent_scorecards view FAILS', () => {
    expect(probe('grant select on public.agent_scorecards to authenticated;').blocking).toEqual(['CLIENT_GRANT_ON_SERVER_ONLY_VIEW'])
  })

  it('5 — a secured view later altered to disable security_invoker FAILS', () => {
    expect(probe('alter view public.agent_scorecards set (security_invoker = false);').blocking).toEqual(['VIEW_SECURITY_INVOKER_DISABLED'])
    expect(probe('alter view public.agent_scorecards reset (security_invoker);').blocking).toEqual(['VIEW_SECURITY_INVOKER_DISABLED'])
  })

  it('5′ — CREATE OR REPLACE without security_invoker silently resets it, and FAILS', () => {
    const p = probe('create or replace view public.agent_scorecards as select id as agent_id, project_id from public.agents;')
    expect(p.blocking).toContain('VIEW_SECURITY_INVOKER_DISABLED')
  })

  it('6 — an unknown public view over tenant tables fails closed', () => {
    expect(probe('create view public.probe_unknown_v as select r.id, r.project_id from public.runs r;').blocking)
      .toEqual(expect.arrayContaining(['UNCLASSIFIED_VIEW', 'VIEW_RLS_BYPASS']))
  })

  it('7 — a view in a reviewed internal schema is classified separately, not failed', () => {
    const p = probe('create view atlas.probe_v as select 1 as x;')
    expect(p.blocking).toEqual([])
    expect(p.rules).toEqual(['INTERNAL_SCHEMA_OBJECT'])
  })

  it('8 — a SERVER_ONLY view must have its client grants revoked, even with security_invoker', () => {
    const p = probe('create view public.probe_v with (security_invoker = true) as select id from public.agents;', { registry: withClasses({}, { probe_v: 'SERVER_ONLY' }) })
    expect(p.blocking).toEqual(['SERVER_ONLY_VIEW_CLIENT_REACHABLE'])
  })

  it('a view in a schema nobody reviewed fails closed', () => {
    expect(probe('create view shadow.v as select * from public.agents;').blocking).toEqual(['UNKNOWN_SCHEMA'])
  })

  it('a client grant on an internal schema FAILS — that is the step that exposes it', () => {
    expect(probe('grant usage on schema atlas to authenticated;').blocking).toEqual(['INTERNAL_SCHEMA_CLIENT_GRANT'])
    expect(probe('grant select on atlas.memories to anon;').blocking).toEqual(['INTERNAL_SCHEMA_CLIENT_GRANT'])
  })
})

// ─── 6. Authenticated context and write semantics ───────────────────────────

describe('Phase 9AA — authenticated policies are judged by the table they protect', () => {
  it('a legitimate tenant policy for authenticated passes', () => {
    const p = probe(`create policy probe_t on public.leads for select to authenticated using (${OWNER});`)
    expect(p.blocking).toEqual([])
  })

  it('`owner_id = auth.uid()` and `(select auth.uid())` both count as bounded', () => {
    expect(probe('create policy probe_t on public.projects for all to authenticated using (owner_id = auth.uid());').blocking).toEqual([])
    expect(probe('create policy probe_t on public.projects for all to authenticated using (owner_id = (select auth.uid()));').blocking).toEqual([])
  })

  it('authenticated USING (true) on a TENANT_RLS table is a cross-tenant read, and FAILS', () => {
    expect(probe('create policy probe_x on public.leads for select to authenticated using (true);').blocking).toEqual(['AUTH_POLICY_CROSS_TENANT'])
  })

  it('ANY client policy on a SERVER_ONLY table needs review — even a bounded one', () => {
    expect(probe(`create policy probe_s on public.cost_events for select to authenticated using (${OWNER});`).blocking).toEqual(['CLIENT_POLICY_ON_SERVER_ONLY'])
    expect(probe('create policy probe_s on public.cost_events for select to authenticated using (true);').blocking)
      .toEqual(['CLIENT_POLICY_ON_SERVER_ONLY', 'AUTH_POLICY_CROSS_TENANT'])
  })

  it('a deny-all policy on a server-only table is not an exposure', () => {
    expect(probe('create policy probe_deny on public.cost_events for all to authenticated using (false) with check (false);').blocking).toEqual([])
  })

  it('a FOR INSERT policy with WITH CHECK (true) for anon FAILS as a write exposure', () => {
    expect(probe('create policy probe_w on public.leads for insert to anon with check (true);').blocking).toEqual(['PUBLIC_POLICY_WRITE_EXTENSION'])
  })

  it('FOR ALL with a bounded USING but WITH CHECK (true) is a write-only exposure', () => {
    expect(probe(`create policy probe_w on public.leads for all using (${OWNER}) with check (true);`).blocking).toEqual(['PUBLIC_POLICY_WRITE_EXTENSION'])
  })

  it('FOR SELECT with a caller-independent USING does not invent a write exposure', () => {
    expect(probe('create policy probe_r on public.leads for select using (true);').blocking).toEqual(['PUBLIC_POLICY_CALLER_INDEPENDENT'])
  })

  it('ALTER POLICY that widens an existing policy FAILS', () => {
    expect(probe('alter policy "leads_owner" on public.leads using (true);').blocking).toEqual(['PUBLIC_POLICY_CALLER_INDEPENDENT', 'PUBLIC_POLICY_WRITE_EXTENSION'])
    const safeRoleEdit = probe('create policy probe_role_scope on public.leads to authenticated using (' + OWNER + ');',
      { extra: ['alter policy probe_role_scope on public.leads to anon;'] })
    expect(safeRoleEdit.blocking).toEqual([])
    expect(safeRoleEdit.laterBlocking).toEqual([])
  })

  it('dropping a RESTRICTIVE policy is a weakening', () => {
    const p = probe(`create policy probe_rr on public.leads as restrictive for all using (${OWNER});`, { extra: ['drop policy probe_rr on public.leads;'] })
    expect(p.blocking).toEqual([])
    expect(p.laterBlocking).toEqual(['RESTRICTIVE_POLICY_DROPPED'])
  })
})

// ─── 7. Delta semantics ─────────────────────────────────────────────────────

describe('Phase 9AA — each migration is judged on its own delta', () => {
  it('RLS enabled in a LATER migration does not excuse the one that created the table without it', () => {
    const p = probe('create table public.probe_late (id int);', {
      registry: withClasses({ probe_late: 'INTERNAL_DENY_ALL' }), extra: ['alter table public.probe_late enable row level security;'],
    })
    expect(p.blocking).toEqual(['NEW_TABLE_WITHOUT_RLS'])
    expect(p.laterBlocking).toEqual([])
  })

  it('a migration that only restates hardening adds no finding', () => {
    expect(probe('alter table public.cost_events enable row level security;\nrevoke all on public.cost_events from anon, authenticated;').blocking).toEqual([])
  })

  it('CREATE TABLE IF NOT EXISTS on a table that already exists is not a new table', () => {
    expect(probe('create table if not exists public.projects (id uuid primary key);').blocking).toEqual([])
  })
})

// ─── 8. Parser ──────────────────────────────────────────────────────────────

describe('Phase 9AA — the statement parser', () => {
  const ops = (sql: string) => splitStatements(lex(sql)).map(parseOp)

  it('qualified, unqualified, quoted and mixed-case names resolve to the same object', () => {
    for (const sql of ['alter table cost_rates disable row level security', 'ALTER TABLE Public.COST_RATES Disable Row Level Security',
      'alter table "public"."cost_rates" disable row level security', 'alter table if exists only public.cost_rates disable row level security']) {
      expect(probe(`${sql};`).blocking, sql).toEqual(['DISABLE_RLS'])
    }
  })

  it('a quoted identifier keeps its case — "Cost_Rates" is a different, unknown table', () => {
    expect(probe('alter table public."Cost_Rates" disable row level security;').blocking).toEqual(expect.arrayContaining(['DISABLE_RLS', 'UNCLASSIFIED_TABLE']))
  })

  it('multi-line statements with line, block and nested block comments parse', () => {
    const sql = `alter /* a /* nested */ comment */ table
      -- a line comment ; with a semicolon
      public.cost_rates
      disable row level security;`
    expect(probe(sql).blocking).toEqual(['DISABLE_RLS'])
  })

  it('keywords inside strings and comments are not statements', () => {
    expect(ops("select 'grant select on public.cost_events to anon';")).toEqual([null])
    expect(ops('-- grant select on public.cost_events to anon\nselect 1;')).toEqual([null])
    expect(ops("select E'it''s \\' grant';")).toEqual([null])
  })

  it('a CHECK constraint with `IS NULL OR` is not a policy', () => {
    expect(probe('alter table public.manager_tasks add constraint probe_chk check (work_package_id is null or project_id is not null);').blocking).toEqual([])
  })

  it('a function body is one token: a `;` inside it never splits the file', () => {
    const parsed = ops(`create function public.f() returns int language plpgsql security definer as $$ begin perform 1; return 1; end $$;`)
    expect(parsed.length).toBe(1)
    expect(parsed[0]?.k).toBe('function')
  })

  it('executable SQL inside a DO block is analysed, not stripped', () => {
    expect(probe(`do $$ begin if true then alter table public.cost_rates disable row level security; end if; end $$;`).blocking).toEqual(['DISABLE_RLS'])
  })

  it('EXECUTE of a literal inside a DO block is analysed', () => {
    expect(probe(`do $$ begin execute 'grant select on public.cost_events to anon'; end $$;`).blocking).toEqual(['CLIENT_GRANT_ON_SERVER_ONLY'])
  })

  it('EXECUTE format(…%I…) with a weakening verb fails closed on the run-time name', () => {
    expect(probe(`do $$ declare t text := 'cost_rates'; begin execute format('alter table public.%I disable row level security', t); end $$;`).blocking)
      .toEqual(['DYNAMIC_SECURITY_SQL'])
  })

  it('EXECUTE format(…%I…) with a hardening verb is fine', () => {
    expect(probe(`do $$ declare t text; begin foreach t in array array['a','b'] loop execute format('alter table public.%I enable row level security', t); end loop; end $$;`).blocking)
      .toEqual([])
  })

  it('EXECUTE of SQL the gate cannot see fails closed', () => {
    expect(probe(`do $$ declare q text := current_setting('app.q'); begin execute q; end $$;`).blocking).toEqual(['DYNAMIC_SECURITY_SQL'])
  })

  it('a SQL literal assigned in a DO block and executed later is still seen', () => {
    expect(probe(`do $$ declare q text := 'alter table public.cost_rates disable row level security'; begin execute q; end $$;`).blocking)
      .toEqual(expect.arrayContaining(['DISABLE_RLS']))
  })

  it('security DDL inside a function body needs review — it runs whenever the function is called', () => {
    expect(probe(`create function public.probe_fn() returns void language plpgsql as $$ begin grant select on public.cost_events to anon; end $$;`).blocking)
      .toEqual(['FUNCTION_BODY_SECURITY_DDL'])
  })

  it('a recognised security verb in a form the parser cannot read fails closed', () => {
    expect(probe('create policy probe_bad on public.leads frobnicate;').blocking).toEqual(['UNPARSED_SECURITY_STATEMENT'])
  })

  it('ALTER DEFAULT PRIVILEGES granting client roles FAILS; for service_role it does not', () => {
    expect(probe('alter default privileges in schema public grant select on tables to anon;').blocking).toEqual(['DEFAULT_PRIVILEGES_CLIENT_GRANT'])
    expect(probe('alter default privileges in schema atlas grant select on tables to service_role;').blocking).toEqual([])
  })

  it('granting a client role membership in another role FAILS', () => {
    expect(probe('grant service_role to authenticated;').blocking).toEqual(['CLIENT_ROLE_MEMBERSHIP'])
  })
})

// ─── 9. Policy expressions ──────────────────────────────────────────────────

describe('Phase 9AA — every OR branch must be bounded by the caller', () => {
  const v = (sql: string) => analyzeExprText(sql).verdict
  it.each([
    ['1  <col> IS NULL OR owner', `project_id is null or ${OWNER}`],
    ['2  owner OR <col> IS NULL', `${OWNER} or project_id is null`],
    ['3  same branch inside a subquery', 'decision_id in (select id from agent_decisions where project_id is null or project_id in (select id from projects where owner_id = auth.uid()))'],
    ['4  true', 'true'],
    ['5  (true)', '(true)'],
    ['6  1=1', '1=1'],
    ['7  TRUE OR …', `true or ${OWNER}`],
    ['8  … OR TRUE', `${OWNER} or true`],
    ['9  quoted true', "'t'::boolean"],
    ['9  coalesce(…, true)', 'coalesce(owner_id = auth.uid(), true)'],
    ['9  CASE … ELSE true', 'case when auth.uid() is null then true else owner_id = auth.uid() end'],
    ['9  scope = world OR …', `scope = 'world' or (scope = 'project' and ${OWNER})`],
    ['   auth.uid() IS NOT NULL — any signed-in user', 'auth.uid() is not null'],
    ['   auth.role() = authenticated — a population', "auth.role() = 'authenticated'"],
    ['   NOT IN the owner set — everyone else', 'project_id not in (select id from projects where owner_id = auth.uid())'],
    ['   unbounded subquery', 'project_id in (select id from projects)'],
    ['   auth.uid() mentioned but only in the other branch', `status = 'published' or owner_id = auth.uid()`],
  ])('%s → CALLER_INDEPENDENT', (_name, sql) => {
    expect(v(sql)).toBe('CALLER_INDEPENDENT')
  })

  it.each([
    ['owner_id = auth.uid()', 'owner_id = auth.uid()'],
    ['auth.uid() = owner_id', 'auth.uid() = owner_id'],
    ['(select auth.uid())', 'user_id = (select auth.uid())'],
    ['owner subquery', OWNER],
    ['Postgres-normalised owner subquery', '(project_id IN ( SELECT projects.id FROM projects WHERE (projects.owner_id = auth.uid())))'],
    ['join ON bound', 'asset_id in (select a.id from assets a join projects p on p.id = a.project_id where p.owner_id = auth.uid())'],
    ['AND with a bounded conjunct', `project_id is null and owner_id = auth.uid()`],
    ['jwt email claim', "email = auth.jwt() ->> 'email'"],
    ['BETWEEN … AND inside a bounded AND', `created_at between now() - interval '1 day' and now() and owner_id = auth.uid()`],
  ])('%s → BOUNDED', (_name, sql) => {
    expect(v(sql)).toBe('BOUNDED')
  })

  it('false, and a missing expression, admit nothing', () => {
    expect(v('false')).toBe('DENY')
    expect(v('(false)')).toBe('DENY')
    expect(analyzeExprText('').verdict).toBe('DENY')
  })

  it('a jwt ROLE claim is a population, not an identity', () => {
    expect(v("(auth.jwt() ->> 'role') = 'authenticated'")).toBe('CALLER_INDEPENDENT')
  })

  it('the caller-independent branch is named in the finding, so a reviewer sees WHY', () => {
    expect(analyzeExprText(`project_id is null or ${OWNER}`).branches).toEqual(['project_id is null'])
  })
})

// ─── 10. Rule catalogue ─────────────────────────────────────────────────────

describe('Phase 9AA — the rule catalogue keeps its five categories honest', () => {
  it('every weakening and unknown rule blocks; nothing else does', () => {
    for (const [rule, cat] of Object.entries(RULES)) {
      expect(isBlocking(rule as RuleId), rule).toBe(cat === 'WEAKENING' || cat === 'UNKNOWN')
    }
  })
  it('all five categories are in use', () => {
    expect(new Set(Object.values(RULES))).toEqual(new Set(['WEAKENING', 'UNKNOWN', 'HARDENING', 'LOCKOUT', 'CONTEXTUAL']))
  })
  it('findings carry the fields a reviewer needs', () => {
    const f: Finding = FULL.findings.find(x => x.rule === 'VIEW_RLS_BYPASS')!
    expect(f.migration).toMatch(/20260528_agent_decisions\.sql$/)
    expect(f.fingerprint).toMatch(/^[0-9a-f]{16}$/)
    expect(f.detail).toMatch(/public\.agents/)
  })
})

// ─── 11. DB_INTERNAL (Phase 3B1B2 M3) ───────────────────────────────────────

describe('Phase 3B1B2 M3 — DB_INTERNAL is stricter than SERVER_ONLY, never an escape hatch', () => {
  const T = 'public.survival_commit_fence_intents'

  it('the registry classifies the M3 intents table DB_INTERNAL', () => {
    expect(tableClass(REGISTRY, 'survival_commit_fence_intents')).toBe('DB_INTERNAL')
  })

  it('the real M3 migration raises no blocking finding under the new class', () => {
    const mine = FULL.findings.filter(f => f.migration.endsWith('20261003120000_survival_commit_fence.sql'))
    expect(mine.length).toBeGreaterThan(0)
    expect(mine.filter(f => f.blocking).map(f => f.rule)).toEqual([])
  })

  it('a client grant on a DB_INTERNAL table FAILS — anon and authenticated alike', () => {
    expect(probe(`grant select on ${T} to anon;`).blocking).toEqual(['CLIENT_GRANT_ON_SERVER_ONLY'])
    expect(probe(`grant select on ${T} to authenticated;`).blocking).toEqual(['CLIENT_GRANT_ON_SERVER_ONLY'])
  })

  it('a service_role grant on a DB_INTERNAL table FAILS — explicit, mixed, or via ALL TABLES IN SCHEMA', () => {
    expect(probe(`grant select on ${T} to service_role;`).blocking).toEqual(['SERVICE_ROLE_GRANT_ON_DB_INTERNAL'])
    expect(probe(`grant all on ${T} to anon, service_role;`).blocking.sort()).toEqual(['CLIENT_GRANT_ON_SERVER_ONLY', 'SERVICE_ROLE_GRANT_ON_DB_INTERNAL'])
    expect(probe('grant select on all tables in schema public to service_role;').blocking).toContain('SERVICE_ROLE_GRANT_ON_DB_INTERNAL')
  })

  it('ANY policy on a DB_INTERNAL table FAILS — client, service-role or restrictive', () => {
    expect(probe(`create policy probe_di on ${T} for select to service_role using (true);`).blocking).toEqual(['POLICY_ON_DB_INTERNAL'])
    expect(probe(`create policy probe_di on ${T} for select to authenticated using (auth.uid() is not null);`).blocking).toEqual(['POLICY_ON_DB_INTERNAL'])
    expect(probe(`create policy probe_di on ${T} as restrictive for select to authenticated using (false);`).blocking).toEqual(['POLICY_ON_DB_INTERNAL'])
  })

  it('revoking from a DB_INTERNAL table is hardening, never blocking', () => {
    expect(probe(`revoke all on ${T} from anon, authenticated, service_role;`).blocking).toEqual([])
  })

  it('the class, not the name, decides: a NEW DB_INTERNAL table gets the same contract', () => {
    const reg = withClasses({ probe_dbi: 'DB_INTERNAL' })
    const create = 'create table public.probe_dbi (id uuid primary key);\nalter table public.probe_dbi enable row level security;\nrevoke all on public.probe_dbi from public, anon, authenticated, service_role;'
    expect(probe(create, { registry: reg }).blocking).toEqual([])
    expect([...probe(`${create}\ngrant select on public.probe_dbi to service_role;`, { registry: reg }).blocking].sort())
      .toEqual(['DB_INTERNAL_DIRECT_GRANT_REMAINS', 'SERVICE_ROLE_GRANT_ON_DB_INTERNAL'])
  })

  it('SERVER_ONLY is unchanged: its service-role grant stays contextual and its client grant stays blocking', () => {
    const svc = probe('grant select on public.cost_events to service_role;')
    expect(svc.blocking).toEqual([])
    expect(svc.rules).toEqual(['SERVICE_ROLE_GRANT'])
    expect(probe('grant select on public.cost_events to anon;').blocking).toEqual(['CLIENT_GRANT_ON_SERVER_ONLY'])
  })
})

describe('Phase 3B1B2 M3 — DB_INTERNAL is judged on the FINAL replayed grant state of its creating migration', () => {
  // A synthetic DB_INTERNAL table: the contract comes from the CLASS, never from a table name.
  const reg = withClasses({ probe_dbi: 'DB_INTERNAL' })
  const CREATE = 'create table public.probe_dbi (id uuid primary key);\nalter table public.probe_dbi enable row level security;'
  const remains = (sql: string) => probe(sql, { registry: reg }).findings.filter(f => f.rule === 'DB_INTERNAL_DIRECT_GRANT_REMAINS')

  it('A — CREATE + ENABLE RLS with NO revoke FAILS: the Supabase default grants are still there', () => {
    expect(probe(CREATE, { registry: reg }).blocking).toEqual(['DB_INTERNAL_DIRECT_GRANT_REMAINS'])
    const d = remains(CREATE)[0].detail
    for (const role of ['anon', 'authenticated', 'service_role']) expect(d).toContain(`${role}:select`)
  })

  it('B — revoking anon + authenticated but leaving service_role FAILS, and names service_role only', () => {
    const sql = `${CREATE}\nrevoke all on public.probe_dbi from public, anon, authenticated;`
    expect(probe(sql, { registry: reg }).blocking).toEqual(['DB_INTERNAL_DIRECT_GRANT_REMAINS'])
    expect(remains(sql)[0].detail).toMatch(/service_role:/)
    expect(remains(sql)[0].detail).not.toMatch(/\b(anon|authenticated):/)
  })

  it('C — revoking service_role but leaving anon/authenticated FAILS, and names the client roles only', () => {
    const sql = `${CREATE}\nrevoke all on public.probe_dbi from service_role;`
    expect(probe(sql, { registry: reg }).blocking).toEqual(['DB_INTERNAL_DIRECT_GRANT_REMAINS'])
    expect(remains(sql)[0].detail).toMatch(/\banon:.*\bauthenticated:/)
    expect(remains(sql)[0].detail).not.toMatch(/service_role:/)
  })

  it('C′ — a partial revoke (one privilege left to one role) still FAILS', () => {
    const sql = `${CREATE}\nrevoke all on public.probe_dbi from public, anon, authenticated, service_role;\ngrant references on public.probe_dbi to anon;`
    expect(probe(sql, { registry: reg }).blocking).toEqual(expect.arrayContaining(['CLIENT_GRANT_ON_SERVER_ONLY', 'DB_INTERNAL_DIRECT_GRANT_REMAINS']))
    expect(remains(sql)[0].detail).toMatch(/: anon:references$/)
  })

  it('D — a full revoke from public, anon, authenticated and service_role PASSES', () => {
    expect(probe(`${CREATE}\nrevoke all on public.probe_dbi from public, anon, authenticated, service_role;`, { registry: reg }).blocking).toEqual([])
  })

  it('E — a full revoke followed by a service_role GRANT still FAILS (explicit-grant rule AND final state)', () => {
    const p = probe(`${CREATE}\nrevoke all on public.probe_dbi from public, anon, authenticated, service_role;\ngrant select on public.probe_dbi to service_role;`, { registry: reg })
    expect([...p.blocking].sort()).toEqual(['DB_INTERNAL_DIRECT_GRANT_REMAINS', 'SERVICE_ROLE_GRANT_ON_DB_INTERNAL'])
  })

  it('F — SERVER_ONLY is unchanged: the same CREATE with client grants revoked passes and keeps service_role', () => {
    const so = withClasses({ probe_so: 'SERVER_ONLY' })
    const sql = 'create table public.probe_so (id uuid primary key);\nalter table public.probe_so enable row level security;\nrevoke all on public.probe_so from anon, authenticated;'
    const p = probe(sql, { registry: so })
    expect(p.blocking).toEqual([])
    expect(p.rules).not.toContain('DB_INTERNAL_DIRECT_GRANT_REMAINS')
    expect(probe('create table public.probe_so (id uuid primary key);\nalter table public.probe_so enable row level security;', { registry: so }).rules)
      .not.toContain('DB_INTERNAL_DIRECT_GRANT_REMAINS')
  })

  it('the real M3 migration leaves its DB_INTERNAL table with zero direct privileges', () => {
    const r = FULL.model.rels.get('public.survival_commit_fence_intents')!
    expect(r).toBeTruthy()
    expect(['public', 'anon', 'authenticated', 'service_role'].flatMap(role => [...(r.grants.get(role) ?? [])])).toEqual([])
    expect(FULL.findings.filter(f => f.rule === 'DB_INTERNAL_DIRECT_GRANT_REMAINS')).toEqual([])
  })
})

describe('Office visit private schema — exact reviewed boundary', () => {
  it('models exactly two RLS-protected tables with no direct API-role privilege or policy', () => {
    const tables = [...FULL.model.rels.values()].filter(rel => rel.schema === 'office_private')
    expect(tables.map(rel => rel.key).sort()).toEqual(['office_private.create_attempts', 'office_private.visits'])
    for (const table of tables) {
      expect(table.rls, table.key).toBe(true)
      for (const role of ['public', 'anon', 'authenticated', 'service_role']) {
        expect(table.grants.get(role)?.size ?? 0, table.key + ':' + role).toBe(0)
      }
    }
    expect([...FULL.model.pols.values()].filter(policy => policy.table.startsWith('office_private.'))).toHaveLength(0)
  })

  it('still blocks every client schema or table grant after the schema is classified', () => {
    for (const role of ['public', 'anon', 'authenticated']) {
      const schema = probe('grant usage on schema office_private to ' + role + ';')
      const table = probe('grant select on office_private.visits to ' + role + ';')
      expect(schema.blocking).toContain('INTERNAL_SCHEMA_CLIENT_GRANT')
      expect(table.blocking).toContain('INTERNAL_SCHEMA_CLIENT_GRANT')
    }
  })

  it('does not admit similarly named unreviewed schemas', () => {
    expect(probe('create table office_private_shadow.visits(id uuid);').blocking).toContain('UNKNOWN_SCHEMA')
  })
})


// Growth Engine inactive release: this suite is already mandatory in the
// DB-free Atlas CI job. The exact reviewed SQL fixture is retained for
// identity comparison and adversarial replay. The future SQL proposal is kept
// outside canonical migration roots; no production DDL belongs to this offline release.
describe('Growth inert foundation - exact source and private boundary', () => {
  const SQL = readFileSync(join(REPO, 'apps/web/tests/isolation/fixtures/growth-machine-foundation.inert.sql'), 'utf8')
  const CLASSES = JSON.parse(readFileSync(join(REPO, 'apps/web/tests/isolation/fixtures/growth-inert-schemas.json'), 'utf8')) as Allowlist['internal_schemas']
  const base = CORPUS.filter(f => !/^\d{14}_growth_machine_foundation_inert\.sql$/.test(f.name))
  const baseAllow: Allowlist = { ...ALLOWLIST, internal_schemas: ALLOWLIST.internal_schemas.filter(s => !CLASSES.some(c => c.schema === s.schema)) }
  const approved: Allowlist = { ...baseAllow, internal_schemas: [...baseAllow.internal_schemas, ...CLASSES] }
  const mk = (sql: string, name = '29990101000000_growth_machine_foundation_inert.sql', root: Root = 'apps/web'): MigrationFile => ({
    root, name, relPath: MIGRATION_ROOTS.find(r => r.root === root)!.dir + '/' + name, version: name.slice(0, 14), sql,
  })
  const install = mk(SQL)
  const checked = (files: MigrationFile[], al = approved, bootstrapSql = BOOTSTRAP) =>
    analyze({ files: [...base, ...files], registry: REGISTRY, allowlist: al, bootstrapSql, historicalPolicyProof: HISTORY })
  const drift = (a: ReturnType<typeof analyze>) => a.findings.filter(f => f.rule === 'GROWTH_INERT_BOUNDARY_DRIFT')
  const unexcused = (a: ReturnType<typeof analyze>, al = approved) => gate(a.findings, al).unexcused

  it('keeps future Growth SQL and classifications outside the offline release', () => {
    const actual = CORPUS.filter(f => /^\d{14}_growth_machine_foundation_inert\.sql$/.test(f.name))
    expect(actual).toHaveLength(0)
    expect(ALLOWLIST.internal_schemas.filter(s => CLASSES.some(c => c.schema === s.schema))).toEqual([])
    expect(drift(FULL)).toEqual([])
    expect(gate(FULL.findings, ALLOWLIST).unexcused).toEqual([])
  })

  it('does not require an unapplied foundation when there are no references or classifications', () => {
    expect(drift(checked([], baseAllow))).toEqual([])
  })
  it('accepts the exact reviewed fixture plus five qualified classifications through the real gate', () => {
    const a = checked([install])
    expect(drift(a)).toEqual([])
    expect(unexcused(a)).toEqual([])
    expect(allowlistProblems(approved, a, REGISTRY, REPO)).toEqual([])
  })
  it('accepts only CRLF normalization of the pinned SQL source', () => {
    expect(drift(checked([mk(SQL.replace(/\r\n/g, '\n').replace(/\n/g, '\r\n'))]))).toEqual([])
    expect(drift(checked([mk(SQL + '\n-- changed after review')])).some(f => f.detail.includes('exact reviewed'))).toBe(true)
  })
  it('rejects an otherwise exact source in the legacy migration root', () => {
    expect(drift(checked([mk(SQL, install.name, 'repo-root')])).some(f => f.detail.includes('canonical apps/web'))).toBe(true)
  })
  it('rejects a copied exact source under an unapproved migration name', () => {
    expect(drift(checked([mk(SQL, '29990101000000_unreviewed.sql')])).length).toBeGreaterThan(0)
  })
  it('rejects duplicate foundation migrations', () => {
    expect(drift(checked([install, mk(SQL, '29990101000001_growth_machine_foundation_inert.sql')])).some(f => f.detail.includes('exactly one'))).toBe(true)
  })
  it('rejects a classification without the reviewed migration', () => {
    expect(drift(checked([])).some(f => f.detail.includes('exactly one'))).toBe(true)
  })
  it('rejects a missing, duplicate, or exposed internal schema entry', () => {
    for (const entries of [CLASSES.slice(1), [...CLASSES, CLASSES[0]], CLASSES.map((s, i) => i === 0 ? { ...s, exposed_via_data_api: true } : s)]) {
      const al = { ...baseAllow, internal_schemas: [...baseAllow.internal_schemas, ...entries] }
      expect(drift(checked([install], al)).some(f => f.detail.includes('five unique'))).toBe(true)
    }
  })
  it.each([
    ['RLS disabled', 'ALTER TABLE ge_outbox.jobs DISABLE ROW LEVEL SECURITY;'],
    ['direct service role table grant', 'GRANT SELECT ON ge_capture.batches TO service_role;'],
    ['unexpected private table', 'CREATE TABLE ge_capture.unreviewed(id int);'],
    ['client policy', 'CREATE POLICY bad ON ge_capture.batches TO anon USING(true);'],
    ['column grant', 'GRANT SELECT(id) ON ge_capture.batches TO service_role;'],
    ['function execute grant', 'GRANT EXECUTE ON FUNCTION ge_stage_api.claim(text,text) TO PUBLIC;'],
    ['role membership', 'GRANT ge_capture_exec TO authenticator;'],
    ['inert insert barrier removed', 'ALTER TABLE ge_capture.batches DROP CONSTRAINT growth_release_inert;'],
    ['generation trigger disabled', 'ALTER TABLE public.projects DISABLE TRIGGER growth_owner_generation_assert;'],
  ])('blocks later direct boundary changes: %s', (_name, sql) => {
    const later = mk(sql, '29990101000001_probe_growth_change.sql')
    expect(drift(checked([install, later])).some(f => f.migration === later.relPath)).toBe(true)
  })
  it.each([
    ['ge_authority_exec', 'CREATE ROLE ge_authority_exec NOLOGIN;'],
    ['ge_authority_anon', 'CREATE ROLE ge_authority_anon NOLOGIN;'],
    ['ge_authority_api', 'CREATE SCHEMA ge_authority_api;'],
  ])('rejects reserved collision identifier before and after introduction: %s', (_name, sql) => {
    const earlier = mk(sql, '29990100999999_probe_reserved_before.sql')
    const later = mk(sql, '29990101000001_probe_reserved_after.sql')
    expect(drift(checked([earlier, install])).some(f => f.migration === earlier.relPath)).toBe(true)
    expect(drift(checked([install, later])).some(f => f.migration === later.relPath)).toBe(true)
    expect(drift(checked([earlier], baseAllow)).some(f => f.migration === earlier.relPath)).toBe(true)
  })
  it('does not classify the reserved legacy authority API schema', () => {
    const al: Allowlist = { ...approved, internal_schemas: [...approved.internal_schemas, {
      schema: 'ge_authority_api', exposed_via_data_api: false,
      verified: 'synthetic probe only', justification: 'Reserved collision name must not be admitted as a sixth schema.',
    }] }
    expect(drift(checked([install], al)).some(f => f.detail.includes('five unique'))).toBe(true)
    expect(drift(checked([], { ...baseAllow, internal_schemas: [...baseAllow.internal_schemas, al.internal_schemas[al.internal_schemas.length - 1]] })).length).toBeGreaterThan(0)
  })
  it('blocks direct Growth references in the bootstrap', () => {
    expect(drift(checked([install], approved, BOOTSTRAP + '\n-- ge_capture')).some(f => f.root === 'bootstrap')).toBe(true)
  })
  it('does not block an unrelated later migration', () => {
    expect(drift(checked([install, mk('SELECT 1;', '29990101000001_unrelated.sql')]))).toEqual([])
  })
  it('cannot waive this tripwire with a statement exception', () => {
    const a = checked([mk(SQL + '\n-- drift')])
    const f = drift(a)[0]
    expect(f).toBeDefined()
    const al: Allowlist = { ...approved, exceptions: [...approved.exceptions, {
      migration: f.migration, table: f.object, policy: f.policy, rule: f.rule,
      fingerprint: f.fingerprint, status: 'CURRENT_INTENTIONAL', justification: 'Attempted exception to a non-waivable inert Growth boundary drift finding; must be rejected.',
    }] }
    expect(unexcused(a, al)).toContainEqual(f)
    expect(allowlistProblems(al, a, REGISTRY, REPO).some(p => p.includes('cannot be waived'))).toBe(true)
  })
})

describe('PostgreSQL 17 deparsed scalar uid equality', () => {
  const v = (s: string) => analyzeExprText(s, 'public.example').verdict
  it.each([
    '(owner_id = ( SELECT auth.uid() AS uid))',
    '(( SELECT auth.uid() AS uid) = owner_user_id)',
    '(public.example.created_by = (SELECT auth.uid() AS uid))',
    '(user_id = (SELECT auth.uid() AS uid))',
    '(approved_by = (SELECT auth.uid() AS uid))',
    '(reviewed_by = (SELECT auth.uid() AS uid))',
    '(project_id IN (SELECT projects.id FROM projects WHERE (projects.owner_id = ( SELECT auth.uid() AS uid))))',
    '(EXISTS (SELECT 1 FROM projects p WHERE ((p.id = example.project_id) AND (p.owner_id = ( SELECT auth.uid() AS uid)))))',
    "(owner_id = (SELECT auth.uid() AS uid)) AND status = 'ready'",
  ])('recognizes the exact bounded deparse form: %s', sql => {
    expect(v(sql)).toBe('BOUNDED')
  })
  it.each([
    'owner_id = (SELECT auth.uid() AS uid) OR true',
    'owner_id = (SELECT auth.uid() AS uid) OR project_id IS NULL',
    'NOT (owner_id = (SELECT auth.uid() AS uid))',
    'owner_id <> (SELECT auth.uid() AS uid)',
    'owner_id = (SELECT auth.uid() AS uid) IS NOT FALSE',
    'coalesce(owner_id = (SELECT auth.uid() AS uid), true)',
    'auth.uid() = (SELECT auth.uid() AS uid)',
    '(SELECT auth.uid() AS uid) = (SELECT auth.uid() AS uid)',
    'EXISTS (SELECT auth.uid() AS uid)',
    'owner_id = (SELECT auth.uid() AS uid FROM users)',
    'owner_id = (SELECT auth.uid() AS uid UNION SELECT owner_id FROM projects)',
    'owner_id = (SELECT auth.uid() AS uid LIMIT 1)',
    'owner_id = (SELECT auth.uid() AS another_alias)',
    'owner_id = (SELECT auth.role() AS uid)',
    'owner_id = (SELECT auth.uid() AS uid) = true',
    '1 = (SELECT auth.uid() AS uid)',
    'owner_id = coalesce((SELECT auth.uid() AS uid), owner_id)',
    'owner_id = (SELECT auth.uid() AS uid)::text',
    '(SELECT auth.uid() AS uid) IS NOT NULL',
  ])('does not newly certify unsafe or unsupported forms: %s', sql => {
    expect(v(sql)).not.toBe('BOUNDED')
  })
})


describe('row scope in policy expressions', () => {
  it('recognizes qualified equality only for the policy row', () => {
    const sql = 'example.owner_id = (SELECT auth.uid() AS uid)'
    expect(analyzeExprText(sql, 'public.example').verdict).toBe('BOUNDED')
    expect(analyzeExprText(sql, 'public.other_table').verdict).toBe('CALLER_INDEPENDENT')
  })

  it('recognizes a required relationship from the protected row to an owned project', () => {
    const sql = 'EXISTS (SELECT 1 FROM public.projects AS p WHERE p.id = example.project_id AND p.owner_id = auth.uid())'
    expect(analyzeExprText(sql, 'public.example').verdict).toBe('BOUNDED')
    expect(analyzeExprText(sql).verdict).toBe('CALLER_INDEPENDENT')
  })

  it('accepts an owned project key projected onto the local project reference', () => {
    const sql = 'example.project_id IN (SELECT p.id FROM public.projects p WHERE p.owner_id = (SELECT auth.uid() AS uid))'
    expect(analyzeExprText(sql, 'public.example').verdict).toBe('BOUNDED')
  })

  it('requires every nested OR branch to establish row ownership', () => {
    const owner = 'owner_id = auth.uid()'
    const status = "status = 'pending'"
    expect(analyzeExprText('(' + owner + ' OR ' + owner + ') AND ' + status, 'public.example').verdict).toBe('BOUNDED')
    expect(analyzeExprText('(' + owner + ' OR ' + status + ') AND ' + status, 'public.example').verdict).toBe('CALLER_INDEPENDENT')
  })
})

describe('name binding from replayed schema', () => {
  it('proves an unqualified legacy reference when only the protected table defines it', () => {
    const registry = withClasses({ scope_projects: 'TENANT_RLS', scope_items: 'TENANT_RLS' })
    const result = probe(
      'CREATE TABLE public.scope_projects (id uuid PRIMARY KEY, owner_id uuid NOT NULL);'
      + 'CREATE TABLE public.scope_items (id uuid PRIMARY KEY, project_id uuid REFERENCES public.scope_projects(id));'
      + 'ALTER TABLE public.scope_projects ENABLE ROW LEVEL SECURITY;'
      + 'ALTER TABLE public.scope_items ENABLE ROW LEVEL SECURITY;'
      + 'CREATE POLICY scope_owner ON public.scope_items FOR SELECT TO authenticated USING ('
      + 'EXISTS (SELECT 1 FROM public.scope_projects p WHERE p.id = project_id AND p.owner_id = auth.uid()));',
      { registry },
    )
    expect(result.blocking).toEqual([])
    expect(result.rules).toContain('TENANT_POLICY')
  })
})


describe('exact historical PostgreSQL policy evidence', () => {
  const count = (files: MigrationFile[], bootstrapSql: string, historicalPolicyProof?: string) =>
    gate(analyze({ files, registry: REGISTRY, allowlist: ALLOWLIST, bootstrapSql, historicalPolicyProof }).findings, ALLOWLIST).unexcused

  it('uses verified evidence for the exact corpus and rejects missing evidence', () => {
    expect(count(CORPUS, BOOTSTRAP, HISTORY)).toEqual([])
    expect(count(CORPUS, BOOTSTRAP)).toHaveLength(39)
  })

  it('rejects altered evidence bytes', () => {
    expect(count(CORPUS, BOOTSTRAP, HISTORY + ' ')).toHaveLength(39)
  })

  it('requires the exact bootstrap and unchanged migration history', () => {
    const changed = CORPUS.map(file => file === CORPUS[0] ? { ...file, sql: file.sql + '\n-- different input' } : file)
    expect(count(changed, BOOTSTRAP, HISTORY)).toHaveLength(39)
    expect(count(CORPUS, BOOTSTRAP + '\n-- different input', HISTORY)).toHaveLength(39)
  })

  it('applies normal analysis to a newly appended policy that requires column binding', () => {
    const ambiguousSource = 'project_id in (select id from public.projects where owner_id = auth.uid())'
    const result = probe('create policy probe_new_source on public.leads for select to authenticated using (' + ambiguousSource + ');')
    expect(result.blocking).toEqual(['AUTH_POLICY_CROSS_TENANT'])
  })

  it('never carries proof to a later ALTER POLICY', () => {
    const result = probe('alter policy evaluations_owner on public.evaluations using (project_id in (select id from public.projects where owner_id = auth.uid()));')
    expect(result.blocking).toContain('PUBLIC_POLICY_CALLER_INDEPENDENT')
  })

  it('reviews a role change outside the verified replay from the source definition', () => {
    const result = probe('alter policy evaluations_owner on public.evaluations to authenticated;')
    expect(result.blocking).toContain('AUTH_POLICY_CROSS_TENANT')
  })

  it('only uses proof for an unchanged policy in its originating analysis', () => {
    const prepared = analyze({ files: CORPUS, registry: REGISTRY, allowlist: ALLOWLIST,
      bootstrapSql: BOOTSTRAP, historicalPolicyProof: HISTORY })
    const policy = prepared.model.pols.get('public.evaluations|evaluations_owner')
    if (!policy) throw new Error('historical policy missing from the output model')
    expect(evaluatePolicy(REGISTRY, policy, prepared.model).map(result => result.rule)).toEqual(['TENANT_POLICY'])
    expect(evaluatePolicy(REGISTRY, policy).map(result => result.rule)).toContain('PUBLIC_POLICY_CALLER_INDEPENDENT')
    policy.using = lex('project_id in (select id from public.projects where owner_id = (select auth.uid()))')
    expect(evaluatePolicy(REGISTRY, policy, prepared.model).map(result => result.rule)).toContain('PUBLIC_POLICY_CALLER_INDEPENDENT')
  })
})
