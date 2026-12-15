import { describe, expect, it, vi } from 'vitest'
import { pairingMessage } from '../atlas/voice-pilot/desktop-voice'
import { paidDemoAvailability } from '../atlas/voice-pilot/owner-gemini-runtime-store'
const mock = vi.hoisted(() => ({ from: vi.fn() }))
vi.mock('server-only', () => ({}))
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => mock }))
const config = {
  owner: 'owner',
  start: 100000,
  until: 300000,
  key: '',
  wif: '',
  account: '',
  billingAccount: '',
}
describe('Atlas Live admission preview', () => {
  it.each([
    [5, 0, 0, 'available'],
    [6, 0, 0, 'exhausted'],
    [2, 1, 0, 'busy'],
    [1, 0, 1, 'busy'],
    [null, 0, 0, 'unavailable'],
  ] as const)(
    'checks paid window %s recent %s reserved %s without claiming',
    async (used, recent, reserved, expected) => {
      mock.from.mockReset()
      for (const count of [used, recent, reserved]) {
        mock.from.mockReturnValueOnce({
          select() {
            return this
          },
          eq() {
            return this
          },
          gte() {
            return this
          },
          is() {
            return this
          },
          lt() {
            return { count }
          },
          gt() {
            return { count }
          },
        })
      }
      expect(await paidDemoAvailability(config, 150000)).toBe(expected)
      expect(mock.from).toHaveBeenCalledTimes(3)
    },
  )
  it('distinguishes timeout, cancellation, busy and missing controller', () => {
    expect(pairingMessage(new Error('controller-408'))).toMatch(/Tiden gick ut/)
    expect(pairingMessage(new Error('controller-403'))).toMatch(/Windows godkände inte/)
    expect(pairingMessage(new Error('controller-409'))).toMatch(/fem sekunder/)
    expect(pairingMessage(new TypeError())).toMatch(/lokalt nätverk/)
  })
})
