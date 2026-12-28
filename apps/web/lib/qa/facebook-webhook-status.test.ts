import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const owner = '41111111-1111-4111-8111-111111111111'
const other = '42222222-2222-4222-8222-222222222222'
const project = '43333333-3333-4333-8333-333333333333'
const foreign = '44444444-4444-4444-8444-444444444444'
const page = '123456789012345'
const app = '123456789012346'
const otherApp = '123456789012347'
const syntheticToken = 'test-fixture-page-credential'
const operator = 'operator@omnira.test'
const edge = '/' + page + '/subscribed_apps'

let user: { id: string; email: string } | null
let rows: Record<string, Record<string, unknown>[]>
let reads: string[]
let returnedPage: string
let replies: Response[]

const json = (body: unknown, status = 200) => Response.json(body, { status })
const item = (id: string, subscribed_fields: string[]) => ({ id, name: 'Test app', subscribed_fields })

const provider = vi.fn(async (input: string | URL | Request) => {
  const url = new URL(String(input))
  if (url.pathname.endsWith('/me/accounts')) return json({ error: { code: 100 } }, 400)
  if (url.pathname.endsWith('/me')) return json({ id: returnedPage, name: 'Test page', category: 'Media' })
  if (url.pathname.endsWith(edge)) {
    const reply = replies.shift()
    if (reply) return reply
  }
  throw new Error('Unexpected mocked provider call')
})

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user } }) } }),
}))

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from(table: string) {
      reads.push(table)
      let matched = rows[table] ?? []
      const query = {
        select: () => query,
        eq(key: string, value: unknown) {
          matched = matched.filter(row => row[key] === value)
          return query
        },
        is(key: string, value: null) {
          return query.eq(key, value)
        },
        async maybeSingle() {
          return { data: matched[0] ?? null, error: matched.length > 1 ? new Error('multiple rows') : null }
        },
        then(done: (value: { data: typeof matched }) => unknown) {
          return Promise.resolve({ data: matched }).then(done)
        },
      }
      // Intentionally no INSERT, UPDATE, UPSERT, DELETE, or RPC.
      return query
    },
  }),
}))

async function run(projectId: string | null = project) {
  const { GET } = await import('@/app/api/media/social-accounts/facebook-webhook-status/route')
  const url = new URL('http://localhost/api/media/social-accounts/facebook-webhook-status')
  if (projectId !== null) url.searchParams.set('project_id', projectId)
  return GET(new Request(url))
}

describe('Facebook Page subscription status', () => {
  beforeEach(() => {
    user = { id: owner, email: operator }
    rows = {
      projects: [{ id: project, owner_id: owner }, { id: foreign, owner_id: other }],
      social_account_bindings: [{
        binding_id: '45555555-5555-4555-8555-555555555555',
        project_id: project, platform: 'facebook', credential_source: 'project_store',
        external_account_id: page, account_label: 'Test page', verification: 'provider_attested',
        verified_at: '2026-12-01T10:00:00Z', bound_at: '2026-12-01T10:00:00Z',
        bound_by: 'user:' + owner, blocked_at: null, blocked_reason: null, superseded_at: null,
      }],
      platform_tokens: [{
        project_id: project, platform: 'facebook', token_type: 'page',
        account_id: page, access_token: syntheticToken, expires_at: null, refreshed_at: null,
      }],
    }
    reads = []
    replies = []
    returnedPage = page
    provider.mockClear()
    vi.stubGlobal('fetch', provider)
    vi.stubEnv('PLATFORM_OPERATOR_EMAILS', operator)
    vi.stubEnv('META_APP_ID', app)
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  it('uses the verified Page credential for a no-cache GET and returns only the outcome', async () => {
    replies.push(json({ data: [item(app, ['feed', 'mentions'])] }))
    const result = await run()
    expect(result.status).toBe(200)
    expect(result.headers.get('cache-control')).toContain('no-store')
    expect(await result.json()).toEqual({ status: 'active' })
    const calls = provider.mock.calls as unknown as [string | URL, RequestInit][]
    expect(calls).toHaveLength(3)
    const [url, options] = calls[2]
    expect(new URL(url).origin).toBe('https://graph.facebook.com')
    expect(new URL(url).pathname).toMatch(new RegExp(edge + '$'))
    expect(new URL(url).searchParams.has('access_token')).toBe(false)
    expect(new Headers(options.headers).get('authorization')).toBe('Bearer ' + syntheticToken)
    expect(options).toMatchObject({ method: 'GET', cache: 'no-store', redirect: 'error' })
    expect(new Set(reads)).toEqual(new Set(['projects', 'social_account_bindings', 'platform_tokens']))
  })

  it('does not count another app or a different webhook field as feed', async () => {
    replies.push(json({ data: [item(otherApp, ['feed']), item(app, ['mentions'])] }))
    expect(await (await run()).json()).toEqual({ status: 'missing' })
  })

  it('returns missing on a successful empty complete list', async () => {
    replies.push(json({ data: [] }))
    expect(await (await run()).json()).toEqual({ status: 'missing' })
  })

  it.each([200, 190, 10])('keeps Graph error %i distinct from a missing subscription', async code => {
    replies.push(json({ error: { code, message: 'do not echo ' + syntheticToken } }, 400))
    const result = await run()
    expect(result.status).toBe(200)
    expect(await result.json()).toEqual({ status: 'access_denied' })
  })

  it('does not mislabel a temporary Graph error as missing or access denied', async () => {
    replies.push(json({ error: { code: 4 } }, 429))
    const result = await run()
    expect(result.status).toBe(502)
    expect(await result.json()).toEqual({ status: 'unavailable', reason: 'provider_unavailable' })
  })

  it('does not turn a malformed matching row into a missing subscription', async () => {
    replies.push(json({ data: [{ id: app }] }))
    expect(await (await run()).json()).toEqual({ status: 'unavailable', reason: 'provider_unavailable' })
  })

  it('checks the second page without visiting a provider-supplied URL', async () => {
    replies.push(
      json({ data: [item(otherApp, ['feed'])], paging: {
        next: 'https://different-origin.invalid/not-a-trusted-destination',
        cursors: { after: 'opaque+cursor' },
      } }),
      json({ data: [item(app, ['feed'])] }),
    )
    expect(await (await run()).json()).toEqual({ status: 'active' })
    const next = new URL(String(provider.mock.calls[3][0]))
    expect(next.origin).toBe('https://graph.facebook.com')
    expect(next.pathname).toMatch(new RegExp(edge + '$'))
    expect(next.searchParams.get('after')).toBe('opaque+cursor')
  })

  it('refuses to infer absence from an incomplete list without a usable cursor', async () => {
    replies.push(json({ data: [], paging: { next: 'https://graph.facebook.com/next' } }))
    expect(await (await run()).json()).toEqual({ status: 'unavailable', reason: 'provider_unavailable' })
    expect(provider).toHaveBeenCalledTimes(3)
  })

  it('refuses access without a session', async () => {
    user = null
    expect((await run()).status).toBe(401)
    expect(reads).toEqual([])
    expect(provider).not.toHaveBeenCalled()
  })

  it('refuses an authenticated non-operator before reading bindings', async () => {
    user = { id: owner, email: 'not-an-operator@omnira.test' }
    expect((await run()).status).toBe(403)
    expect(reads).toEqual([])
    expect(provider).not.toHaveBeenCalled()
  })

  it('refuses a project the operator does not own before accessing any credential', async () => {
    expect((await run(foreign)).status).toBe(403)
    expect(reads).toEqual(['projects'])
    expect(provider).not.toHaveBeenCalled()
  })

  it('requires an explicit valid project selector', async () => {
    expect((await run(null)).status).toBe(400)
    expect((await run('not-a-project')).status).toBe(400)
    expect(provider).not.toHaveBeenCalled()
  })

  it('cannot check an account that fails the existing identity attestation', async () => {
    returnedPage = '987654321012345'
    const result = await run()
    expect(result.status).toBe(409)
    expect(await result.json()).toEqual({ status: 'unavailable', reason: 'connection_unverified' })
    expect(provider).toHaveBeenCalledTimes(2)
  })

  it('does not guess which Meta app to look for', async () => {
    vi.stubEnv('META_APP_ID', '')
    const result = await run()
    expect(result.status).toBe(503)
    expect(await result.json()).toEqual({ status: 'unavailable', reason: 'meta_app_unconfigured' })
    expect(provider).not.toHaveBeenCalled()
  })
})
