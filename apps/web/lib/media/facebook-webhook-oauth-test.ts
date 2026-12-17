import 'server-only'
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { isProjectId } from '@/lib/media/social-bindings'

export const TEST_CALLBACK = 'https://app.omniraos.se/api/media/social-accounts/facebook-webhook-test'
export const TEST_ORIGIN = new URL(TEST_CALLBACK).origin
export const TEST_TTL = 600
export const TEST_CONSENT_ORIGIN = 'https://www.facebook.com'
const GRAPH = 'https://graph.facebook.com/v25.0'
const requiredScopes = ['pages_manage_metadata', 'pages_show_list'] as const
const metaId = /^\d{1,32}$/
const required = new Set<string>(requiredScopes)

export const TEST_RESULTS = {
  active: 'Meta visar att The Prompt Publisher prenumererar på Facebook-sidans feed. Leveransen till Atlas testades inte.',
  missing: 'Meta visar ingen feed-prenumeration för The Prompt Publisher på Facebook-sidan.',
  consent_denied: 'Samtycket avbröts eller nekades hos Meta.',
  scope_not_exclusive: 'Testtokenen verifierades inte som exklusiv för den avsedda Facebook-sidan och användes inte för prenumerationsläsning.',
  page_unverified: 'Meta kunde inte verifiera rätt Facebook-sida för testtokenen.',
  access_denied: 'Meta nekade läsning av sidans prenumerationer även med testtokenen.',
  unavailable: 'Meta kunde inte ge ett komplett svar för kontrollen. Prenumerationen är fortfarande obekräftad.',
} as const
export type TestResult = keyof typeof TEST_RESULTS

export function isTestResult(value: unknown): value is TestResult {
  return typeof value === 'string' && Object.hasOwn(TEST_RESULTS, value)
}

export interface TestConfig {
  app: string
  secret: string
  configuration: string
  project: string
  page: string
}
export function getTestConfig(): TestConfig | null {
  if (process.env.META_WEBHOOK_TEST_ENABLED !== '1') return null
  const app = process.env.META_APP_ID?.trim()
  const configuration = process.env.META_WEBHOOK_TEST_CONFIG_ID?.trim()
  const project = process.env.META_WEBHOOK_TEST_PROJECT_ID?.trim()
  const page = process.env.META_WEBHOOK_TEST_PAGE_ID?.trim()
  const secret = process.env.META_APP_SECRET?.trim()
  if (!app || !metaId.test(app) || !configuration || !metaId.test(configuration) ||
      !isProjectId(project) || !page || !metaId.test(page) || !secret) return null
  return { app, secret, configuration, project, page }
}

function signature(config: TestConfig, purpose: 'state' | 'result', payload: string) {
  return createHmac('sha256', config.secret)
    .update(JSON.stringify(['omnira-meta-webhook-test-v1', purpose, config.app, config.configuration,
      config.project, config.page, payload]))
    .digest('base64url')
}

export function newTestState() {
  return randomBytes(32).toString('base64url')
}

export function testAuthorizationUrl(config: TestConfig, state: string) {
  const url = new URL('/v25.0/dialog/oauth', TEST_CONSENT_ORIGIN)
  url.search = new URLSearchParams({
    client_id: config.app, config_id: config.configuration,
    redirect_uri: TEST_CALLBACK, auth_type: 'rerequest', response_type: 'code', state,
  }).toString()
  return url
}

export function sealTestCookie(config: TestConfig, purpose: 'state' | 'result', actor: string, value: string) {
  const payload = Buffer.from(JSON.stringify({ actor, value, expires: Date.now() + TEST_TTL * 1000 })).toString('base64url')
  return payload + '.' + signature(config, purpose, payload)
}

export function readTestCookie(config: TestConfig, purpose: 'state' | 'result', actor: string, cookie: string | undefined) {
  if (!cookie || !/^[A-Za-z0-9_-]{1,1024}\.[A-Za-z0-9_-]{43}$/.test(cookie)) return null
  const [payload, supplied] = cookie.split('.')
  if (!timingSafeEqual(Buffer.from(signature(config, purpose, payload)), Buffer.from(supplied))) return null
  try {
    const value = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))
    if (value?.actor !== actor || typeof value.value !== 'string' || typeof value.expires !== 'number' ||
        value.expires <= Date.now()) return null
    return value.value as string
  } catch {
    return null
  }
}

function obj(v: unknown): Record<string, unknown> | null {
  return v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : null
}
function asId(v: unknown) {
  if (typeof v === 'string' && metaId.test(v)) return v
  if (typeof v === 'number' && Number.isSafeInteger(v) && v > 0) return String(v)
  return null
}
function accessToken(v: unknown) {
  return typeof v === 'string' && /^[A-Za-z0-9_.|~-]{1,4096}$/.test(v) ? v : null
}

function onlyConfiguredPage(config: TestConfig, token: Record<string, unknown> | null) {
  if (!token || token.is_valid !== true || token.type !== 'USER' || asId(token.app_id) !== config.app ||
      typeof token.expires_at !== 'number' || token.expires_at <= Date.now() / 1000 ||
      !Array.isArray(token.scopes) || !Array.isArray(token.granular_scopes)) return false
  if (!requiredScopes.every(scope => (token.scopes as unknown[]).includes(scope)) ||
      token.scopes.some(scope => typeof scope !== 'string' || (!required.has(scope) && scope !== 'public_profile'))) return false
  const granular = token.granular_scopes.map(obj)
  if (granular.some(grant => !grant || typeof grant.scope !== 'string' || !required.has(grant.scope))) return false
  return requiredScopes.every(scope => {
    const grants = granular.filter(grant => grant?.scope === scope)
    const targets = grants[0]?.target_ids
    return grants.length === 1 && Array.isArray(targets) && targets.length === 1 && asId(targets[0]) === config.page
  })
}

async function graphGet(path: string, query: Record<string, string>, signal: AbortSignal, bearer?: string) {
  const url = new URL(GRAPH + path)
  url.search = new URLSearchParams(query).toString()
  const result = await fetch(url.toString(), {
    method: 'GET', cache: 'no-store', redirect: 'error', signal,
    headers: bearer ? { Authorization: 'Bearer ' + bearer } : undefined,
  })
  return { status: result.status, ok: result.ok, body: obj(await result.json().catch(() => null)) }
}

/** Only server-to-Meta requests. Neither credentials nor payloads are persisted, logged, or returned. */
export async function inspectTestCode(config: TestConfig, code: string): Promise<TestResult> {
  const signal = AbortSignal.timeout(12_000)
  try {
    const exchanged = await graphGet('/oauth/access_token', {
      client_id: config.app, client_secret: config.secret, redirect_uri: TEST_CALLBACK, code,
    }, signal)
    const userToken = accessToken(exchanged.body?.access_token)
    if (!exchanged.ok || exchanged.body?.error || !userToken) return 'unavailable'

    const debug = await graphGet('/debug_token', { input_token: userToken }, signal, config.app + '|' + config.secret)
    if (!debug.ok || debug.body?.error || !obj(debug.body?.data)) return 'unavailable'
    if (!onlyConfiguredPage(config, obj(debug.body?.data))) return 'scope_not_exclusive'

    const bound = await graphGet('/' + config.page, { fields: 'id,access_token' }, signal, userToken)
    const pageToken = accessToken(bound.body?.access_token)
    if (!bound.ok || bound.body?.error || asId(bound.body?.id) !== config.page || !pageToken) return 'page_unverified'

    const subscriptions = await graphGet('/' + config.page + '/subscribed_apps', {}, signal, pageToken)
    const errorCode = obj(subscriptions.body?.error)?.code
    if (subscriptions.status === 401 || subscriptions.status === 403 || [10, 190, 200].includes(Number(errorCode))) return 'access_denied'
    if (!subscriptions.ok || subscriptions.body?.error || !Array.isArray(subscriptions.body?.data)) return 'unavailable'
    for (const raw of subscriptions.body.data) {
      const row = obj(raw)
      const appId = asId(row?.id)
      if (!appId) return 'unavailable'
      if (appId !== config.app) continue
      const fields = row?.subscribed_fields
      if (!Array.isArray(fields) || !fields.every(field => typeof field === 'string')) return 'unavailable'
      if (fields.includes('feed')) return 'active'
    }
    // Never report absence on a partial response. No provider-supplied URL is followed.
    return obj(subscriptions.body.paging)?.next ? 'unavailable' : 'missing'
  } catch {
    return 'unavailable'
  }
}
