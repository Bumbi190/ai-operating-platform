'use client'

import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type RefObject } from 'react'
import { useSearchParams } from 'next/navigation'
import { ArrowRight, AudioLines, Mic, MicOff, Phone, PhoneOff, Square } from 'lucide-react'
import { useAtlas, useAtlasAudioLevel } from '@/lib/atlas/runtime'
import {
  ATLAS_ORB_STATE_CHIP_LABELS,
  ATLAS_ORB_STATE_LABELS,
  isAtlasOrbState,
  resolveAtlasOrbState,
} from '@/lib/atlas/orb-state'
import { OPERATOR_NAME } from '@/lib/atlas/identity'
import { AtlasFace } from './AtlasFace'
import { AtlasResponseMarkdown } from './AtlasResponseMarkdown'
import { AtlasProjectVoice, AtlasProjectVoiceButton } from './AtlasProjectVoice'
import { useLivePanel } from './AtlasLiveContext'
import { AtlasDialButton } from './AtlasDialButton'
import { AtlasGeminiOwnerEntry } from './AtlasGeminiOwnerEntry'
import styles from './AtlasHomeVNext.module.css'

/**
 * Writes the playback audio level into `--atlas-audio-level` on the command
 * core. It subscribes on its own, so the per-frame level re-renders this
 * null component only — never the face, the composer or the identity column.
 * `override` is the dev-only review harness (see below); it never reaches a
 * production build.
 */
function AtlasAudioLevelBridge({ target, override }: { target: RefObject<HTMLElement>; override: number | null }) {
  const level = useAtlasAudioLevel()
  const value = override ?? level
  useEffect(() => {
    target.current?.style.setProperty('--atlas-audio-level', Math.min(1, Math.max(0, value)).toFixed(3))
  }, [target, value])
  return null
}

/**
 * Atlas Home's command core: the face, the identity column, and the composer.
 *
 * This is the single runtime owner of Atlas's visible state on this page. It
 * reads the live runtime once, resolves it through `resolveAtlasOrbState`, and
 * hands the result down; the face and the chip only display it.
 */
export function AtlasCommandCore({ readOnly = false, voiceHref, projectVoice = false, geminiOwnerPreview = false }: { readOnly?: boolean; voiceHref?: string; projectVoice?: boolean; geminiOwnerPreview?: boolean }) {
  const atlas = useAtlas()
  const host = useLivePanel()
  const [localPanel,setLocalActive]=useState(false)
  const localActive = localPanel || !!host?.active
  const [geminiActive,setGeminiActive]=useState(false)
  const showGeminiTrial=geminiOwnerPreview && !readOnly
  const searchParams = useSearchParams()
  const unified=projectVoice&&!readOnly
  const dial=!readOnly&&showGeminiTrial?host?.dial:undefined
  const launch=useRef<HTMLButtonElement>(null)
  const opened=useRef(false)
  const autoOpen=searchParams.get('live')==='1'
  useEffect(()=>{
    // A deep link may show the call button. It must never start paid audio.
    if(dial||!autoOpen){opened.current=false;return}
    if(unified&&!opened.current&&launch.current){
      opened.current=true
      launch.current.click()
    }
  },[unified,autoOpen,dial])
  const coreRef = useRef<HTMLElement>(null)
  const [message, setMessage] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [observerAnswer, setObserverAnswer] = useState('')
  const [observerError, setObserverError] = useState('')
  // A managed call stays active while its microphone is muted; that is not a pending start.
  const voicePending = !atlas.voiceConversationAvailable && atlas.isSessionActive && atlas.voicePhase === 'idle'
  const busy = submitting || atlas.voicePhase === 'thinking'
  const textBusy = localActive || geminiActive || busy || atlas.voicePhase === 'listening' || atlas.voicePhase === 'speaking'
  const runtimeOrbState = resolveAtlasOrbState({
    voicePhase: atlas.voicePhase,
    executing: atlas.execution,
    awaitingApproval: atlas.awaitingApproval,
    warning: atlas.warning,
  })
  // Isolated visual QA harness (`?orbPreview=<state>`, `?orbAudio=0..1`). Next
  // replaces NODE_ENV at build time, so both parameters are dead code in a
  // production build: an operator can never see or set a previewed state, and
  // the runtime signals are never touched — the preview only replaces what
  // this one page DRAWS.
  const previewState = process.env.NODE_ENV === 'development'
    ? searchParams.get('orbPreview')
    : null
  const orbState = isAtlasOrbState(previewState) ? previewState : runtimeOrbState
  const previewAudioRaw = process.env.NODE_ENV === 'development' ? searchParams.get('orbAudio') : null
  const previewAudio = previewAudioRaw !== null && Number.isFinite(Number(previewAudioRaw)) ? Number(previewAudioRaw) : null
  const stateDescription = ATLAS_ORB_STATE_LABELS[orbState]

  function handleVoiceToggle(event:{isTrusted:boolean}) {
    if (geminiActive || localActive) return
    if (readOnly) return
    if(dial){dial(event);return}
    if(unified){launch.current?.click();return}
    if (atlas.voiceConversationAvailable) {
      // The phone always rings/hangs up; voice interruption has its own mute control.
      if (atlas.isSessionActive) atlas.deactivate()
      else atlas.activate()
      return
    }
    if (atlas.voicePhase === 'speaking') {
      atlas.stopAudio()
      return
    }
    if (atlas.voicePhase === 'listening') {
      atlas.deactivate()
      return
    }
    if (voicePending) { atlas.deactivate(); return }
    if (!busy) atlas.activate()
  }

  async function submitMessage() {
    const text = message.trim()
    if (!text || textBusy) return
    setSubmitting(true)
    setMessage('')
    try {
      if (readOnly) {
        setObserverAnswer('')
        setObserverError('')
        const response = await fetch('/api/organization/atlas', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ question: text }),
        })
        if (!response.ok) throw Error('Atlas unavailable')
        const result: { answer?: string } = await response.json()
        setObserverAnswer(result.answer ?? 'Inget svar kunde formuleras.')
      } else {
        await atlas.sendMessage(text)
      }
    } catch {
      if (readOnly) setObserverError('Atlas kan inte svara just nu.')
    } finally {
      setSubmitting(false)
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void submitMessage()
  }

  function handleComposerKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault()
      void submitMessage()
    }
  }

  const voiceLabel = atlas.voiceConversationAvailable
    ? atlas.isSessionActive ? 'Lägg på röstsamtalet med Nova' : 'Ring Nova'
    : atlas.voicePhase === 'listening'
    ? 'Stäng av mikrofonen'
    : atlas.voicePhase === 'speaking' ? 'Avbryt svaret' : voicePending ? 'Avbryt röststart' : 'Starta röstläge'

  return (
    <section ref={coreRef} className={styles.commandCore} aria-labelledby="atlas-vnext-title" data-state={orbState}>
      <AtlasAudioLevelBridge target={coreRef} override={previewAudio} />
      <div className={styles.faceControl}>
      <AtlasFace state={orbState} />

      {/* The forehead core is Atlas's own control: it starts and stops voice,
          as the orb did. Invisible until focused or hovered. */}
      <button
        type="button"
        className={styles.faceCore}
        onClick={handleVoiceToggle}
        disabled={readOnly || (!atlas.voiceConversationAvailable && busy && atlas.voicePhase !== 'speaking')}
        aria-label={dial?'Ring Atlas Live':unified?'Öppna Atlas Live':atlas.voiceConversationAvailable ? voiceLabel
          : atlas.voicePhase === 'speaking' ? 'Avbryt Atlas svar'
          : atlas.isSessionActive ? 'Avsluta Atlas röstsamtal' : 'Aktivera Atlas röst'}
        aria-describedby="atlas-state-description"
      />
      </div>

      <div className={styles.identityBlock}>
        <p className={styles.eyebrow}>Hej {OPERATOR_NAME}.</p>
        <h1 id="atlas-vnext-title" className={styles.title}>Atlas</h1>
        <p className={styles.statusChip} data-state={orbState}>
          <span className={styles.statusDot} aria-hidden="true" />
          <span>{ATLAS_ORB_STATE_CHIP_LABELS[orbState]}</span>
        </p>
        <span id="atlas-state-description" className={styles.visuallyHidden} aria-live="polite">
          Atlas status: {stateDescription}.
        </span>
        <p className={styles.lead}>Din centrala intelligens.</p>
        <p className={styles.supportingLine}>
          Jag förstår, analyserar och agerar över hela Omnira.
        </p>
        <ul className={styles.pillars} aria-label="Atlas arbetssätt">
          <li>Insikt</li>
          <li>Samband</li>
          <li data-quiet="true">Handling</li>
        </ul>
      </div>

      <div className={styles.dialogue} aria-live="polite">
        {dial && host && !host.active && <AtlasDialButton dial={dial} local={host.launch} />}
        {!dial && unified && (host && showGeminiTrial ? (
          <AtlasProjectVoiceButton trigger={launch} onClick={host.launch} />
        ) : (
          <AtlasProjectVoice
            trigger={launch}
            gemini={showGeminiTrial}
            onActive={active => { if (active) atlas.deactivate(); setLocalActive(active) }}
            onOpenProject={async slug => { atlas.openWorkspace('/projects/' + encodeURIComponent(slug)); return true }}
          />
        ))}
        {!dial && !unified && showGeminiTrial && !localActive && <AtlasGeminiOwnerEntry onActive={active=>{if(active)atlas.deactivate();setGeminiActive(active)}} />}
        {!readOnly && voicePending ? (
          <p className={styles.runtimeDetail} role="status">Väntar på mikrofonen. Tillåt mikrofonåtkomst om webbläsaren frågar, eller avbryt röststarten för att skriva.</p>
        ) : null}
        {atlas.transcript && atlas.voicePhase === 'listening' ? (
          <p className={styles.transcript}>{atlas.transcript}</p>
        ) : null}
        {(readOnly ? observerAnswer : atlas.response) ? (
          <div className={styles.responsePanel}>
            <div className={styles.responseHeading}>
              <span>Atlas</span>
              {atlas.perf ? <span className={styles.performance}>{atlas.perf}</span> : null}
            </div>
            <AtlasResponseMarkdown
              className={styles.responseMarkdown}
              text={readOnly ? observerAnswer : atlas.response}
            />
            {!readOnly && atlas.conversationId && atlas.voicePhase === 'idle' ? (
              <button
                type="button"
                className={styles.openConversation}
                onClick={() => atlas.openWorkspace(`/chat/${atlas.conversationId}`)}
              >
                Öppna samtalet
              </button>
            ) : null}
          </div>
        ) : null}
        {readOnly && observerError ? <p role="alert" className={styles.runtimeDetail}>{observerError}</p> : null}
        {!readOnly && atlas.awaitingApproval?.detail ? (
          <p className={styles.runtimeDetail} role="status">{atlas.awaitingApproval.detail}</p>
        ) : null}
        {!readOnly && atlas.warning?.detail ? (
          <div className={styles.runtimeNotice} role="alert">
            <span className={styles.runtimeNoticeDot} aria-hidden="true" />
            <p>{atlas.warning.detail}</p>
          </div>
        ) : null}
      </div>

      <form className={styles.composer} onSubmit={handleSubmit}>
        {unified || dial ? (
          <button type="button" className={styles.voiceButton} onClick={handleVoiceToggle} disabled={localActive} aria-label={dial?'Ring Atlas Live med mikrofon':'Öppna röstsamtal i Atlas Live'}><AudioLines size={20} aria-hidden="true" /></button>
        ) : showGeminiTrial ? (
          <span className={styles.liveTrialComposerMarker} aria-hidden="true"><AudioLines size={20} /></span>
        ) : (
          <button
          type="button"
          className={styles.voiceButton}
          onClick={handleVoiceToggle}
          disabled={geminiActive || (busy && !atlas.voiceConversationAvailable) || readOnly}
          aria-label={readOnly ? 'Röstläge är avstängt för Collaborator' : voiceLabel}
          data-active={atlas.voiceConversationAvailable ? atlas.isSessionActive || undefined : (atlas.voicePhase === 'listening' || atlas.voicePhase === 'speaking' || undefined)}
        >
          {atlas.voiceConversationAvailable
            ? (atlas.isSessionActive ? <PhoneOff size={19} /> : <Phone size={19} />)
            : atlas.voicePhase === 'listening' ? <MicOff size={19} /> : atlas.voicePhase === 'speaking' ? <Square size={16} /> : <Mic size={19} />}
        </button>
        )}
        <textarea
          value={message}
          onChange={(event) => setMessage(event.target.value)}
          onKeyDown={handleComposerKeyDown}
          placeholder="Starta en konversation med Atlas…"
          aria-label="Meddelande till Atlas"
          aria-describedby="atlas-composer-hint"
          rows={1}
          disabled={textBusy}
        />
        <button
          type="submit"
          className={styles.sendButton}
          disabled={textBusy || !message.trim()}
          aria-label="Skicka till Atlas"
        >
          <ArrowRight size={20} strokeWidth={2.2} />
        </button>
        <span id="atlas-composer-hint" className={styles.visuallyHidden}>
          Enter skickar · Skift + Enter ger ny rad
        </span>
      </form>
    </section>
  )
}
