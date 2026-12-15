import { afterEach, describe, expect, it, vi } from 'vitest'
import { isGeneralQuestion, sendQuestion } from '../atlas/voice-pilot/live-turn'
import { OWNER_END_AUDIO } from '../atlas/voice-pilot/owner-call'

describe('Atlas Live with a paired computer', () => {
  it.each([
    '',
    'Hej Atlas, öppna kalkylatorn.',
    'höjvolymen',
    'läs Gmail',
    'läs mina jobbmejl',
    'Hej Atlas, läs nummer två',
    'Läs nummer fyra',
    'Fortsätt läsa',
    'Läs Handlarbörsens mejl',
    'Hur går det för GainPilot?',
    'Antal prenumerationer?',
    'Vilka projekt har vi?',
    'Lägg på',
    'Skicka ett mejl',
    'Publicera den',
    'Här är min engångskod',
    'Vad står det i min e-post?',
    'Mitt lösenord är',
    'a'.repeat(201),
  ])('keeps %s off the general audio path', (text) => {
    expect(isGeneralQuestion(text, '')).toBe(false)
  })
  it('distinguishes a project follow-up from a general question', () => {
    expect(isGeneralQuestion('Vad väntar?', 'ai-media-automation')).toBe(false)
    expect(isGeneralQuestion('Hej Atlas, vad betyder maskininlärning?', 'ai-media-automation')).toBe(true)
  })
  afterEach(() => vi.useRealTimers())
  function setup() {
    vi.useFakeTimers()
    const socket = { readyState: 1, bufferedAmount: 0, send: vi.fn() }
    const done = vi.fn(),
      failed = vi.fn()
    let active = true
    return {
      socket,
      done,
      failed,
      cancel: () => {
        active = false
      },
      send: (n = 16000) => sendQuestion(socket, new Uint8Array(n), () => active, done, failed),
    }
  }
  it('sends bounded audio frames and one end marker after backpressure clears', () => {
    const test = setup()
    test.socket.bufferedAmount = 32000
    test.send()
    vi.advanceTimersByTime(36)
    expect(test.socket.send).not.toHaveBeenCalled()
    test.socket.bufferedAmount = 0
    vi.runAllTimers()
    expect(test.socket.send.mock.calls.map(([x]) => x.byteLength ?? x)).toEqual([
      6400,
      6400,
      3200,
      OWNER_END_AUDIO,
    ])
    expect(test.done).toHaveBeenCalledOnce()
    expect(test.failed).not.toHaveBeenCalled()
  })
  it('does not resume a partial question after hangup', () => {
    const test = setup()
    test.send()
    test.cancel()
    vi.runAllTimers()
    expect(test.socket.send).toHaveBeenCalledOnce()
    expect(test.done).not.toHaveBeenCalled()
  })
  it.each([3198, 3201, 960002])('rejects invalid PCM length %i', (n) => {
    const test = setup()
    test.send(n)
    expect(test.failed).toHaveBeenCalledOnce()
    expect(test.socket.send).not.toHaveBeenCalled()
  })
  it('abandons a blocked socket without replay', () => {
    const test = setup()
    test.socket.bufferedAmount = 48000
    test.send()
    vi.runAllTimers()
    expect(test.failed).toHaveBeenCalledOnce()
    expect(test.socket.send).not.toHaveBeenCalled()
  })
})
