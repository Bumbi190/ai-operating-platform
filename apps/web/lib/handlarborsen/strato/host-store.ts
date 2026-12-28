import 'server-only'
import { SalesError } from './types'
import { salesId } from './validate'
import { salesRpc, type SalesDb } from './store'
type HostPrincipal = {
  ownerId: string
  projectId: string
  workerId: string
  generation: number
}
export async function authenticateSalesHost(
  db: SalesDb,
  tokenHash: string,
): Promise<HostPrincipal> {
  const p = await salesRpc<HostPrincipal>(db, 'sales_host_identity', {
    p_token_hash: tokenHash,
  })
  if (!Number.isSafeInteger(p.generation) || p.generation < 1)
    throw new SalesError('UNAVAILABLE', 503)
  return {
    ownerId: salesId(p.ownerId),
    projectId: salesId(p.projectId),
    workerId: salesId(p.workerId),
    generation: p.generation,
  }
}
