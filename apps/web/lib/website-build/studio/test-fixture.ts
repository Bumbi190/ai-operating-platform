import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { initializeWorkerDb, testSql } from '../test-db'
import type { BuildPrincipal } from '../types'

export const sqlJson = (value: unknown) => "'" + JSON.stringify(value).replaceAll("'", "''") + "'::jsonb"
const installedOutputAllowance = new Set<string>()

export function applyStudioOutputAllowanceV2(): void {
  testSql(readFileSync(resolve(process.cwd(), 'supabase/migrations/20261015122500_atlas_builder_output_allowance_v2.sql'), 'utf8'))
  installedOutputAllowance.add(testSql('select current_database();'))
}

export function createStudioFixture({ installOutputAllowance = true } = {}) {
  const db = initializeWorkerDb()
  if (installOutputAllowance && !installedOutputAllowance.has(testSql('select current_database();'))) {
    applyStudioOutputAllowanceV2()
  }
  const ownerId = randomUUID(), foreignId = randomUUID()
  const projectId = randomUUID(), otherProjectId = randomUUID(), foreignProjectId = randomUUID()
  testSql(`insert into auth.users(id) values('${ownerId}'),('${foreignId}');
    alter table project_budgets add column if not exists daily_sek numeric,add column if not exists weekly_sek numeric,add column if not exists updated_at timestamptz default now();
    insert into projects(id,owner_id,name,slug) values
    ('${projectId}','${ownerId}','Befintligt','existing-${projectId}'),
    ('${otherProjectId}','${ownerId}','Andra projektet','other-${otherProjectId}'),
    ('${foreignProjectId}','${foreignId}','Främmande','foreign-${foreignProjectId}');`)
  const owner: BuildPrincipal = { userId: ownerId, allowedProjectIds: [projectId, otherProjectId] }
  const foreign: BuildPrincipal = { userId: foreignId, allowedProjectIds: [foreignProjectId] }
  return {
    db, owner, foreign, projectId, otherProjectId, foreignProjectId,
    countOwnedProjects: () => Number(testSql(`select count(*) from projects where owner_id='${ownerId}';`)),
    builder: async (id: string) => JSON.parse(testSql(`select jsonb_build_object('id',a.id,'projectId',a.project_id,'model',a.model,'maxTokens',a.config->'max_tokens','config',a.config,'skills',a.skill_ids) from agents a join website_build_project_settings s on s.builder_agent_id=a.id where s.project_id='${id}';`)),
    reset: () => testSql(`update runs set status='failed' where project_id in ('${projectId}','${otherProjectId}') and status in ('pending','running');`),
  }
}
