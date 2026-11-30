import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'

const root = '/proof/root'
const output = '/proof/results'
const bootstrap = 'packages/db/full_schema_run_in_supabase.sql'
const folders = ['supabase/migrations', 'apps/web/supabase/migrations']
const psql = '/usr/lib/postgresql/16/bin/psql'
const env = { PATH: '/usr/bin:/bin', LANG: 'C.UTF-8', PGHOST: '/fixture-socket', PGPORT: '5432', PGUSER: 'postgres' }
const admin = 'postgres'
const db = 'growth_historical_replay'
const manifestPath = '/proof/current-inputs.json'
const read = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
const hash = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex')
const save = (file, value) => fs.writeFileSync(path.join(output, file), JSON.stringify(value, null, 2) + '\n', { flag: 'wx' })
const manifest = read(manifestPath)
const report = {
  head: manifest.head, sourceManifestHash: hash(manifestPath), pgVersion: null,
  diagnosticCompleted: false, pass: false, releaseGo: false,
}
function call(database, args) {
  const result = spawnSync(psql, ['-X', '-q', '-d', database, '-v', 'ON_ERROR_STOP=1',
    '-v', 'VERBOSITY=verbose', ...args], { env, encoding: 'utf8', timeout: 90000, maxBuffer: 8 * 1024 * 1024 })
  if (result.error) throw result.error
  return { ok: result.status === 0, text: result.stdout.trim(), stderr: result.stderr }
}
function query(database, sql) {
  const result = call(database, ['-t', '-A', '-c', sql])
  assert(result.ok, result.stderr)
  return result.text
}
function policyKey(policy) { return JSON.stringify([policy.table, policy.policy]) }
function readPolicyCatalog() {
  return JSON.parse(query(db, 
    "SELECT coalesce(jsonb_agg(jsonb_build_object(" +
    "'table',c.relname,'policy',p.polname,'oid',p.oid,'revision',p.xmin::text,'command',p.polcmd," +
    "'permissive',p.polpermissive,'roles',p.polroles,'using',pg_get_expr(p.polqual,p.polrelid,false)," +
    "'withCheck',pg_get_expr(p.polwithcheck,p.polrelid,false)," +
    "'usingTree',p.polqual::text,'withCheckTree',p.polwithcheck::text," +
    "'columns',(SELECT coalesce(jsonb_agg(jsonb_build_object('schema',ns.nspname,'table',rc.relname,'column',a.attname) ORDER BY ns.nspname,rc.relname,a.attname),'[]') " +
      "FROM pg_depend d JOIN pg_attribute a ON a.attrelid=d.refobjid AND a.attnum=d.refobjsubid " +
      "JOIN pg_class rc ON rc.oid=a.attrelid JOIN pg_namespace ns ON ns.oid=rc.relnamespace " +
      "WHERE d.classid='pg_policy'::regclass AND d.objid=p.oid AND d.refclassid='pg_class'::regclass " +
      "AND d.refobjsubid>0 AND NOT a.attisdropped)) ORDER BY c.relname,p.polname),'[]')::text " +
    "FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid JOIN pg_namespace n ON n.oid=c.relnamespace " +
    "WHERE n.nspname='public'"))
}
function errorDetail(stderr) {
  const line = stderr.split(/\r?\n/).find(value => /\bERROR:\s/.test(value)) ?? stderr.trim().slice(0, 400)
  const code = line.match(/\bERROR:\s*([A-Z0-9]{5}):/)?.[1] ?? null
  return { code, message: line.replaceAll(root + '/', '').slice(0, 700) }
}
const version = file => path.basename(file).match(/^(\d+)_/)?.[1] ?? ''
const rootOrder = file => file.startsWith('apps/web/') ? 'apps/web' : 'repo-root'
let created = false
try {
  assert.equal(query(admin, 'SELECT inet_server_addr() IS NULL'), 't')
  report.pgVersion = query(admin, 'SHOW server_version')
  assert.match(report.pgVersion, /^17\./)
  report.cronDispatch = query(admin, 'SHOW cron.launch_active_jobs')
  assert.equal(report.cronDispatch, 'off')
  const files = folders.flatMap(folder => fs.readdirSync(root + '/' + folder)
    .filter(file => file.endsWith('.sql')).map(file => folder + '/' + file))
    .sort((a, b) => version(a).localeCompare(version(b)) || rootOrder(a).localeCompare(rootOrder(b))
      || path.basename(a).localeCompare(path.basename(b)))
  const hashes = new Map(manifest.source.map(entry => [entry.file, entry.sha256]))
  const expectedMigrations = [...hashes.keys()].filter(file => folders.some(folder => path.dirname(file) === folder) && file.endsWith('.sql'))
  assert.deepEqual([...files].sort(), expectedMigrations.sort())
  for (const file of [bootstrap, ...files]) assert.equal(hash(root + '/' + file), hashes.get(file), file)
  const targets = read('/proof/targets.json')
  const byFile = new Map()
  for (const target of targets) {
    assert(files.includes(target.file), target.file)
    const matches = byFile.get(target.file) ?? []
    matches.push(target)
    byFile.set(target.file, matches)
  }
  const dependencyMoves = [
    ['apps/web/supabase/migrations/20260520_media_tables.sql', 'apps/web/supabase/migrations/20260520_media_images.sql'],
    ['apps/web/supabase/migrations/20260829_workflow_instance_core.sql', 'apps/web/supabase/migrations/20260829_workflow_attested_evidence.sql'],
    ['apps/web/supabase/migrations/20260830_workflow_action_binding.sql', 'apps/web/supabase/migrations/20260830_action_failure_model.sql'],
  ]
  for (const [dependency, firstDependent] of dependencyMoves) {
    const position = files.indexOf(dependency)
    assert(position > files.indexOf(firstDependent) && files.indexOf(firstDependent) >= 0)
    assert.equal(version(dependency), version(firstDependent))
    files.splice(position, 1)
    files.splice(files.indexOf(firstDependent), 0, dependency)
  }
  const planPath = '/proof/replay-plan.v1.json'
  assert.equal(hash(planPath),'a149dd579fa3fddca015e24d5fc831a5602e47d72bc01e2bc677b10a19a2b1e1')
  const replayPlan = read(planPath)
  assert.equal(replayPlan.version,1)
  assert.equal(replayPlan.head,report.head)
  assert.equal(replayPlan.sourceManifestSha256,report.sourceManifestHash)
  assert.equal(replayPlan.postgresVersion,report.pgVersion)
  assert.equal(replayPlan.fixtureSha256,hash('/proof/fixture.sql'))
  assert.equal(replayPlan.pauseProbeSha256,hash('/proof/pause-probe.sql'))
  assert.equal(replayPlan.targetPoliciesSha256,hash('/proof/targets.json'))
  assert.deepEqual(replayPlan.moves,dependencyMoves)
  assert.deepEqual(replayPlan.order.map(step=>step.file),files)
  for(const step of replayPlan.order)assert.equal(step.sha256,hashes.get(step.file))
  report.replayPlanSha256 = hash(planPath)
  report.dependencyMoves = dependencyMoves
  assert.equal(byFile.size, 13)
  assert.equal(targets.length, 27)
  console.log('Inputs verified, migration files:', files.length)
  query(admin, 'CREATE DATABASE growth_historical_replay')
  created = true
  const setup = call(db, ['-f', '/proof/fixture.sql'])
  assert(setup.ok, setup.stderr)
  const initial = call(db, ['-f', root + '/' + bootstrap])
  assert(initial.ok, initial.stderr)
  report.extensions = JSON.parse(query(db,
    "SELECT coalesce(jsonb_agg(name ORDER BY name),'[]')::text FROM pg_available_extensions"))
  const migrations = []
  const observations = []
  const errors = {}
  const pauseFile = 'apps/web/supabase/migrations/20260830_execution_stop_safety.sql'
  const pauseSignature = 'public.set_project_execution_paused(uuid,boolean,text)'
  const legacySql = fs.readFileSync(root + '/supabase/migrations/20260606_killswitch_cancel.sql', 'utf8')
  const legacyBody = legacySql.match(/create or replace function public\.set_project_execution_paused\([\s\S]*?\bas \$\$([\s\S]*?)\$\$/)?.[1]
  assert(legacyBody)
  const md5 = body => createHash('md5').update(body).digest('hex')
  const knownVoid = [...new Set([md5(legacyBody), md5(legacyBody.replaceAll('\r\n', '\n'))])]
  const compatibility = [
    'do $pause_return_type$',
    "declare existing oid := to_regprocedure('" + pauseSignature + "');",
    '        result_type regtype; original_body text;',
    'begin',
    '  if existing is null then return; end if;',
    '  select prorettype, prosrc into strict result_type, original_body from pg_proc where oid=existing;',
    "  if result_type = 'pg_catalog.void'::regtype then",
    "    if md5(original_body) not in ('" + knownVoid.join("','") + "') then",
    "      raise exception 'Unexpected legacy pause function body. Review before upgrading its return type.';",
    '    end if;',
    '    drop function public.set_project_execution_paused(uuid, boolean, text) restrict;',
    "  elsif result_type <> 'pg_catalog.int4'::regtype then",
    "    raise exception 'Unexpected pause function return type. Review before upgrading.';",
    '  end if;',
    'end $pause_return_type$;',
  ].join('\n')
  const pauseAnchor = 'create or replace function public.set_project_execution_paused('
  const canonicalFile = 'apps/web/supabase/migrations/20261015041654_atlas_builder_studio_workspace.sql'
  const canonicalGitBlob = '492cc1a07841cfbc2963de5308f559e08ba94462'
  const variants = new Map([
    [pauseFile, { old: pauseAnchor, replacement: compatibility + '\n\n' + pauseAnchor }],
    ['supabase/migrations/20260529_comment_replies.sql', {
      old: ') ON CONFLICT (jobname) DO UPDATE\n  SET schedule  = EXCLUDED.schedule,\n      command   = EXCLUDED.command,\n      active    = true;',
      replacement: ");\nSELECT cron.alter_job(jobid, active := true)\nFROM cron.job WHERE jobname = 'reply-comments' AND username = current_user;",
    }],
    ['supabase/migrations/20260603_pipeline_retry.sql', {
      old: "select cron.unschedule('omnira_reset_stuck_images');",
      replacement: "select cron.unschedule(jobid) from cron.job where jobname = 'omnira_reset_stuck_images' and username = current_user;",
    }],
  ])
  const variantEvidence = []
  const bootstrapConflict = 'supabase/migrations/20260522_evaluation_memory.sql'
  const bootstrapAlignment = []
  for (const file of files) {
    const relevant = byFile.get(file)
    const before = relevant ? new Map(readPolicyCatalog().map(policy => [policyKey(policy), policy])) : null
    if (file === bootstrapConflict) {
      assert.equal(relevant?.length, 3)
      for (const target of relevant) {
        assert(/^[a-z_]+$/.test(target.table) && /^[a-z_]+$/.test(target.policy))
        assert(before.has(policyKey(target)))
        query(db, 'DROP POLICY "' + target.policy + '" ON public."' + target.table + '"')
      }
    }
    if (file.endsWith('20260830_execution_stop_safety.sql')) {
      report.pauseFunctionBefore = query(db, "SELECT pg_get_function_result('public.set_project_execution_paused(uuid,boolean,text)'::regprocedure)")
    }
    if (file.endsWith('20261031204433_human_story_exact_claim.sql')) {
      const original = fs.readFileSync(root + '/' + file, 'utf8')
      const expected = original.match(/is distinct from '([a-f0-9]{32})'/)?.[1]
      assert(expected)
      report.claimPredecessor = {
        expected, actual: query(db, "SELECT md5(prosrc) FROM pg_proc WHERE oid='public.claim_runs(integer,integer)'::regprocedure"),
      }
    }
    const variant = variants.get(file)
    let executed = root + '/' + file
    if (variant) {
      const original = fs.readFileSync(executed, 'utf8').replaceAll('\r\n', '\n')
      assert.equal(original.split(variant.old).length, 2, file)
      executed = '/proof/adjusted-' + path.basename(file)
      fs.writeFileSync(executed, original.replace(variant.old, variant.replacement), { flag: 'wx' })
    }
    if (file === canonicalFile) {
      const bytes = Buffer.from(fs.readFileSync(executed, 'utf8').replaceAll('\r\n','\n'), 'utf8')
      const blob = createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex')
      assert.equal(blob, canonicalGitBlob)
      executed = '/proof/canonical-' + path.basename(file)
      fs.writeFileSync(executed, bytes, { flag: 'wx' })
      report.verifiedGitBytes = { file, blob, originalSha256: hashes.get(file), executedSha256: hash(executed) }
    }
    const planned = replayPlan.order[migrations.length]
    assert.equal(planned.file,file)
    assert.equal(hash(executed),planned.executedSha256,file)
    const result = call(db, [...(file === pauseFile ? ['--single-transaction'] : []), '-f', executed])
    if (file === pauseFile && result.ok) {
      assert.equal(report.pauseFunctionBefore, 'void')
      const signature = "'" + pauseSignature + "'::regprocedure"
      report.pauseFunctionAfter = query(db, 'SELECT pg_get_function_result(' + signature + ')')
      assert.equal(report.pauseFunctionAfter, 'integer')
      const acl = query(db, "SELECT has_function_privilege('service_role', " + signature + ", 'EXECUTE') " +
        "AND NOT has_function_privilege('anon', " + signature + ", 'EXECUTE') " +
        "AND NOT has_function_privilege('authenticated', " + signature + ", 'EXECUTE') " +
        "AND (SELECT prosecdef AND 'search_path=\"\"'=any(proconfig) FROM pg_proc WHERE oid=" + signature + ')')
      assert.equal(acl,'t')
      const check = call(db, ['-f','/proof/pause-probe.sql'])
      assert(check.ok, check.stderr)
      report.pauseBehavior = 'pass'
      fs.copyFileSync(executed, output + '/execution-stop-safety.local.sql', fs.constants.COPYFILE_EXCL)
    }
    if (file.endsWith('20261031204433_human_story_exact_claim.sql') && result.ok) {
      assert.equal(report.claimPredecessor.actual, report.claimPredecessor.expected)
      const permissions = query(db, "SELECT " +
        "has_function_privilege('service_role','public.claim_runs(integer,integer)','EXECUTE') " +
        "AND NOT has_function_privilege('anon','public.claim_runs(integer,integer)','EXECUTE') " +
        "AND NOT has_function_privilege('authenticated','public.claim_runs(integer,integer)','EXECUTE') " +
        "AND NOT has_function_privilege('service_role','public.claim_runs_selected(integer,integer,uuid)','EXECUTE') " +
        "AND NOT has_function_privilege('anon','public.claim_runs_selected(integer,integer,uuid)','EXECUTE') " +
        "AND NOT has_function_privilege('authenticated','public.claim_runs_selected(integer,integer,uuid)','EXECUTE') " +
        "AND has_function_privilege('authenticated','public.approve_and_claim_human_story(uuid,text,text)','EXECUTE') " +
        "AND NOT has_function_privilege('anon','public.approve_and_claim_human_story(uuid,text,text)','EXECUTE') " +
        "AND NOT has_function_privilege('service_role','public.approve_and_claim_human_story(uuid,text,text)','EXECUTE')")
      assert.equal(permissions, 't')
      report.claimGuardAndPrivileges = 'pass'
    }
    if (variant) variantEvidence.push({ file, originalSha256: hashes.get(file),
      executedSha256: hash(executed), applied: result.ok })
    const error = result.ok ? null : errorDetail(result.stderr)
    migrations.push({ file, sha256: hashes.get(file), executedSha256: hash(executed), adjusted: !!variant, gitCanonicalBytes: file === canonicalFile, applied: result.ok, error })
    if (error) errors[error.code ?? 'UNKNOWN'] = (errors[error.code ?? 'UNKNOWN'] ?? 0) + 1
    if (!relevant) continue
    const after = new Map(readPolicyCatalog().map(policy => [policyKey(policy), policy]))
    for (const target of relevant) {
      const key = policyKey(target)
      const prior = before.get(key) ?? null
      const observed = after.get(key) ?? null
      const changed = !!observed && (!prior || prior.oid !== observed.oid || prior.revision !== observed.revision)
      if (file === bootstrapConflict) {
        const fields = ['command','permissive','using','withCheck']
        bootstrapAlignment.push({ table: target.table, policy: target.policy,
          sameExpression: !!observed && fields.every(field => observed[field] === prior[field])
            && JSON.stringify(observed.roles) === JSON.stringify(prior.roles),
        })
      }
      observations.push({ ...target, sha256: hashes.get(file), migrationApplied: result.ok,
        previousPolicy: prior, observedPolicy: observed, changed,
      })
    }
  }
  assert.equal(query(db, 'SHOW cron.launch_active_jobs'), 'off')
  report.cronInstalled = query(db, "SELECT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron')") === 't'
  if (report.cronInstalled) {
    report.cronJobs = Number(query(db, 'SELECT count(*) FROM cron.job'))
    report.cronJobRuns = Number(query(db, 'SELECT count(*) FROM cron.job_run_details'))
    assert.equal(report.cronJobRuns, 0)
  }
  assert.equal(query(admin, 'SHOW pg_net.database_name'), 'postgres')
  const noAdminExtension = query(admin, "SELECT NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname='pg_net')")
  assert.equal(noAdminExtension, 't')
  report.pgNetInstalled = query(db, "SELECT EXISTS (SELECT 1 FROM pg_extension WHERE extname='pg_net')") === 't'
  if (report.pgNetInstalled) {
    report.queuedHttpRequests = Number(query(db, 'SELECT count(*) FROM net.http_request_queue'))
    report.httpResponses = Number(query(db, 'SELECT count(*) FROM net._http_response'))
    assert.equal(report.queuedHttpRequests, 0)
    assert.equal(report.httpResponses, 0)
  }
  report.temporaryCorrections = variantEvidence
  report.repairedCronJobs = JSON.parse(query(db, "SELECT coalesce(jsonb_agg(jsonb_build_object('name',jobname,'active',active) ORDER BY jobname),'[]')::text FROM cron.job WHERE jobname IN ('reply-comments','omnira_pipeline_retry')"))
  const final = readPolicyCatalog()
  const applied = migrations.filter(migration => migration.applied).length
  const observed = observations.filter(row => row.migrationApplied && row.changed).length
  report.bootstrapAlignment = bootstrapAlignment
  report.total = files.length
  report.applied = applied
  report.failed = files.length - applied
  report.failureCodes = errors
  report.historicalPolicyTargets = targets.length
  report.historicalPolicyObserved = observed
  report.finalPolicies = final.length
  save('migration-ledger.json', migrations)
  save('historical-policies.json', observations)
  save('final-catalog.json', final)
  report.diagnosticCompleted = true
  report.pass = report.failed === 0 && observed === targets.length && report.pauseBehavior === 'pass' && report.claimGuardAndPrivileges === 'pass'
} catch (error) {
  report.error = error.message.slice(0, 1400)
} finally {
  if (created) {
    const cleanup = call(admin, ['-c', 'DROP DATABASE growth_historical_replay WITH (FORCE)'])
    report.databaseRemoved = cleanup.ok
    if (!cleanup.ok) report.cleanupError = errorDetail(cleanup.stderr)
    report.diagnosticCompleted &&= cleanup.ok
    report.pass &&= cleanup.ok
  }
  save('sql-receipt.json', report)
  console.log(JSON.stringify(report))
}
process.exitCode = report.diagnosticCompleted ? 0 : 1