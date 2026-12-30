import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const route = readFileSync(new URL('../../app/(platform)/projects/[slug]/sales-preview/route.ts',import.meta.url),'utf8')
test('route is GET only, local dev opt-in, exact VIMELO project and auth-owner scope',()=>{
 assert.match(route,/export async function GET/)
 assert.doesNotMatch(route,/export async function (POST|PUT|PATCH|DELETE)/)
 assert.match(route,/NODE_ENV !== 'development'/)
 assert.match(route,/VERCEL_ENV === 'production'/)
 assert.match(route,/VIMELO_SALES_FIXTURE_ENABLED !== 'true'/)
 assert.match(route,/params\.slug !== 'vimelo'/)
 assert.match(route,/getProjectBySlug\(params\.slug\)/)
 assert.match(route,/\.eq\('owner_id', user\.id\)/)
 assert.match(route,/resolveExecutionStop\(db, \{ context: 'OPERATOR_EXECUTION', projectId: project\.id \}\)/)
 assert.doesNotMatch(route,/\.(insert|update|upsert|delete)\(/)
 assert.doesNotMatch(route,/fetch\(|sendMail|sales_initial_send|social_schedule/)
 assert.match(route,/isVimeloProject\(project\)/)
 assert.match(route,/owned\.id !== project\.id/)
 assert.match(route,/private, no-store/)
})
