import { openSharedView, type AtlasChatImage, type OpenSharedView } from '@/lib/atlas/shared-view'

const PAGE = /\b(?:(?:den här|denna|den) (?:sidan|fliken|vyn|skärmen|texten)|(?:sidan|fliken|vyn|skärmen) (?:jag (?:ser|delar|visar|har uppe)|som (?:jag|är)))\b/iu
const LOOK = /^(?:(?:hej )?(?:atlas|nova)[,.]?\s+)?(?:(?:kan du|skulle du kunna|snälla)\s+)?(?:kolla här|titta här|kolla (?:det här|detta)|titta (?:på )?(?:det här|detta)|(?:sammanfatta|förklara|granska|beskriv|läs(?:a)?) (?:det här|detta|vyn|skärmen|fliken)|vad (?:ser du|står det) här)(?=$|[\s,.!?])/iu
const ACTION = /^(?:(?:hej )?(?:atlas|nova)[,.]?\s+)?(?:(?:kan du|skulle du kunna|snälla|vill du)\s+)?(?:kolla|titta|läs(?:a)?|sammanfatta|förklara|granska|beskriv(?:a)?|skriv(?:a)?|formulera|förbättra|hjälp(?:a)?|vad|hur)(?=$|[\s,.!?])/iu
const WRITING = /\b(?:skriv om|skriva om|skriv ett svar|skriva ett svar|formulera (?:om|ett svar))\b.+\b(?:det här|detta)\b/iu

export function isSpokenSharedViewRequest(text: string): boolean {
  const words = text.trim().replace(/\s+/gu, ' ')
  return LOOK.test(words) || (ACTION.test(words) && (PAGE.test(words) || WRITING.test(words)))
}

export type SpokenViewEvidence =
  | { kind: 'ready'; image: AtlasChatImage; current(): boolean }
  | { kind: 'unavailable'; message: string }

export const CHOOSE_VIEW_NOTICE = 'Jag ser ingen delad vy. Tryck Dela vy i samtalet, välj fliken och säg ”kolla den här sidan” igen.'
export const RETRY_VIEW_NOTICE = 'Jag fick ingen aktuell bild av vyn. Öppna den delade fliken och säg till igen.'

/** Tracks one browser-granted source for the call, never a cloud stream. */
export class VoiceSharedView {
  private view: OpenSharedView | null = null
  private opening: AbortController | null = null

  constructor(private readonly begin = openSharedView) {}

  async start(onEnded: () => void) {
    if (this.opening || this.view) return false
    const request = new AbortController()
    this.opening = request
    try {
      const view = await this.begin(request.signal, () => {
        if (this.opening !== request) return
        this.stop()
        onEnded()
      })
      if (this.opening !== request || request.signal.aborted) {
        view.close()
        return false
      }
      this.view = view
      return true
    } catch (error) {
      if (this.opening !== request) return false
      this.stop()
      throw error
    }
  }

  hasSelection() { return this.opening !== null }

  stop() {
    const opening = this.opening
    const view = this.view
    this.opening = null
    this.view = null
    opening?.abort()
    view?.close()
  }

  markEvidence(): SpokenViewEvidence {
    const chosen = this.view
    if (!chosen) return { kind: 'unavailable', message: CHOOSE_VIEW_NOTICE }
    try {
      const { mediaType, data, source } = chosen.takeFrame()
      return { kind: 'ready', image: { mediaType, data, source }, current: () => this.view === chosen }
    } catch {
      return { kind: 'unavailable', message: RETRY_VIEW_NOTICE }
    }
  }
}
