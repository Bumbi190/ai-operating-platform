import { constants, createPublicKey, publicEncrypt } from 'node:crypto'
import { requireCronAuth } from '@/lib/api-auth'
import { resolveExecutionStop } from '@/lib/governance/execution-stop'
import { THE_PROMPT_IMAGE_PROJECT } from '@/lib/media/prompt-image-policy'
import { createAdminClient } from '@/lib/supabase/admin'
import { readVoiceSubscriptionBalance } from '@/lib/media/elevenlabs'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 10

const headers = { 'Cache-Control': 'private, no-store' }
const refuse = (status: number) => new Response(null, { status, headers })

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
    const result = await readVoiceSubscriptionBalance(token)
    const sealed = publicEncrypt({
      key, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256',
    }, Buffer.from(JSON.stringify({ ...result, at: Date.now() }))).toString('base64url')
    return Response.json({ sealed }, { headers })
  } catch { return refuse(503) }
}
