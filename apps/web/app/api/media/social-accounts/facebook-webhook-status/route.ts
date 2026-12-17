import { NextResponse } from 'next/server'
import { assertProjectAllowed, resolveProjectAccess } from '@/lib/auth/project-access'
import { resolvePlatformOperator } from '@/lib/auth/platform-operator'
import { isProjectId } from '@/lib/media/social-bindings'
import { resolveFacebookCredential, type FacebookCredential } from '@/lib/media/social-credentials'

export const dynamic = 'force-dynamic'

const META_GRAPH = 'https://graph.facebook.com/v21.0'
const META_ID = /^\d{1,32}$/
const ACCESS_ERRORS = new Set([10, 190, 200])
const MAX_PAGES = 5

type Status =
  | { status: 'active' | 'missing' | 'access_denied' }
  | { status: 'unavailable'; reason: 'provider_unavailable' | 'meta_app_unconfigured' | 'connection_unverified' }

const providerUnavailable = { status: 'unavailable', reason: 'provider_unavailable' } as const

function response(body: Status | { error: string }, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } })
}

/** Only the Page-level feed subscription for the configured Meta app. Never a liveness test. */
async function readSubscription(credential: FacebookCredential, appId: string): Promise<Status> {
  const { pageId, pageToken } = credential
  if (!META_ID.test(pageId)) return providerUnavailable

  const url = new URL(META_GRAPH + '/' + pageId + '/subscribed_apps')
  const signal = AbortSignal.timeout(12_000)
  const cursors = new Set<string>()

  try {
    for (let count = 0; count < MAX_PAGES; count++) {
      const result = await fetch(url.toString(), {
        method: 'GET',
        headers: { Authorization: 'Bearer ' + pageToken },
        cache: 'no-store',
        redirect: 'error',
        signal,
      })
      const body = await result.json().catch(() => null) as {
        error?: { code?: unknown }
        data?: Array<{ id?: unknown; subscribed_fields?: unknown }>
        paging?: { next?: unknown; cursors?: { after?: unknown } }
      } | null

      if (result.status === 429 || result.status >= 500) return providerUnavailable
      const code = body?.error?.code
      if (result.status === 401 || result.status === 403 || (typeof code === 'number' && ACCESS_ERRORS.has(code))) {
        return { status: 'access_denied' }
      }
      if (!result.ok || body?.error || !Array.isArray(body?.data)) return providerUnavailable

      for (const entry of body.data) {
        if (typeof entry?.id !== 'string' || !META_ID.test(entry.id)) return providerUnavailable
        if (entry.id !== appId) continue
        if (!Array.isArray(entry.subscribed_fields) || !entry.subscribed_fields.every(field => typeof field === 'string')) {
          return providerUnavailable
        }
        if (entry.subscribed_fields.includes('feed')) return { status: 'active' }
      }

      if (body.paging?.next == null) return { status: 'missing' }
      if (typeof body.paging.next !== 'string' || !body.paging.next) return providerUnavailable
      const cursor = body.paging.cursors?.after
      if (typeof cursor !== 'string' || cursor.length === 0 || cursor.length > 4096 || cursors.has(cursor)) {
        return providerUnavailable
      }
      // Never use Meta's next URL, which may contain a credential. Rebuild on the fixed origin.
      cursors.add(cursor)
      url.searchParams.set('after', cursor)
    }
  } catch {
    // Network exceptions and provider bodies may contain credential material.
  }
  return providerUnavailable
}

/** Operator and owner gated. Reads using the project's attested connection without persisting health. */
export async function GET(request: Request) {
  const operator = await resolvePlatformOperator()
  if (!operator.ok) {
    return operator.reason === 'unauthenticated'
      ? response({ error: 'unauthorized' }, 401)
      : response({ error: 'forbidden' }, 403)
  }

  const projectId = new URL(request.url).searchParams.get('project_id')
  if (!isProjectId(projectId)) return response({ error: 'project_required' }, 400)

  const access = await resolveProjectAccess()
  if (!access.ok) return response({ error: 'unauthorized' }, access.response.status)
  if (!assertProjectAllowed(projectId, access.allowedProjectIds)) return response({ error: 'forbidden' }, 403)

  const appId = process.env.META_APP_ID?.trim() ?? ''
  if (!META_ID.test(appId)) return response({ status: 'unavailable', reason: 'meta_app_unconfigured' }, 503)

  const resolved = await resolveFacebookCredential(projectId)
  if (!resolved.ok) {
    if (resolved.refusal === 'provider_unavailable') return response(providerUnavailable, 502)
    return response({ status: 'unavailable', reason: 'connection_unverified' }, 409)
  }

  const status = await readSubscription(resolved.credential, appId)
  return response(status, status.status === 'unavailable' ? 502 : 200)
}
