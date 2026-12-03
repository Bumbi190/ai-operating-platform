import { describe, expect, it, vi } from 'vitest'
import { AtlasConversationController } from '@/lib/atlas/conversation/controller'
import { openSharedView, type SharedViewFrame } from '@/lib/atlas/shared-view'
import { CHOOSE_VIEW_NOTICE, isSpokenSharedViewRequest, RETRY_VIEW_NOTICE, VoiceSharedView } from '@/lib/atlas/voice-pilot/shared-view'

const screenshot: SharedViewFrame = {
  source: 'shared_view', mediaType: 'image/jpeg', data: '/9j/AAAAAAAAAAAA', preview: 'local preview',
}

describe('spoken requests for a selected view', () => {
  it.each([
    'Atlas, kolla här.',
    'Nova, kan du titta på det här?',
    'Sammanfatta det här.',
    'Sammanfatta den här sidan åt mig.',
    'Kan du läsa sidan jag har uppe?',
    'Hjälp mig att skriva om den här texten så den låter trevligare.',
    'Kan du formulera ett svar på det här?',
    'Vad står det här?',
  ])('recognizes %s', (words) => expect(isSpokenSharedViewRequest(words)).toBe(true))

  it.each([
    'Sammanfatta vårt senaste samtal.',
    'Skriv om texten du just gav mig.',
    'Hitta en sida om ekonomi.',
    'Öppna den här sidan.',
    'Skicka ett mejl till kunderna.',
    'Vad kostar det här projektet?',
    'Säg exakt orden kolla här.',
  ])('does not attach a view to %s', (words) => expect(isSpokenSharedViewRequest(words)).toBe(false))
})

describe('selected view lifetime', () => {
  it('uses the granted source per utterance without touching it in between', async () => {
    const read = vi.fn().mockReturnValue(screenshot)
    const close = vi.fn()
    const begin = vi.fn<typeof openSharedView>().mockResolvedValue({ takeFrame: read, close })
    const session = new VoiceSharedView(begin)
    expect(session.markEvidence()).toEqual({ kind: 'unavailable', message: CHOOSE_VIEW_NOTICE })
    expect(await session.start(vi.fn())).toBe(true)
    expect(read).not.toHaveBeenCalled()
    const evidence = session.markEvidence()
    expect(evidence).toMatchObject({ kind: 'ready', image: { source: 'shared_view', data: screenshot.data } })
    if (evidence.kind !== 'ready') throw new Error('View evidence missing')
    expect(evidence.image).not.toHaveProperty('preview')
    expect(evidence.current()).toBe(true)
    session.markEvidence()
    expect(read).toHaveBeenCalledTimes(2)
    session.stop()
    expect(evidence.current()).toBe(false)
    expect(close).toHaveBeenCalledOnce()
  })

  it('cannot attach a stale source when a cancelled picker resolves late', async () => {
    let resolve!: (value: { takeFrame(): SharedViewFrame; close(): void }) => void
    const lateClose = vi.fn()
    const begin = vi.fn<typeof openSharedView>((_signal) => new Promise(value => { resolve = value }))
    const session = new VoiceSharedView(begin)
    const pending = session.start(vi.fn())
    expect(await session.start(vi.fn())).toBe(false)
    session.stop()
    resolve({ takeFrame: () => screenshot, close: lateClose })
    expect(await pending).toBe(false)
    expect(begin.mock.calls[0][0].aborted).toBe(true)
    expect(lateClose).toHaveBeenCalledOnce()
    expect(session.markEvidence().kind).toBe('unavailable')
  })

  it('reports an unreadable frame and retires evidence if the browser ends sharing', async () => {
    let ended!: () => void
    const onEnded = vi.fn()
    const close = vi.fn()
    const session = new VoiceSharedView(async (_signal, notify) => {
      ended = notify!
      return { takeFrame: () => { throw new Error('no frame') }, close }
    })
    expect(await session.start(onEnded)).toBe(true)
    expect(session.markEvidence()).toEqual({ kind: 'unavailable', message: RETRY_VIEW_NOTICE })
    ended()
    expect(onEnded).toHaveBeenCalledOnce()
    expect(close).toHaveBeenCalledOnce()
    expect(session.markEvidence()).toEqual({ kind: 'unavailable', message: CHOOSE_VIEW_NOTICE })
  })
})

it('sends a spoken view into the same conversation but omits Studio and build context', async () => {
  const calls: Record<string, unknown>[] = []
  const controller = new AtlasConversationController(async (_url, init) => {
    calls.push(JSON.parse(String(init?.body)))
    return new Response('data: {"event":"text","text":"Jag ser en sida."}\n\ndata: {"event":"done"}\n\n')
  })
  const id = '50000000-0000-4000-8000-000000000001'
  const projectId = '10000000-0000-4000-8000-000000000001'
  controller.activateConversation({ id, projectId, state: 'ok', saved: [], studio: true })
  const { preview: _preview, ...image } = screenshot
  const result = await controller.sendTurn({
    conversationId: id, text: 'Sammanfatta den här sidan.', inputSource: 'voice', image,
    buildContext: { projectId, sessionId: '60000000-0000-4000-8000-000000000001', viewedRevisionId: null },
  })
  expect(result.ok).toBe(true)
  expect(calls[0]).toMatchObject({ conversation_id: id, voice: true, image })
  expect(calls[0]).not.toHaveProperty('studioContext')
  expect(calls[0]).not.toHaveProperty('buildContext')
  expect(controller.snapshot().history.at(-1)).toEqual({ role: 'assistant', content: 'Jag ser en sida.' })
})
