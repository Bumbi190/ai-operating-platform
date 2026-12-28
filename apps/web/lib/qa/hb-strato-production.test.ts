import { describe, it, expect, vi } from 'vitest'
import { createInboxHostApi } from '@/lib/handlarborsen/strato/inbox/host-api'
import { HANDLARBORSEN_PROJECT_ID } from '@/lib/atlas/collectors/handlarborsen-marketplace'
import { randomUUID } from 'node:crypto'
function setup(projectId = HANDLARBORSEN_PROJECT_ID) {
  const rpc = vi.fn(async (name: string) => ({
    data:
      name === 'sales_host_identity'
        ? {
            projectId,
            ownerId: randomUUID(),
            workerId: randomUUID(),
            generation: 1,
          }
        : { sync: null, private: 'redact' },
    error: null,
  }))
  const run = createInboxHostApi({
    db: () => ({ rpc }) as never,
    enabled: () => true,
  })
  return {
    rpc,
    call: (operation: string, auth = true, extra = {}) =>
      run(
        new Request('https://example.test', {
          method: 'POST',
          headers: auth ? { authorization: 'Bearer ' + 'a'.repeat(43) } : {},
          body: JSON.stringify({ operation, ...extra }),
        }),
      ),
  }
}
describe('HB IMAP transport', () => {
  it('requires authentication', async () => {
    const { rpc, call } = setup()
    expect((await call('claim_sync', false)).status).toBe(401)
    expect(rpc).not.toHaveBeenCalled()
  })
  it('restricts project', async () => {
    const { rpc, call } = setup(randomUUID())
    expect((await call('claim_sync')).status).toBe(404)
    expect(rpc).toHaveBeenCalledTimes(1)
  })
  it.each([
    'send',
    'reply',
    'approve',
    'rotate',
    'commit_batch',
    'report_sync_failure',
    'read_batch_receipt',
  ])('rejects invalid %s', async (op) => {
    const { rpc, call } = setup()
    expect((await call(op)).status).toBe(400)
    expect(rpc).not.toHaveBeenCalled()
  })
  it('does not trust caller project', async () => {
    const { rpc, call } = setup()
    expect(
      (await call('claim_sync', true, { projectId: randomUUID() })).status,
    ).toBe(400)
    expect(rpc).not.toHaveBeenCalled()
  })
  it('limits response', async () => {
    const { rpc, call } = setup()
    const r = await call('claim_sync')
    expect(await r.json()).toEqual({ sync: null })
    expect(rpc.mock.calls.map((x) => x[0])).toEqual([
      'sales_host_identity',
      'sales_inbox_claim_sync',
    ])
  })
})
