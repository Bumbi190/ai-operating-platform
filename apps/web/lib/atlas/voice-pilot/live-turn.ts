import { desktopCommand } from './desktop-voice'
import { commandFor, wakePhrase } from './project-commands'
import { OWNER_END_AUDIO } from './owner-call'

// Only a final microphone turn may reach this router. Never pass an assistant reply,
// a typed message, a mail excerpt or a model tool call as microphone input.
export function isGeneralQuestion(raw: string, previous: string) {
  const text = wakePhrase(raw.trim(), true)
  if (!raw.trim() || !text || raw.length > 200 || desktopCommand(raw) !== null) return false
  if (commandFor(text, previous).kind !== 'unsupported') return false
  const words = text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
  if (
    /mejl|mail|inkorg|e.?post|strato|losenord|engangskod|sakerhetskod|pinkod|bank.?id|@|las nummer|las meddel|skicka|radera|publicera|godkann|betala|kop\b|ta bort|oppna|volym|hultgren|fortsatt lasa|las vidare/.test(
      words,
    )
  )
    return false
  return true
}

export type LiveUplink = (pcm: Uint8Array) => boolean

// The existing owner stream accepts only 16 kHz signed PCM and a fixed end marker.
// Pace buffered turns below the proxy backpressure threshold. Never retry a partial send.
export function sendQuestion(
  socket: Pick<WebSocket, 'send' | 'readyState' | 'bufferedAmount'>,
  pcm: Uint8Array,
  current: () => boolean,
  complete: () => void,
  failed: () => void,
) {
  let offset = 0
  const until = Date.now() + 4500
  function flush() {
    if (!current()) return
    if (socket.readyState !== 1 || Date.now() > until) {
      failed()
      return
    }
    try {
      if (socket.bufferedAmount < 32000) {
        const end = Math.min(offset + 6400, pcm.length)
        socket.send(pcm.slice(offset, end).buffer)
        offset = end
        if (offset === pcm.length) {
          socket.send(OWNER_END_AUDIO)
          complete()
          return
        }
      }
      setTimeout(flush, 12)
    } catch {
      failed()
    }
  }
  if (pcm.length < 3200 || pcm.length % 2 || pcm.length > 960000) {
    failed()
    return
  }
  flush()
}
