import { afterEach, expect, test, vi } from 'vitest'
import { offerStratoDraft } from '../atlas/voice-pilot/live-strato-draft'
import { createSystemTools, systemSetup } from '../atlas/voice-pilot/live-system-tools'

afterEach(() => vi.useRealTimers())
const proposal = { subject: 'Hej', body: 'Första raden\nAndra raden' }
test('only one explicit offer sends text, subsequent status requests use the same nonce', async () => {
  vi.useFakeTimers()
  const sendMessage = vi
    .fn()
    .mockResolvedValueOnce({ ok: true, status: 'pending' })
    .mockResolvedValueOnce({ ok: true, status: 'filled' })
  const update = vi.fn()
  const ctrl = new AbortController()
  expect(await offerStratoDraft(proposal, ctrl.signal, update, { sendMessage })).toBe('pending')
  expect(sendMessage).toHaveBeenCalledTimes(1)
  await vi.advanceTimersByTimeAsync(1500)
  expect(update.mock.calls).toEqual([['pending'], ['filled']])
  const [id, first] = sendMessage.mock.calls[0]
  expect(first).toEqual({ ...proposal, key: expect.any(String), op: 'offerDraft' })
  expect(sendMessage.mock.calls[1]).toEqual([id, { key: first.key, op: 'draftStatus' }])
  await vi.advanceTimersByTimeAsync(10000)
  expect(sendMessage).toHaveBeenCalledTimes(2)
})
test('disconnect cancels the offered draft, stops polling and never retries a write', async () => {
  vi.useFakeTimers()
  const sendMessage = vi.fn().mockResolvedValue({ ok: true, status: 'pending' })
  const ctrl = new AbortController()
  await offerStratoDraft(proposal, ctrl.signal, vi.fn(), { sendMessage })
  ctrl.abort()
  await vi.advanceTimersByTimeAsync(180000)
  expect(sendMessage.mock.calls.map(([, msg]) => msg.op)).toEqual(['offerDraft', 'stopDraft'])
})
test('missing or old extension cannot report a successful edit', async () => {
  const sendMessage = vi.fn().mockResolvedValue(null)
  expect(await offerStratoDraft(proposal, new AbortController().signal, vi.fn(), { sendMessage })).toBe(
    'unavailable',
  )
  expect(sendMessage.mock.calls.map(([, msg]) => msg.op)).toEqual(['offerDraft', 'stopDraft'])
})
test('Strato intent is separate from preview, never accepts recipients, and reports pending truthfully', async () => {
  const send = vi.fn()
  const tools = createSystemTools(
    { memory: false, projects: async () => [], status: async () => null, recall: async () => null },
    new AbortController().signal,
    send,
    vi.fn(),
  )
  for (const [id, extra] of [
    { target: 'gmail' },
    { target: 'strato', to: 'x' },
    { target: 'strato', send: true },
  ].entries()) {
    const r = await tools.respond([{ id: String(id), name: 'write_draft', args: { ...proposal, ...extra } }])
    expect(r?.toolResponse.functionResponses[0].response).toEqual({ error: 'unavailable' })
  }
  expect(send).not.toHaveBeenCalled()
  const result = tools.respond([
    { id: 'strato', name: 'write_draft', args: { ...proposal, target: 'strato' } },
  ])
  expect(send).toHaveBeenCalledWith({ type: 'strato-draft', token: '1', ...proposal })
  tools.control(
    Buffer.from(JSON.stringify({ type: 'tool-result', token: '1', ok: true, draftStatus: 'pending' })),
  )
  expect((await result)?.toolResponse.functionResponses[0].response).toEqual({ draftStatus: 'pending' })
  expect(systemSetup(true).systemInstruction.parts[0].text).toContain('Bara filled betyder infogat')
})
