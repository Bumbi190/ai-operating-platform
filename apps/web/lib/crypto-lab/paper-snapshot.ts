import 'server-only'
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import os from 'node:os'
import path from 'node:path'
import type { createClient } from '@/lib/supabase/server'
import { readAuthorizedCloudSnapshot } from './owner-snapshot'

type Opinion = { name: string; verdict: string; evidence?: Record<string, number> }
type AgentReport = { signal: string; observedAt: string; agents: Opinion[]; breakoutWatchPrice?: number }
type PaperPosition = { id: string; symbol: string; qty: number; entryPrice: number; stopPrice: number; targetPrice: number; openedAt: string }
type PaperTrade = { id: string; symbol: string; pnlUsd: number; reason: string; closedAt: string; feesUsd: number }
type PaperEvent = { seq: number; type: string; at: string; payload: { symbol?: string; reason?: string }; previousHash?: string; hash?: string }
type PaperState = {
  mode: 'PAPER_ONLY'; strategy: string; updatedAt: string; cashUsd: number; startingEquityUsd: number
  halted: boolean; haltReason: string | null; runs: number; lastError: string | null
  positions: Record<string, PaperPosition>; trades: PaperTrade[]; journal: PaperEvent[]
  latestQuotes: Record<string, { bid: number; ask: number }>; agents: Record<string, AgentReport>
  closedTradesTotal?: number
  equitySamples?: Array<{at:string;equityUsd:number}>
  report?: {elapsedDays:number;coveragePct:number;returnPct:number|null;maxObservedDrawdownPct:number;modeledClosedFeesUsd:number;comparable:boolean}
}

// Only call after identifying the session and verifying the platform operator.
export async function readAuthorizedPaperSnapshot(
  db: Awaited<ReturnType<typeof createClient>>, userId: string,
): Promise<PaperState | null> {
  if (process.env.VERCEL || process.env.OMNIRA_CRYPTO_READ_CLOUD === 'true') {
    return readAuthorizedCloudSnapshot(db, userId)
  }
  const dir = process.env.OMNIRA_CRYPTO_LAB_DIR ||
    path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), '.local', 'share'), 'Omnira', 'CryptoLab')
  try {
    const input = JSON.parse(await readFile(path.join(dir, 'paper-state-v1.json'), 'utf8')) as PaperState
    if (input?.mode !== 'PAPER_ONLY' || !Array.isArray(input?.journal)) return null
    let previousHash = 'GENESIS'
    for (let i = 0; i < input.journal.length; i++) {
      const event = input.journal[i]
      const { hash, ...body } = event
      if (!hash || event.seq !== i + 1 || event.previousHash !== previousHash ||
        createHash('sha256').update(JSON.stringify(body)).digest('hex') !== hash) return null
      previousHash = hash
    }
    return input
  } catch { return null }
}
