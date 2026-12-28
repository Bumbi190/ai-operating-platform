import { constants, createPublicKey, publicEncrypt } from 'node:crypto'
import { requireCronAuth } from '@/lib/api-auth'
import { resolveExecutionStop } from '@/lib/governance/execution-stop'
import { THE_PROMPT_IMAGE_PROJECT } from '@/lib/media/prompt-image-policy'
import { createAdminClient } from '@/lib/supabase/admin'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 10

const headers = { 'Cache-Control': 'private, no-store' }
const refuse = (status: number) => new Response(null, { status, headers })
const count = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0

// The cron relay retains HTTP responses. Only the requesting operator's
// one-use local process should see the counters. The public recipient is
// NOT authentication. Require the existing production cron identity first.
function recipient(url: URL) {
  const value = url.searchParams.get('recipient')
  if (url.searchParams.size !== 1 || !value || !/^[A-Za-z0-9_-]{563}$/.test(value)) return null
  try {
    const key = createPublicKey({ key: Buffer.from(value, 'base64url'), format: 'der', type: 'spki' })
    if (key.asymmetricKeyType !== 'rsa' || key.asymmetricKeyDetails?.modulusLength !== 3072 ||
        key.asymmetricKeyDetails.publicExponent !== BigInt(65537) ||
        key.export({ type: 'spki', format: 'der' }).toString('base64url') !== value) return null
    return key
  } catch { return null }
}

async function subscription(apiKey: string) {
  try {
    const res = await fetch('https://api.elevenlabs.io/v1/user/subscription', {
      method: 'GET', headers: { 'xi-api-key': apiKey, Accept: 'application/json' },
      cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(3500),
    })
    if (res.status === 401 || res.status === 403) return { state: 'denied' }
    if (res.status !== 200) return { state: 'unavailable' }
    const data = await res.json()
    const { character_count: used, character_limit: limit, max_credit_limit_extension: ext,
      next_character_count_reset_unix: reset } = data
    if (!count(used) || !count(limit)) return { state: 'unavailable' }
    const overage = ext === 0 ? 'disabled' : ext === 'unlimited' || count(ext) && ext > 0 ? 'enabled' : 'unknown'
    return { state: 'ok', used, limit, remaining: Math.max(0, limit - used), overage,
      reset: count(reset) && reset > 0 ? reset : null }
  } catch { return { state: 'unavailable' } }
}

// Read-only diagnostic. No schedule, generation, quota reservation or publish authority.
export async function GET(request: Request) {
  const auth = requireCronAuth(request)
  if (!auth.ok) return auth.response
  const url = new URL(request.url)
  if (process.env.VERCEL_ENV !== 'production' || url.origin !== 'https://ai-operating-platform-web.vercel.app') return refuse(403)
  const key = recipient(url)
  if (!key || request.method !== 'GET') return refuse(400)
  const token = process.env.ELEVENLABS_API_KEY?.trim()
  if (!token) return refuse(503)
  try {
    const decision = await resolveExecutionStop(createAdminClient(), {
      context: 'OPERATOR_EXECUTION', projectId: THE_PROMPT_IMAGE_PROJECT,
    })
    if (!decision.allowed) return refuse(503)
    const result = await subscription(token)
    const sealed = publicEncrypt({
      key, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256',
    }, Buffer.from(JSON.stringify({ ...result, at: Date.now() }))).toString('base64url')
    return Response.json({ sealed }, { headers })
  } catch { return refuse(503) }
}
