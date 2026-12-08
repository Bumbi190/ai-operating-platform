import { NextRequest } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const origin = 'https://app.omniraos.se'
const callback = origin + '/api/media/social-accounts/facebook-webhook-test'
const owner = '41111111-1111-4111-8111-111111111111'
const project = '43333333-3333-4333-8333-333333333333'
const page = '1138612202672850'
const otherPage = '1138612202672851'
const app = '1574418154303023'
const cfg = '123456789012345'
const secret = 'fixture_app_secret_never_production'
const email = 'operator@omnira.test'
const reqScopes = ['pages_manage_metadata', 'pages_show_list']

let session: { id: string; email: string } | null
let owns: boolean
let bindingPage: string
let debug: Record<string, unknown>
let pageIdentity: string
let returnedFields: unknown[]
const send = vi.fn(async (input: string | URL | Request, _options?: RequestInit) => {
  const url = new URL(String(input))
  if (url.pathname.endsWith('/oauth/access_token')) return Response.json({ access_token: 'fixture_user_token' })
  if (url.pathname.endsWith('/debug_token')) return Response.json({ data: debug })
  if (url.pathname.endsWith('/' + page)) return Response.json({ id: pageIdentity, access_token: 'fixture_page_token' })
  if (url.pathname.endsWith('/' + page + '/subscribed_apps')) return Response.json({ data: returnedFields })
  throw new Error('Unplanned network call')
})

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user: session } }) } }),
}))
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({ from(table: string) {
    if (table !== 'projects') throw new Error('Unplanned database access')
    return { select: () => ({ eq: async () => ({ data: owns ? [{ id: project }] : [], error: null }) }) }
  } }),
}))
vi.mock('@/lib/media/social-bindings', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/media/social-bindings')>()),
  readActiveBinding: async (id: string, platform: string) => ({
    ok: true, binding: { projectId: id, platform, externalAccountId: bindingPage, blockedAt: null },
  }),
}))

const module = () => import('@/app/api/media/social-accounts/facebook-webhook-test/route')
const cookieHeader = (r: Response) => r.headers.get('set-cookie')?.split(';')[0] ?? ''
const withStatus = (body: string) => new RegExp('data-status="' + body + '"')
async function start(startOrigin = origin) {
  return (await module()).POST(new NextRequest(callback, { method: 'POST', headers: { origin: startOrigin } }))
}
async function consent() {
  const begun = await start()
  const auth = new URL(begun.headers.get('location') ?? '')
  return { begun, auth, cookie: cookieHeader(begun), state: auth.searchParams.get('state') ?? '' }
}
async function finish(state: string, cookie: string, query = 'code=fixture-code') {
  return (await module()).GET(new NextRequest(callback + '?' + query + '&state=' + encodeURIComponent(state), {
    headers: { cookie },
  }))
}
async function outcome(returned: Response) {
  const header = returned.headers.get('set-cookie') ?? ''
  const flash = header.match(/__Host-omnira-meta-webhook-test-result=[^;, ]+/)?.[0] ?? ''
  return (await module()).GET(new NextRequest(callback, { headers: { cookie: flash } }))
}

describe('isolated The Prompt OAuth test', () => {
  beforeEach(() => {
    session = { id: owner, email }
    owns = true
    bindingPage = page
    pageIdentity = page
    returnedFields = [{ id: app, subscribed_fields: ['feed'] }]
    debug = {
      app_id: app, type: 'USER', is_valid: true, expires_at: Math.floor(Date.now() / 1000) + 3600,
      scopes: [...reqScopes, 'public_profile'],
      granular_scopes: reqScopes.map(scope => ({ scope, target_ids: [page] })),
    }
    vi.stubEnv('PLATFORM_OPERATOR_EMAILS', email)
    vi.stubEnv('META_WEBHOOK_TEST_ENABLED', '1')
    vi.stubEnv('META_WEBHOOK_TEST_CONFIG_ID', cfg)
    vi.stubEnv('META_WEBHOOK_TEST_PROJECT_ID', project)
    vi.stubEnv('META_WEBHOOK_TEST_PAGE_ID', page)
    vi.stubEnv('META_APP_ID', app)
    vi.stubEnv('META_APP_SECRET', secret)
    send.mockClear()
    vi.stubGlobal('fetch', send)
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('is unavailable unless expressly enabled, with no external calls', async () => {
    vi.stubEnv('META_WEBHOOK_TEST_ENABLED', '')
    expect((await start()).status).toBe(404)
    expect((await (await module()).GET(new NextRequest(callback))).status).toBe(404)
    expect(send).not.toHaveBeenCalled()
  })

  it('shows the test start only to an authorized operator and pins the same callback', async () => {
    const landing = await (await module()).GET(new NextRequest(callback))
    expect(await landing.text()).toContain('The Prompt')
    expect(landing.headers.get('referrer-policy')).toBe('same-origin')
    const { begun, auth } = await consent()
    expect(begun.status).toBe(303)
    expect(begun.headers.get('referrer-policy')).toBe('no-referrer')
    expect(auth.origin).toBe('https://www.facebook.com')
    expect(landing.headers.get('content-security-policy')).toBe(
      `default-src 'none'; form-action 'self' ${auth.origin}; base-uri 'none'; frame-ancestors 'none'`,
    )
    expect(auth.searchParams.get('redirect_uri')).toBe(callback)
    expect(auth.searchParams.get('config_id')).toBe(cfg)
    expect(auth.searchParams.get('auth_type')).toBe('rerequest')
    expect(auth.searchParams.get('response_type')).toBe('code')
    expect(auth.searchParams.has('scope')).toBe(false)
    expect(begun.headers.get('set-cookie')).toMatch(/Secure.*HttpOnly|HttpOnly.*Secure/i)
    expect(send).not.toHaveBeenCalled()
  })

  it('refuses a cross-origin start or a project the operator does not own', async () => {
    expect((await start('https://other.invalid')).status).toBe(403)
    expect((await start('null')).status).toBe(403)
    owns = false
    expect((await start()).status).toBe(403)
    expect(send).not.toHaveBeenCalled()
  })

  it('refuses an authenticated non-operator and a different current page binding', async () => {
    session = { id: owner, email: 'not-an-operator@omnira.test' }
    expect((await start()).status).toBe(403)
    session = { id: owner, email }
    bindingPage = otherPage
    expect((await start()).status).toBe(409)
    expect(send).not.toHaveBeenCalled()
  })

  it('does not exchange an absent, tampered, or expired browser state', async () => {
    vi.useFakeTimers()
    const { cookie, state } = await consent()
    expect((await finish('a'.repeat(43), cookie)).status).toBe(400)
    expect((await finish(state, '')).status).toBe(400)
    vi.setSystemTime(Date.now() + 11 * 60_000)
    expect((await finish(state, cookie)).status).toBe(400)
    expect(send).not.toHaveBeenCalled()
  })

  it('rechecks the owner and currently bound page on callback', async () => {
    const { cookie, state } = await consent()
    owns = false
    expect((await finish(state, cookie)).status).toBe(403)
    owns = true
    bindingPage = otherPage
    expect((await finish(state, cookie)).status).toBe(409)
    expect(send).not.toHaveBeenCalled()
  })

  it('accepts one exact Page, reads the configured app, and clears the OAuth URL', async () => {
    const { cookie, state } = await consent()
    const r = await finish(state, cookie)
    expect(r.status).toBe(303)
    expect(r.headers.get('location')).toBe(callback)
    expect(r.headers.get('set-cookie')).toMatch(/__Host-omnira-meta-webhook-test-state=;/)
    expect(await (await outcome(r)).text()).toMatch(withStatus('active'))
    expect(send.mock.calls).toHaveLength(4)
    for (const [url, options] of send.mock.calls) {
      expect(new URL(String(url)).origin).toBe('https://graph.facebook.com')
      expect(options).toMatchObject({ method: 'GET', cache: 'no-store', redirect: 'error' })
    }
    const last = send.mock.calls.at(-1)!
    expect(new Headers(last[1]?.headers).get('authorization')).toBe('Bearer fixture_page_token')
    expect(r.headers.get('location')).not.toMatch(/fixture|code|state/)
  })

  it.each([
    { targets: [page, otherPage] },
    { targets: [otherPage] },
    { targets: [] },
    { targets: undefined },
  ])('does not derive a page token with ambiguous targets $targets', async ({ targets }) => {
    debug.granular_scopes = reqScopes.map(scope => ({ scope, target_ids: targets }))
    const { cookie, state } = await consent()
    const r = await finish(state, cookie)
    expect(await (await outcome(r)).text()).toMatch(withStatus('scope_not_exclusive'))
    expect(send).toHaveBeenCalledTimes(2)
  })

  it('rejects a token with unrelated permission or the wrong app', async () => {
    const { state, cookie } = await consent()
    debug.scopes = [...reqScopes, 'pages_manage_posts']
    expect(await (await outcome(await finish(state, cookie))).text()).toMatch(withStatus('scope_not_exclusive'))
    send.mockClear()
    debug.scopes = reqScopes
    debug.app_id = '123456789012399'
    expect(await (await outcome(await finish(state, cookie))).text()).toMatch(withStatus('scope_not_exclusive'))
    expect(send).toHaveBeenCalledTimes(2)
  })

  it('does not ask for subscriptions if the returned page identity differs', async () => {
    const { state, cookie } = await consent()
    pageIdentity = otherPage
    expect(await (await outcome(await finish(state, cookie))).text()).toMatch(withStatus('page_unverified'))
    expect(send).toHaveBeenCalledTimes(3)
  })

  it('does not exchange a code after Meta declines consent', async () => {
    const { state, cookie } = await consent()
    const r = await finish(state, cookie, 'error=access_denied&error_description=not-for-output')
    const html = await (await outcome(r)).text()
    expect(html).toMatch(withStatus('consent_denied'))
    expect(html).not.toContain('not-for-output')
    expect(send).not.toHaveBeenCalled()
  })
})
