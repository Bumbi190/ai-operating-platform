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
import { DesktopVoice, desktopCommand, pairingMessage } from '@/lib/atlas/voice-pilot/desktop-voice'
import { AtlasGeminiOwnerEntry, type DirectDial } from './AtlasGeminiOwnerEntry'
import { isGeneralQuestion, type LiveUplink } from '@/lib/atlas/voice-pilot/live-turn'
import css from './AtlasProjectVoice.module.css'

type PiP = { requestWindow(options: { width: number; height: number }): Promise<Window> }
const advice =
  'Fråga om en körning, väntande beslut eller prenumerationer. Säg ”öppna GainPilot” för att gå till projektet.'
export function AtlasProjectVoiceButton({ trigger, onClick }: {
  trigger?: React.RefObject<HTMLButtonElement>
  onClick: () => void
}) {
  return (
    <button type="button" ref={trigger} className={css.launch} onClick={onClick}>
      <AudioLines size={17} />
      Atlas Live
    </button>
  )
}

export function AtlasProjectVoice({
  onActive,
  gemini = false,
  hosted = false,
  onDirectDial,
  onOpenProject,
  trigger,
}: {
  onActive: (active: boolean) => void
  gemini?: boolean
  hosted?: boolean
  onDirectDial?: DirectDial['start']
  onOpenProject: (slug: string) => Promise<boolean>
  trigger?: React.RefObject<HTMLButtonElement>
}) {
  const [exhausted, setExhausted] = useState(false)
  const [assistant, setAssistant] = useState<boolean | null>(null)
  const [cloud, setCloud] = useState(true)
  const [inCall, setInCall] = useState(false)
  const [ready, setReady] = useState(false)
  const uplink = useRef<LiveUplink | null>(null)
  const cancel = useRef<(() => void) | null>(null)
  function endRemote() {
    cancel.current?.()
    cancel.current = null
    uplink.current = null
    setInCall(false)
    setReady(false)
  }
  const [open, setOpen] = useState(hosted)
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
  const desktop = useRef<DesktopVoice | null>(null)
  const [connected, setConnected] = useState(false)
  const [pairing, setPairing] = useState(0)
  const [hint, setHint] = useState('')
  const locked = inCall && (!ready || !listening)
  const calling = inCall || listening
  const disabled = busy || locked || !!pairing
  function release() {
    desktop.current?.close()
    desktop.current = null
    setConnected(false)
    setPairing(0)
    setHint('')
    setAnswer(advice)
    setQuestion('')
    setInput('')
    setTarget('')
  }
  async function connect() {
    if (desktop.current || calling) return
    const bridge = new DesktopVoice()
    desktop.current = bridge
    const code = 100000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 900000)
    setPairing(code)
    setHint('')
    try {
      await bridge.connect(code, () => {
        if (desktop.current === bridge) stop('Dator och mejl har kopplats från.')
      })
      if (desktop.current !== bridge) return
      setConnected(true)
      setPairing(0)
    } catch (error) {
      if (desktop.current !== bridge) return
      release()
      setHint(pairingMessage(error))
    }
  }
  async function arm() {
    const bridge = desktop.current
    if (!bridge) return
    try {
      const armed = await bridge.arm()
      if (desktop.current === bridge)
        setHint(
          armed
            ? 'Klicka på tillägget Atlas – läs mejl i varje vald Gmail- eller Strato-flik inom 90 sekunder. Välj sedan en inkorg med rösten eller knapparna.'
            : 'Ladda tillägget från Atlas-Desktop → mejl i Brave. Ladda sedan om Omnira.',
        )
    } catch {
      if (desktop.current === bridge) stop('Anslut Hultgren igen.')
    }
  }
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
      stop()
      pip.current?.close()
    }
    window.addEventListener('pagehide', leave)
    return () => {
      window.removeEventListener('pagehide', leave)
      leave()
    }
  }, [])
  useEffect(() => {
    const node = dialog.current
    if (!node || !open || floating) return
    // Switch the same dialog to nonmodal display without remounting its audio tree.
    if (node.open) node.close()
    if (calling) node.show()
    else node.showModal()
  }, [open, floating, calling])
  function stop(message = '') {
    endRemote()
    release()
    generation.current++
    session.current?.stop()
    session.current = null
    request.current?.abort()
    request.current = null
    setBusy(false)
    setListening(false)
    previous.current = ''
    setStatus(message)
    listenUntil.current = 0
  }
  function close() {
    stop()
    setOpen(false)
    setExhausted(false)
    setCloud(true)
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
  async function ask(raw: string, voice = false, pcm?: Uint8Array) {
    if (request.current || !raw.trim() || raw.length > 200) return
    let text = raw.trim().slice(0, 200)
    if (voice && (wake || uplink.current)) {
      const phrase = wakePhrase(text, !!uplink.current || Date.now() <= listenUntil.current)
      if (!phrase) {
        if (connected) setAnswer('Jag hörde inte Atlas i början. Prova ”Hej Atlas, öppna kalkylatorn”.')
        return
      }
      text = phrase
    }
    if (voice && pcm && uplink.current && isGeneralQuestion(raw, previous.current)) {
      desktop.current?.forget()
      previous.current = ''
      setTarget('')
      setQuestion(text)
      setAnswer(
        uplink.current(pcm)
          ? 'Atlas svarar med Gemini.'
          : 'Gemini kan inte ta fler frågor nu. Du kan fortsätta med projekt, dator och mejl.',
      )
      return
    }
    const action = desktopCommand(raw)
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
      if (action !== null) {
        previous.current = ''
        if (voice && !wakePhrase(raw.trim(), false)) return reply('Börja med Hej Atlas för dator och mejl.')
        const bridge = desktop.current
        if (!bridge) return reply('Välj Anslut Hultgren i panelen först.')
        try {
          const answer = await bridge.perform(action)
          if (desktop.current === bridge) reply(answer)
        } catch {
          if (desktop.current === bridge)
            reply('Kunde inte bekräfta kommandot. Kontrollera anslutningen och vald inkorg.')
        }
        return
      }
      desktop.current?.forget()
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
        const shown = await onOpenProject(p.slug)
        if (controller.signal.aborted) return
        if (shown && !voice && !calling) close()
        else reply(shown ? p.name + ' är öppet.' : 'Jag kunde inte öppna projektet.')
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
  async function start(shared = false) {
    const n = ++generation.current
    listenUntil.current = 0
    setListening(true)
    setStatus('Ansluter till Hultgren…')
    try {
      const { projectMicrophone } = await import('@/lib/atlas/voice-pilot/project-local')
      if (generation.current !== n) return
      const mic = projectMicrophone(
        (s, pcm) => {
          if (generation.current === n) void ask(s, true, pcm)
        },
        (s) => {
          if (generation.current === n) setStatus(s)
        },
        (s) => {
          if (generation.current === n) stop(s)
        },
      )
      session.current = mic
      if (shared) mic.pauseForLive(true)
      await mic.start()
      if (generation.current === n) {
        if (!shared) mic.speak('Hej André, det är Atlas. Vad vill du göra idag?')
        return mic
      }
    } catch {
      if (generation.current === n) stop('Det gick inte att starta mikrofonen.')
    }
  }
  const link = projects.find((p) => p.slug === target)
  const panel = (
    <section className={css.panel}>
      <header>
        <AudioLines className={calling ? css.active : ''} aria-hidden="true" />
        <h2 id="project-voice-title">{onDirectDial?'Lokalt på Hultgren':'Atlas Live'}</h2>
        {!floating && canFloat && !calling && !pairing && (
          <button aria-label="Visa ovanpå andra fönster" onClick={floatPanel}>
            <PictureInPicture2 size={19} />
          </button>
        )}
        <button aria-label="Stäng och avsluta" onClick={close}>
          <X size={20} />
        </button>
      </header>
      {onDirectDial && !calling && (
        <button type="button" className={css.launch} onClick={event => onDirectDial(event)}>
          <AudioLines size={17} aria-hidden="true" /> Starta samtal med Gemini
        </button>
      )}
      {local && (!gemini || assistant === false || !cloud || connected) && (!calling || connected) && (
        <div className={css.desktop}>
          {connected ? (
            <>
              <strong>Hultgren är ansluten</strong>
              <small>
                Börja med ”Hej Atlas” för dator och mejl. När du startar kan Windows också be om tillgång till
                den lokala rösten.
              </small>
            </>
          ) : pairing ? (
            <>
              <strong role="status">Godkänn kod {pairing} på Hultgren</strong>
              <small>
                Jämför koden med rutan ”Atlas på Hultgren” i Windows inom en minut. Välj Nej om koderna
                skiljer sig.
              </small>
              <button onClick={() => stop()}>Avbryt</button>
            </>
          ) : (
            <>
              <button disabled={disabled || calling} onClick={connect}>
                Anslut Hultgren
              </button>
              <small>
                Anslut före samtalet för dator och mejl. Jämför koden i Windows. Alla inom hörhåll kan ge
                kommandon.
              </small>
            </>
          )}
          {!connected && hint && <small role="status">{hint}</small>}
        </div>
      )}

      {exhausted && !calling && (
        <small role="status">
          Geminis sex demosamtal är använda. Atlas Live fungerar lokalt för projekt, dator och mejl. Allmänna
          frågor är pausade.
        </small>
      )}
      {local && gemini && !exhausted && !calling && (
        <label>
          <input type="checkbox" checked={cloud} onChange={(e) => setCloud(e.target.checked)} />
          {assistant ? 'Använd Gemini Live (avmarkera för lokalt läge på Hultgren)' : 'Använd Gemini Live'}
        </label>
      )}
      {!calling && gemini && cloud && assistant === false && (
        <small>
          {connected
            ? 'Allmänna röstfrågor skickas till Gemini. Dator, projekt och mejl hanteras separat. När Gemini avslutas fortsätter Atlas lokalt i upp till tio minuter.'
            : 'Samtalsljudet går till Gemini. För lokala datorfunktioner och läsning av din inkorg behöver du ansluta Hultgren före start.'}
        </small>
      )}
      {gemini && cloud && (
        <AtlasGeminiOwnerEntry
          onActive={setInCall}
          call={{
            onAssistant: setAssistant,
            onExhausted: () => {
              setExhausted(true)
              setCloud(false)
            },
            startLocal: connected ? () => start(true) : undefined,
            startWithoutGemini: connected ? () => void start() : undefined,
            uplink,
            cancel,
            disabled: busy || !!pairing,
            localRunning: listening,
            onReady: setReady,
            hangup: () => stop('Atlas Live är avslutat.'),
          }}
        />
      )}
      {local && (!gemini || !cloud) && !listening && !pairing && (
        <>
          <label>
            <input type="checkbox" checked={wake} onChange={(e) => setWake(e.target.checked)} /> Börja med
            ”Hej Atlas”
          </label>
          <button className={css.mic} disabled={disabled} onClick={() => void start()}>
            <Mic size={17} />
            Starta Atlas Live
          </button>
          <small>
            Lokalt på Hultgren i högst tio minuter. Omnira kontrollerar åtkomst och hämtar vald projektdata
            eller sparade Strato-mejl.
          </small>
        </>
      )}
      {listening && !inCall && (
        <button className={css.mic} onClick={() => stop('Atlas Live är avslutat.')}>
          <MicOff size={17} />
          Avsluta Atlas Live
        </button>
      )}
      {status && (!inCall || ready || status.startsWith('Godkänn')) && <small role="status">{status}</small>}
      {connected && (
        <div className={css.desktop}>
          <small>Prova ”öppna kalkylatorn”, ”höj volymen”, ”läs nummer två” eller ”läs vidare”.</small>
          <button disabled={disabled} onClick={arm}>
            Koppla mejlflikar
          </button>
          {hint && <small role="status">{hint}</small>}
          <small>
            Gmail hör till ”läs min privata inkorg” och Strato till ”läs mina jobbmejl”. Andra i rummet kan
            höra mejlen.
          </small>
          <div className={css.grid}>
            <button disabled={disabled} onClick={() => ask('Läs Gmail')}>
              Läs Gmail
            </button>
            <button disabled={disabled} onClick={() => ask('Läs Strato')}>
              Läs Strato
            </button>
          </div>
          <button disabled={disabled} onClick={() => ask('Läs Handlarbörsens mejl')}>
            Handlarbörsens sparade mejl
          </button>
          {!calling && <button onClick={() => stop('Dator och mejl har kopplats från.')}>Koppla från</button>}
        </div>
      )}
      {(!inCall || connected) && (
        <>
          <div className={css.grid}>
            {projects.map((p) => (
              <button
                key={p.slug}
                aria-pressed={p.slug === target}
                disabled={disabled}
                onClick={() => ask(p.name)}
              >
                {p.name}
              </button>
            ))}
          </div>
          <article aria-live="polite">
            {question && <small>{question}</small>}
            <p>{busy ? 'Väntar på svar…' : answer}</p>
            {link && (
              <footer>
                <a
                  href={link.href}
                  onClick={(e) => {
                    e.preventDefault()
                    void onOpenProject(link.slug).then(shown => {
                      if (!shown) setStatus('Jag kunde inte öppna projektet.')
                      else if (!calling) close()
                    })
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
            <button aria-label="Fråga" type="submit" disabled={!input.trim() || disabled}>
              <ArrowUp size={19} />
            </button>
          </form>
        </>
      )}
    </section>
  )
  return (
    <>
      {!hosted && (
        <AtlasProjectVoiceButton
          trigger={trigger}
          onClick={() => {
            if (floating) {
              floating.focus()
              return
            }
            onActive(true)
            setOpen(true)
          }}
        />
      )}
      {open &&
        (floating ? (
          createPortal(panel, floating.document.body)
        ) : (
          <dialog ref={dialog} className={css.dialog} data-calling={calling || undefined}
            aria-labelledby="project-voice-title" onCancel={close}>
            {panel}
          </dialog>
        ))}
    </>
  )
}
