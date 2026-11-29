import { stockholmDay } from './period'
import type { ReadResult } from './types'

export interface CostRecord {
  id: string
  project_id: string | null
  created_at: string
  cost_sek: number | string | null
  operation: string | null
  model: string | null
  agent: string | null
  provider: string | null
}

export function summarizeProjectCosts(
  source: ReadResult<CostRecord>,
  projectId: string,
  dates: string[],
) {
  if (source.state !== 'complete') return null
  const days = new Map(dates.map((date) => [date, 0]))
  const lines = new Map<
    string,
    {
      operation: string
      model: string
      agent: string
      provider: string
      amount: number
      count: number
    }
  >()
  let total = 0
  for (const row of source.rows) {
    if (row.project_id !== projectId) return null
    const timestamp = Date.parse(row.created_at)
    if (
      !Number.isFinite(timestamp) ||
      row.cost_sek == null ||
      String(row.cost_sek).trim() === ''
    )
      return null
    const day = stockholmDay(new Date(timestamp))
    const amount = Number(row.cost_sek)
    if (!days.has(day) || !Number.isFinite(amount)) return null
    const labels = [row.operation, row.model, row.agent, row.provider].map(
      (value) => value?.trim() || 'Ej angivet',
    )
    const [operation, model, agent, provider] = labels
    const key = JSON.stringify(labels)
    const line = lines.get(key) ?? {
      operation,
      model,
      agent,
      provider,
      amount: 0,
      count: 0,
    }
    line.amount += amount
    line.count++
    lines.set(key, line)
    days.set(day, days.get(day)! + amount)
    total += amount
  }
  return {
    total,
    days: [...days].map(([date, amount]) => ({ date, amount })),
    lines: [...lines.values()].sort((a, b) => b.amount - a.amount),
  }
}
