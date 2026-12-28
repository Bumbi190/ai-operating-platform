'use client'
import { createPortal } from 'react-dom'
import { useEffect, useRef, useState } from 'react'
import css from './StudioCalls.module.css'

const answers = [
  'Inget svar',
  'Intresserad',
  'Ring tillbaka',
  'Vill ha offert',
  'Möte bokat',
  'Inte intresserad',
  'Avstå kontakt',
  'Annat svar',
]
type Entry = { at: string; result: string; note: string; next: string }
type Card = {
  id: string
  name: string
  group: string
  phone: string
  thread: string
  script: string
  offer: string
  mail: string
  log: Entry[]
}
const latest = (c: Card) => c.log.find((e) => e.result)
const follow = (c: Card) => c.log.find((e) => e.result || e.next)?.next || ''
const stamp = (date: Date) =>
  date.toLocaleString('sv-SE', { dateStyle: 'short', timeStyle: 'short' })
const stopped = (c: Card) =>
  ['Avstå kontakt', 'Inte intresserad'].includes(latest(c)?.result || '')
function validate(data: unknown): Card[] {
  if (
    !Array.isArray(data) ||
    data.length > 500 ||
    new Set(data.map((c) => c.id)).size !== data.length
  )
    throw Error()
  for (const c of data) {
    if (
      ![
        'id',
        'name',
        'group',
        'phone',
        'thread',
        'script',
        'offer',
        'mail',
      ].every((k) => typeof c[k] === 'string') ||
      !c.id ||
      !c.name.trim() ||
      !/^\d{0,16}$/.test(c.phone) ||
      !Array.isArray(c.log)
    )
      throw Error()
    for (const e of c.log)
      if (
        !['at', 'note', 'next', 'result'].every(
          (k) => typeof e[k] === 'string',
        ) ||
        !Number.isFinite(Date.parse(e.at)) ||
        (e.next && !Number.isFinite(Date.parse(e.next))) ||
        (e.result && !answers.includes(e.result))
      )
        throw Error()
  }
  return data
}
export function StudioCalls({
  operatorId,
  initial = [],
}: {
  operatorId: string
  initial?: Card[]
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [mounted, mount] = useState(false)
  useEffect(() => {
    mount(true)
  }, [])
  return (
    <>
      <button type="button" onClick={() => dialog.current?.showModal()}>
        Ringlista
      </button>
      {mounted &&
        createPortal(
          <dialog ref={dialog} className={css.panel} aria-label="Ringlista">
            <Board
              key={operatorId}
              storageKey={'studio-calls:v1:' + operatorId}
              initial={initial}
              close={() => dialog.current?.close()}
            />
          </dialog>,
          document.body,
        )}
    </>
  )
}
function Board({
  storageKey,
  initial,
  close,
}: {
  storageKey: string
  initial: Card[]
  close: () => void
}) {
  const [cards, setCards] = useState<Card[]>(initial),
    [id, select] = useState(''),
    [query, search] = useState(''),
    [filter, show] = useState('Alla'),
    [message, say] = useState(''),
    [now, tick] = useState(0)
  const revision = useRef<string | null>(null)
  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey)
      if (raw !== null) setCards(validate(JSON.parse(raw)))
      revision.current = raw
    } catch {
      say(
        'Det gick inte att läsa sparade uppgifter. Kontrollera webbläsarens lagring.',
      )
    }
    tick(Date.now())
    const timer = setInterval(() => tick(Date.now()), 30000)
    return () => clearInterval(timer)
  }, [storageKey])
  function save(value: Card[]) {
    try {
      if (localStorage.getItem(storageKey) !== revision.current) {
        say(
          'Listan ändrades i en annan flik. Kopiera din anteckning och ladda om.',
        )
        return false
      }
      const raw = JSON.stringify(value)
      localStorage.setItem(storageKey, raw)
      revision.current = raw
      setCards(value)
      tick(Date.now())
      say('Sparat i den här webbläsaren.')
      return true
    } catch {
      say('Kunde inte spara. Kontrollera ledigt utrymme och lokal lagring.')
      return false
    }
  }
  function backup() {
    const a = document.createElement('a')
    a.download = 'Omnira-samtal-' + Date.now() + '.json'
    a.href = URL.createObjectURL(
      new Blob([JSON.stringify(cards)], { type: 'application/json' }),
    )
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 10000)
  }
  const active = cards.find((c) => c.id === id)
  const due = (c: Card) => Date.parse(follow(c)) <= now
  const filters: Record<string, (c: Card) => boolean> = {
    Alla: () => true,
    'Att ringa': (c) =>
      !latest(c) && !follow(c) && c.group !== 'Kontrollera utskick',
    Ringda: (c) => !!latest(c),
    Återuppringning: (c) => !!follow(c),
    'Dags nu': due,
    Kontrollera: (c) => c.group === 'Kontrollera utskick' && !latest(c),
  }
  const list = cards
    .filter(
      (c) =>
        filters[filter](c) &&
        [c.name, c.thread, c.phone, ...c.log.map((e) => e.note)]
          .join(' ')
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
    )
    .sort((a, b) => (follow(a) || 'z').localeCompare(follow(b) || 'z'))
  return (
    <div className={css.body}>
      <div className={css.row}>
        <b>OMNIRA　/　STUDIO</b>
        <button type="button" onClick={close}>
          Stäng
        </button>
      </div>
      <div role="status">{message}</div>
      {active ? (
        <Customer
          key={active.id}
          c={active}
          back={() => {
            select('')
            say('')
          }}
          save={(entry) =>
            save(
              cards.map((c) =>
                c.id === id ? { ...c, log: [entry, ...c.log] } : c,
              ),
            )
          }
        />
      ) : (
        <>
          <h2>Ringlista</h2>
          <p>
            {cards.filter(latest).length} av {cards.length} ringda ·{' '}
            {cards.filter(due).length} att återkomma till nu
          </p>
          <div className={css.row}>
            <input
              aria-label="Sök"
              placeholder="Företag, telefon eller kommentar"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
            <select
              aria-label="Urval"
              value={filter}
              onChange={(e) => show(e.target.value)}
            >
              {Object.keys(filters).map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
          </div>
          {list.map((c) => (
            <button
              type="button"
              className={css.card}
              key={c.id}
              onClick={() => {
                select(c.id)
                say('')
                document
                  .querySelector('dialog[open].' + css.panel)
                  ?.scrollTo(0, 0)
              }}
            >
              <strong>
                {latest(c) ? '✓ ' : ''}
                {c.name}
              </strong>
              <span>
                {latest(c)?.result || c.group}{' '}
                {follow(c) && (
                  <b>
                    {' '}
                    · {due(c) ? 'Dags nu' : 'Ring igen'}{' '}
                    {stamp(new Date(follow(c)))}
                  </b>
                )}
              </span>
            </button>
          ))}
          {!list.length && (
            <p>
              {cards.length
                ? 'Inga träffar.'
                : 'Importera Omnira-Kunder.json för att öppna kundkorten.'}
            </p>
          )}
          <hr />
          <p>
            Sparas lokalt för ditt konto på denna enhet. Exportera en
            säkerhetskopia före byte av enhet eller rensning. Ingen automatisk
            synk eller avisering.
          </p>
          {cards.length > 0 && (
            <button type="button" onClick={backup}>
              Exportera säkerhetskopia
            </button>
          )}
          <label>
            Importera kundlista eller säkerhetskopia
            <input
              type="file"
              accept=".json"
              onChange={async (e) => {
                const file = e.target.files?.[0]
                e.target.value = ''
                if (!file) return
                try {
                  if (file.size > 5000000) throw Error()
                  const incoming = validate(JSON.parse(await file.text()))
                  if (!incoming.length) throw Error()
                  if (
                    cards.length &&
                    !confirm(
                      'Ersätta nuvarande lista och historik med ' +
                        incoming.length +
                        ' kundkort? Exportera först om du vill behålla nuvarande data.',
                    )
                  )
                    return
                  if (save(incoming)) {
                    search('')
                    show('Alla')
                    select('')
                  }
                } catch {
                  say('Ogiltig kundlista. Välj en JSON-fil från ringlistan.')
                }
              }}
            />
          </label>
        </>
      )}
    </div>
  )
}
function Customer({
  c,
  back,
  save,
}: {
  c: Card
  back: () => void
  save: (e: Entry) => boolean
}) {
  const [note, write] = useState(''),
    [answer, set] = useState(''),
    [next, plan] = useState(''),
    [error, warn] = useState('')
  const locked = stopped(c)
  return (
    <>
      <button
        type="button"
        onClick={() => {
          if (
            !(note || answer || next) ||
            confirm('Lämna utan att spara utkastet?')
          )
            back()
        }}
      >
        ← Alla kunder
      </button>
      <h2>{c.name}</h2>
      <p>
        {c.group} · Sök i STRATO efter {c.thread}. Kontrollera utskick, svar och
        pris innan kontakt.
      </p>
      {locked ? (
        <b>Avstå kontakt</b>
      ) : c.phone ? (
        <a href={'tel:' + c.phone}>Ring {c.phone}</a>
      ) : (
        <b>Telefon saknas</b>
      )}
      {follow(c) && <p>Ring igen {stamp(new Date(follow(c)))}</p>}
      <h3>Samtalsmanus</h3>
      <p>{c.script}</p>
      <details>
        <summary>Erbjudande och mejlutkast</summary>
        <p>{c.offer}</p>
        <p>{c.mail}</p>
      </details>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (!note.trim() && !answer && !next)
            return warn('Ange svar, kommentar eller tid.')
          if (next && Date.parse(next) <= Date.now())
            return warn('Välj en tid i framtiden.')
          if (
            save({
              at: new Date().toISOString(),
              note: note.trim(),
              result: answer,
              next: next ? new Date(next).toISOString() : '',
            })
          ) {
            write('')
            set('')
            plan('')
            warn('')
          }
        }}
      >
        <h3>Registrera</h3>
        <label>
          Samtalsresultat
          <select
            value={answer}
            onChange={(e) => {
              set(e.target.value)
              if (
                ['Inte intresserad', 'Avstå kontakt'].includes(e.target.value)
              )
                plan('')
            }}
          >
            <option value="">Enbart kommentar eller planering</option>
            {answers.map((a) => (
              <option key={a}>{a}</option>
            ))}
          </select>
        </label>
        <label>
          Kommentar
          <textarea
            rows={3}
            value={note}
            onChange={(e) => write(e.target.value)}
            placeholder="Vem pratade du med? Vad kom ni överens om?"
          />
        </label>
        {!['Inte intresserad', 'Avstå kontakt'].includes(answer) &&
          (!locked || answer) && (
            <label>
              Återuppringning · lokal tid
              <input
                type="datetime-local"
                value={next}
                required={answer === 'Ring tillbaka'}
                onChange={(e) => plan(e.target.value)}
              />
            </label>
          )}
        {answer && follow(c) && !next && (
          <p>Det nya samtalet avslutar tidigare återuppringning.</p>
        )}
        <button type="submit">
          {answer ? 'Markera ringd och spara' : 'Spara utan samtal'}
        </button>
        <span role="alert">{error}</span>
      </form>
      <h3>Historik · {c.log.filter((e) => e.result).length} samtal</h3>
      {c.log.map((e) => (
        <div key={e.at}>
          <strong>
            {stamp(new Date(e.at))} · {e.result || 'Anteckning'}
          </strong>
          <p>
            {e.note}
            {e.next ? '\nÅteruppringning ' + stamp(new Date(e.next)) : ''}
          </p>
        </div>
      ))}
    </>
  )
}
