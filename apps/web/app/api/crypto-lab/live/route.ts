import { NextRequest, NextResponse } from 'next/server'
import { isPlatformOperatorEmail } from '@/lib/auth/platform-operator'
import { createClient } from '@/lib/supabase/server'
import { readAuthorizedPaperSnapshot } from '@/lib/crypto-lab/paper-snapshot'
import { readKrakenMarket } from '@/lib/crypto-lab/kraken-live'
import { isCryptoPair, toTradeView } from '@/lib/crypto-lab/live-view'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const json = (body: object, status = 200) => NextResponse.json(body, {
  status,
  headers: { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' },
})

export async function GET(request: NextRequest) {
  const pair = request.nextUrl.searchParams.get('pair')
  if (!isCryptoPair(pair)) return json({ error: 'invalid_pair' }, 400)
  const db = await createClient()
  const { data: { user }, error } = await db.auth.getUser()
  if (error || !user) return json({ error: 'unauthorized' }, 401)
  if (!isPlatformOperatorEmail(user.email)) return json({ error: 'forbidden' }, 403)
  const [market, snapshot] = await Promise.all([
    readKrakenMarket(pair).catch(() => null),
    readAuthorizedPaperSnapshot(db, user.id),
  ])
  return json({ market, trades: toTradeView(snapshot, pair) })
}
