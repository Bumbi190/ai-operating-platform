import 'server-only'
import type { createAdminClient } from '@/lib/supabase/admin'
import { SalesError } from './types'
export type SalesDb = ReturnType<typeof createAdminClient>
export async function salesRpc<T>(
  db: SalesDb,
  name: string,
  args: Record<string, unknown>,
): Promise<T> {
  const { data, error } = await (
    db as unknown as {
      rpc: (
        n: string,
        a: Record<string, unknown>,
      ) => Promise<{
        data: unknown
        error: { code?: string; message?: string } | null
      }>
    }
  ).rpc(name, args)
  if (error) {
    const code =
      error.code === 'P0002' || error.code === '42501'
        ? 'NOT_FOUND'
        : error.code === '23505'
          ? 'REVISION_CONFLICT'
          : error.code === '40001'
            ? 'FENCED'
            : error.code === 'P0I01'
              ? 'MAILBOX_IDENTITY_REQUIRED'
              : error.code === '55000'
                ? 'STOPPED'
                : error.code === '22023'
                  ? 'INVALID_BODY'
                  : 'UNAVAILABLE'
    throw new SalesError(
      code,
      code === 'NOT_FOUND' ? 404 : code === 'UNAVAILABLE' ? 503 : 409,
    )
  }
  if (data === null || data === undefined)
    throw new SalesError('UNAVAILABLE', 503)
  return data as T
}
