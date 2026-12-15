import { BrowserVoicePair } from './browser-voice-pair'
import { browserDependencies, createPcmVoiceCapture } from './pcm-capture'
import { createPcmSpeechPlayer } from './player'

export function projectMicrophone(
  receive: (s: string, pcm: Uint8Array) => void,
  update: (s: string) => void,
  end: (reason: string) => void,
) {
  let question: Uint8Array | undefined
  let remote = false
  let closed = false,
    speaking = false
  let timer: ReturnType<typeof setTimeout>
  const pair = new BrowserVoicePair(fetch, (connected) => {
    if (!closed && !connected) end('Den lokala anslutningen stängdes.')
  })
  const capture = createPcmVoiceCapture(
    {
      pauseMs: 1200,
      playbackMode: 'speakers',
      maxPcmBytes: 960000,
      interrupt: () => {},
      draft: () => {},
      receive(text) {
        const audio = question
        question = undefined
        if (audio && !closed && !remote) receive(text, audio)
      },
      notice: (message) => {
        if (message.startsWith('Jag kunde inte urskilja')) {
          if (!closed) update('Jag hörde inte vad du sa. Försök igen.')
          return
        }
        if (!closed) end(message.replace('90 sekunder', '30 sekunder'))
      },
      active: (live) => {
        if (!live && !closed) end('Mikrofonen stängdes.')
      },
      processing: (busy) => {
        if (busy) update('Tolkar tal lokalt…')
      },
      listening: (live) => {
        if (live && !closed && !speaking) update('Lyssnar på Hultgren')
      },
    },
    {
      ...browserDependencies(),
      transcribe: async (pcm, signal, reason) => {
        question = undefined
        const text = await pair.transcribe(pcm, signal)
        if (!closed && !signal.aborted && reason !== 'limit' && text.trim()) question = pcm
        return text
      },
    },
  )
  const player = createPcmSpeechPlayer(
    {
      notice: () => {
        if (!closed) end('Kunde inte spela upp rösten. Svaret finns kvar i text.')
      },
      outputActive: (value) => {
        if (closed) return
        speaking = value
        capture.setOutputActive(value || remote)
        if (value) update('Atlas svarar')
      },
    },
    { request: (text, _voice, signal) => pair.speech(text, signal) },
  )
  return {
    pauseForLive(value: boolean) {
      remote = value
      capture.setOutputActive(value || speaking)
    },
    async start() {
      try {
        await player.prepare()
        if (closed) return
        update('Godkänn den lokala rösten i Windows om frågan visas. Det kan ta en stund att starta.')
        await pair.connectAutomatic()
        if (closed) return
        timer = setTimeout(() => end('Mikrofonen stängdes efter tio minuter.'), 600000)
        update('Startar mikrofonen…')
        await capture.start()
      } catch {
        if (!closed)
          end(
            'Kunde inte ansluta till den lokala rösten. Kontrollera parkopplingen på Hultgren eller skriv din fråga.',
          )
      }
    },
    speak(text: string) {
      if (closed || !pair.ready()) return
      player.stop()
      speaking = true
      capture.setOutputActive(true)
      update('Förbereder rösten…')
      player.enqueue(text, 'cillian')
    },
    stop() {
      if (closed) return
      closed = true
      question = undefined
      clearTimeout(timer)
      capture.stop()
      player.dispose()
      void pair.disconnect()
    },
  }
}
