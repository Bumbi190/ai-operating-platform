'use client'

import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowUp, AudioLines, Mic, MicOff, PictureInPicture2, X } from 'lucide-react'
import {
  wakePhrase,
  commandFor,
  formatReading,
  projects,
  type Reading,
} from '@/lib/atlas/voice-pilot/project-commands'
import type { projectMicrophone } from '@/lib/atlas/voice-pilot/project-local'
import css from './AtlasProjectVoice.module.css'

type PiP = { requestWindow(options: { width: number; height: number }): Promise<Window> }
const advice =
  'Fråga om en körning, väntande beslut eller prenumerationer. Säg ”öppna GainPilot” för att gå till projektet.'
export function AtlasProjectVoice({ onActive }: { onActive: (active: boolean) => void }) {
  const [open, setOpen] = useState(false)
  const [floating, setFloating] = useState<Window | null>(null)
  const [canFloat, setCanFloat] = useState(false)
  const [listening, setListening] = useState(false)
  const [status, setStatus] = useState('')
  const [answer, setAnswer] = useState(advice)
  const [question, setQuestion] = useState('')
  const [input, setInput] = useState('')
  const [target, setTarget] = useState('')
  const [stamp, setStamp] = useState('')
  const [busy, setBusy] = useState(false)
  const [wake, setWake] = useState(true)
  const [local, setLocal] = useState(false)
  const previous = useRef('')
  const dialog = useRef<HTMLDialogElement>(null)
  const session = useRef<ReturnType<typeof projectMicrophone> | null>(null)
  const request = useRef<AbortController | null>(null)
  const generation = useRef(0)
  const pip = useRef<Window | null>(null)
  const listenUntil = useRef(0)
  useEffect(() => {
    setCanFloat('documentPictureInPicture' in window)
    setLocal(location.origin === 'https://app.omniraos.se')
    const leave = () => {
      generation.current++
      request.current?.abort()
      session.current?.stop()
      pip.current?.close()
    }
    window.addEventListener('pagehide', leave)
    return () => {
      window.removeEventListener('pagehide', leave)
      leave()
    }
  }, [])
  useEffect(() => {
    if (open && !floating) dialog.current?.showModal()
  }, [open, floating])
  function stop(message = '') {
    generation.current++
    session.current?.stop()
    session.current = null
    request.current?.abort()
    request.current = null
    setBusy(false)
    setListening(false)
    setStatus(message)
    listenUntil.current = 0
  }
  function close() {
    stop()
    setOpen(false)
    onActive(false)
    previous.current = ''
    setAnswer(advice)
    setInput('')
    setStamp('')
    setQuestion('')
    setTarget('')
    const win = pip.current
    pip.current = null
    setFloating(null)
    win?.close()
  }
  async function floatPanel() {
    try {
      const win = await (
        window as unknown as { documentPictureInPicture: PiP }
      ).documentPictureInPicture.requestWindow({ width: 400, height: 540 })
      if (!dialog.current?.open) {
        win.close()
        return
      }
      for (const node of document.querySelectorAll('style,link[rel="stylesheet"]'))
        win.document.head.appendChild(node.cloneNode(true))
      win.document.body.style.cssText = 'margin:0;background:#081727;color:#eff8ff;font-family:system-ui'
      win.document.title = 'Atlas'
      pip.current = win
      win.addEventListener(
        'pagehide',
        () => {
          if (pip.current === win) close()
        },
        { once: true },
      )
      setFloating(win)
    } catch {
      setStatus('Flytande fönster stöds inte här. Du kan fortsätta i Omnira.')
    }
  }
  async function ask(raw: string, voice = false) {
    if (request.current || !raw.trim()) return
    let text = raw.trim().slice(0, 200)
    if (voice && wake) {
      const phrase = wakePhrase(text, Date.now() <= listenUntil.current)
      if (!phrase) return
      text = phrase
    }
    const cmd = commandFor(text, previous.current)
    if (cmd.kind === 'stop') {
      stop('Mikrofonen är avstängd.')
      return
    }
    if ('slug' in cmd && cmd.slug !== previous.current) previous.current = ''
    const controller = new AbortController()
    request.current = controller
    setBusy(true)
    setQuestion(text)
    setStamp('')
    setTarget('')
    setAnswer('')
    setInput('')
    function reply(message: string) {
      if (controller.signal.aborted) return
      setAnswer(message)
      if (voice) listenUntil.current = Date.now() + 35000
      session.current?.speak(message)
    }
    try {
      if (cmd.kind === 'choose') return reply('Vilket projekt menar du? Välj ett i taget.')
      if (cmd.kind === 'unsupported')
        return reply('Jag kan läsa projektstatus och prenumerationer här. Inget har ändrats.')
      if (cmd.kind === 'overview')
        return reply('Du kan fråga om ' + projects.map((p) => p.name).join(', ') + '.')
      if (!('slug' in cmd)) return reply('Hej André, vad vill du göra idag? ' + advice)
      const p = projects.find((item) => item.slug === cmd.slug)!
      const res = await fetch('/api/atlas/project-voice?project=' + encodeURIComponent(p.slug), {
        cache: 'no-store',
        credentials: 'same-origin',
        redirect: 'error',
        headers: { 'X-Atlas-Read': 'project' },
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
      })
      if (!res.ok) throw Error()
      const row: Reading = await res.json()
      if (controller.signal.aborted) return
      if (row.project !== p.slug) throw Error()
      previous.current = p.slug
      setTarget(p.slug)
      if (cmd.kind === 'open') {
        close()
        window.location.assign(p.href)
        return
      }
      setStamp(new Date(row.measuredAt).toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' }))
      reply(formatReading(row, cmd.kind === 'subscriptions'))
    } catch {
      reply('Jag kunde inte verifiera läget just nu. Kontrollera anslutningen och försök igen.')
    } finally {
      if (request.current === controller) {
        request.current = null
        setBusy(false)
      }
    }
  }
  async function start() {
    const n = ++generation.current
    listenUntil.current = 0
    setListening(true)
    setStatus('Ansluter till Hultgren…')
    try {
      const { projectMicrophone } = await import('@/lib/atlas/voice-pilot/project-local')
      if (generation.current !== n) return
      const mic = projectMicrophone(
        (s) => {
          if (generation.current === n) void ask(s, true)
        },
        (s) => {
          if (generation.current === n) setStatus(s)
        },
        (s) => {
          if (generation.current === n) stop(s)
        },
      )
      session.current = mic
      await mic.start()
    } catch {
      if (generation.current === n) stop('Det gick inte att starta mikrofonen.')
    }
  }
  const link = projects.find((p) => p.slug === target)
  const panel = (
    <section className={css.panel}>
      <header>
        <AudioLines className={listening ? css.active : ''} aria-hidden="true" />
        <h2 id="project-voice-title">Fråga Atlas</h2>
        {!floating && canFloat && (
          <button aria-label="Visa ovanpå andra fönster" onClick={floatPanel}>
            <PictureInPicture2 size={19} />
          </button>
        )}
        <button aria-label="Stäng och avsluta" onClick={close}>
          <X size={20} />
        </button>
      </header>
      <div className={css.grid}>
        {projects.map((p) => (
          <button key={p.slug} aria-pressed={p.slug === target} disabled={busy} onClick={() => ask(p.name)}>
            {p.name}
          </button>
        ))}
      </div>
      <article aria-live="polite">
        {question && <small>{question}</small>}
        <p>{busy ? 'Hämtar projektdata…' : answer}</p>
        {link && (
          <footer>
            <a
              href={link.href}
              onClick={(e) => {
                e.preventDefault()
                close()
                window.location.assign(link.href)
              }}
            >
              Öppna {link.name} ↗
            </a>
            <small>Hämtat {stamp}</small>
          </footer>
        )}
      </article>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void ask(input)
        }}
      >
        <input
          maxLength={200}
          aria-label="Din fråga"
          placeholder="Hur går det för The Prompt?"
          value={input}
          onChange={(e) => setInput(e.target.value)}
        />
        <button aria-label="Fråga" type="submit" disabled={!input.trim() || busy}>
          <ArrowUp size={19} />
        </button>
      </form>
      {local && (
        <>
          <label>
            <input
              type="checkbox"
              checked={wake}
              disabled={listening}
              onChange={(e) => setWake(e.target.checked)}
            />{' '}
            Börja med ”Hej Atlas”
          </label>
          <button
            className={css.mic}
            disabled={busy && !listening}
            onClick={() => (listening ? stop() : void start())}
          >
            {listening ? <MicOff size={17} /> : <Mic size={17} />}
            {listening ? 'Stäng av mikrofonen' : 'Starta lokal röst'}
          </button>
          <small>
            Lokalt tal på parkopplad dator i upp till 10 minuter. Bara projektvalet skickas till Omnira. Ställ
            följdfrågor direkt.
          </small>
        </>
      )}
      {status && <small role="status">{status}</small>}
    </section>
  )
  return (
    <>
      <button
        className={css.launch}
        onClick={() => {
          if (floating) {
            floating.focus()
            return
          }
          onActive(true)
          setOpen(true)
        }}
      >
        <AudioLines size={17} />
        Fråga Atlas
      </button>
      {open &&
        (floating ? (
          createPortal(panel, floating.document.body)
        ) : (
          <dialog ref={dialog} className={css.dialog} aria-labelledby="project-voice-title" onCancel={close}>
            {panel}
          </dialog>
        ))}
    </>
  )
}
