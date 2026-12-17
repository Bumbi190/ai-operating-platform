import { NextResponse, type NextRequest } from 'next/server'
import { assertProjectAllowed, resolveProjectAccess } from '@/lib/auth/project-access'
import { resolvePlatformOperator } from '@/lib/auth/platform-operator'
import { readActiveBinding } from '@/lib/media/social-bindings'
import {
  getTestConfig, inspectTestCode, isTestResult, newTestState, readTestCookie, sealTestCookie,
  TEST_CALLBACK, TEST_CONSENT_ORIGIN, TEST_ORIGIN, TEST_RESULTS, TEST_TTL, testAuthorizationUrl, type TestConfig, type TestResult,
} from '@/lib/media/facebook-webhook-oauth-test'

export const dynamic = 'force-dynamic'

const STATE = '__Host-omnira-meta-webhook-test-state'
const RESULT = '__Host-omnira-meta-webhook-test-result'
const cookie = { httpOnly: true, secure: true, sameSite: 'lax' as const, path: '/' }
const headers = { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' }

function failure(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers })
}

function redirect(to: string | URL) {
  const response = NextResponse.redirect(to, 303)
  for (const [name, value] of Object.entries(headers)) response.headers.set(name, value)
  return response
}

async function gate(request: NextRequest): Promise<{ config: TestConfig; actor: string } | NextResponse> {
  const config = getTestConfig()
  if (!config || new URL(request.url).origin !== TEST_ORIGIN) return failure('unavailable', 404)
  const operator = await resolvePlatformOperator()
  if (!operator.ok) return failure('not_allowed', operator.reason === 'unauthenticated' ? 401 : 403)

  const access = await resolveProjectAccess()
  if (!access.ok) return failure('not_allowed', access.response.status)
  if (access.userId !== operator.userId || !assertProjectAllowed(config.project, access.allowedProjectIds)) {
    return failure('not_allowed', 403)
  }
  const read = await readActiveBinding(config.project, 'facebook')
  if (!read.ok) return failure('binding_unavailable', 503)
  const binding = read.binding
  if (!binding || binding.projectId !== config.project || binding.platform !== 'facebook' ||
      binding.blockedAt || binding.externalAccountId !== config.page) return failure('page_not_bound', 409)
  return { config, actor: operator.actor }
}

export async function POST(request: NextRequest) {
  if (!getTestConfig() || new URL(request.url).origin !== TEST_ORIGIN) return failure('unavailable', 404)
  if (request.headers.get('origin') !== TEST_ORIGIN) return failure('not_allowed', 403)
  const allowed = await gate(request)
  if (allowed instanceof NextResponse) return allowed
  const { config, actor } = allowed
  const state = newTestState()
  const response = redirect(testAuthorizationUrl(config, state))
  response.cookies.set(STATE, sealTestCookie(config, 'state', actor, state), { ...cookie, maxAge: TEST_TTL })
  response.cookies.set(RESULT, '', { ...cookie, maxAge: 0 })
  return response
}

function landing(result: TestResult | null) {
  const status = result ? '<p role="status" data-status="' + result + '">' + TEST_RESULTS[result] + '</p>' : ''
  return new NextResponse(
    '<!doctype html><html lang="sv"><meta charset="utf-8"><title>The Prompt · Facebook-webhooktest</title>' +
    '<main><h1>The Prompt · test av Facebook-webhook</h1>' + status +
    '<p>Om Meta visar sidvalet, fortsätt bara om den enda valda sidan är The Prompt. ' +
    'Avbryt om sidvalet inte visas eller om befintlig åtkomst till andra sidor skulle ändras.</p>' +
    '<form method="post"><button type="submit">Öppna Metas samtyckesruta</button></form></main></html>',
    { headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8',
      // A native same-origin form POST needs a non-null Origin.
      'Referrer-Policy': 'same-origin',
      // Chromium enforces form-action on the POST's 303 destination too.
      'Content-Security-Policy': `default-src 'none'; form-action 'self' ${TEST_CONSENT_ORIGIN}; base-uri 'none'; frame-ancestors 'none'`,
      'X-Content-Type-Options': 'nosniff',
    } },
  )
}

export async function GET(request: NextRequest) {
  const allowed = await gate(request)
  if (allowed instanceof NextResponse) return allowed
  const { config, actor } = allowed
  const query = new URL(request.url).searchParams

  if (!query.has('state') && !query.has('code') && !query.has('error')) {
    const savedResult = readTestCookie(config, 'result', actor, request.cookies.get(RESULT)?.value)
    const response = landing(isTestResult(savedResult) ? savedResult : null)
    if (savedResult) response.cookies.set(RESULT, '', { ...cookie, maxAge: 0 })
    return response
  }

  const signedState = readTestCookie(config, 'state', actor, request.cookies.get(STATE)?.value)
  if (!signedState || query.getAll('state').length !== 1 || signedState !== query.get('state')) {
    return failure('invalid_or_expired_state', 400)
  }
  const code = query.get('code')
  const result: TestResult = query.has('error') ? 'consent_denied'
    : query.getAll('code').length === 1 && code && code.length <= 2048
      ? await inspectTestCode(config, code) : 'unavailable'
  const response = redirect(TEST_CALLBACK)
  response.cookies.set(STATE, '', { ...cookie, maxAge: 0 })
  response.cookies.set(RESULT, sealTestCookie(config, 'result', actor, result), { ...cookie, maxAge: TEST_TTL })
  return response
}
