import { SalesError } from './types'
export const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
export function fields(
  value: unknown,
  allowed: string[],
): asserts value is Record<string, unknown> {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).some((k) => !allowed.includes(k))
  )
    throw new SalesError('INVALID_BODY')
}
export function salesId(v: unknown): string {
  if (typeof v !== 'string' || !UUID.test(v))
    throw new SalesError('INVALID_BODY')
  return v.toLowerCase()
}
