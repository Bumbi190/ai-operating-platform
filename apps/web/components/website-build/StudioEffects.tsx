'use client'
import {
  createContext,
  useContext,
  useEffect,
  useState,
  useMemo,
  type ReactNode,
} from 'react'
import {
  base,
  defaults,
  demo,
  presets,
  prepare,
  type Kind,
  type Scene,
  type Settings,
} from '@/lib/website-build/effects/scene'
import { selection, importFrames } from '@/lib/website-build/effects/storage'
import {
  journeyCopy,
  limits,
  recommendJourney,
  planHeadings,
  templates,
  type Theme,
  type Journey,
} from '@/lib/website-build/effects/journey-plan'
import styles from './StudioEffects.module.css'

type State = { scene: Scene | null; busy: boolean; error: boolean }
const empty: State = { scene: null, busy: false, error: false }
type Context = State & {
  brief: string
  name: string
  editable: boolean
  save: (scene: Scene | null) => Promise<void>
  retry: () => void
}
const Effects = createContext<Context | null>(null)
export function useScene() {
  return useContext(Effects)?.scene ?? null
}
export function ProjectEffects({
  projectId,
  brief = '',
  operatorId,
  name,
  disabled,
  children,
}: {
  brief?: string
  projectId?: string
  operatorId: string
  name: string
  disabled: boolean
  children: ReactNode
}) {
  const key = projectId ? JSON.stringify([operatorId, projectId]) : ''
  const [current, update] = useState({ ...empty, key: '' })
  const [attempt, reload] = useState(0)
  const state = current.key === key ? current : { ...empty, busy: true }
  useEffect(() => {
    let live = true
    if (!key) {
      update({ ...empty, key })
      return
    }
    update({ ...empty, key, busy: true })
    selection(key)
      .then(async (s) => (s ? prepare(s) : null))
      .then((scene) => {
        if (live) update({ ...empty, key, scene })
      })
      .catch(() => {
        if (live) update({ ...empty, key, error: true })
      })
    return () => {
      live = false
    }
  }, [key, attempt])
  async function save(scene: Scene | null) {
    if (disabled || !key || state.busy) throw Error('READ_ONLY')
    await selection(key, scene?.settings ?? null)
    update((prev) => (prev.key === key ? { ...empty, key, scene } : prev))
  }
  return (
    <Effects.Provider
      value={{
        ...state,
        brief,
        name,
        editable: !!key && !disabled && !state.busy,
        save,
        retry: () => reload((v) => v + 1),
      }}
    >
      {children}
    </Effects.Provider>
  )
}
export function EffectsPanel() {
  const ctx = useContext(Effects)
  if (!ctx || ctx.busy) return <p role="status">Läser effekter…</p>
  return <Editor ctx={ctx} />
}
function Editor({ ctx }: { ctx: Context }) {
  const suggested = recommendJourney(ctx.brief + ' ' + ctx.name)
  const headings = suggested && planHeadings(ctx.brief)
  function useTemplate(theme: Theme, fromPlan = false) {
    const base =
      draft?.kind === 'journey'
        ? draft
        : defaults('journey', draft?.label ?? ctx.name)
    const copy = journeyCopy(theme)
    if (fromPlan && headings) {
      copy.title = headings.title
      copy.journey.middle = headings.middle
      copy.journey.end = headings.end
      copy.detail = copy.journey.process = copy.journey.result = ''
    }
    change({
      ...base,
      ...copy,
      journey: {
        ...base.journey!,
        middle: copy.journey.middle,
        process: copy.journey.process,
        end: copy.journey.end,
        result: copy.journey.result,
      },
    })
  }
  const [draft, set] = useState<Settings | null>(ctx.scene?.settings ?? null)
  const [example, show] = useState<Scene | null>(ctx.scene)
  const [message, tell] = useState(''),
    [working, lock] = useState(false)
  const [attempt, retry] = useState(0)
  useEffect(() => {
    let live = true
    if (!draft) {
      show(null)
      return
    }
    show((prev) => (prev?.settings.kind === draft.kind ? prev : null))
    if (ctx.scene?.settings === draft) {
      show(ctx.scene)
      return
    }
    const timer = setTimeout(
      () =>
        prepare(draft)
          .then((s) => {
            if (live) show(s)
          })
          .catch(() => {
            if (live) {
              show(null)
              tell('Kunde inte läsa bilderna. Försök igen.')
            }
          }),
      230,
    )
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [draft, attempt, ctx.scene])
  const src = useMemo(() => (example ? demo(example) : ''), [example])
  function change(s: Settings | null) {
    tell('')
    set(s)
  }
  async function apply(scene: Scene | null) {
    lock(true)
    try {
      await ctx.save(scene)
      set(scene?.settings ?? null)
      tell(
        scene
          ? 'Sparad. Öppna Preview för att se startsidan.'
          : 'Effekten är borttagen.',
      )
    } catch {
      tell(
        'Kunde inte spara i den här webbläsaren. Kontrollera lagringsutrymmet.',
      )
    } finally {
      lock(false)
    }
  }
  async function upload(files: File[]) {
    if (!draft || !files.length) return
    lock(true)
    try {
      if (draft.kind === 'journey' && files.length !== 3)
        throw Error('THREE_REQUIRED')
      const single = draft.kind === 'wash' || draft.kind === 'polish'
      if (
        (single && files.length !== 1) ||
        (draft.kind === 'compare' && files.length !== 2)
      ) {
        tell(
          single ? 'Välj en bild.' : 'Välj två bilder med samma proportioner.',
        )
        return
      }
      change({ ...draft, frames: await importFrames(files, single ? 1 : 2) })
    } catch {
      tell(
        draft.kind === 'journey'
          ? 'Välj exakt tre lika proportionerade bilder i PNG, JPEG eller WebP. Max 8 MB per fil och 9 MB totalt efter komprimering.'
          : 'Välj 2–40 lika proportionerade bilder i PNG, JPEG eller WebP. Max 8 MB per fil och 9 MB totalt efter komprimering.',
      )
    } finally {
      lock(false)
    }
  }
  return (
    <section className={styles.panel}>
      <header>
        <small>WebBuilder / Startsida</small>
        <h2>Effekter</h2>
        <p>
          {ctx.scene
            ? 'Aktiv effekt · ' + presets[ctx.scene.settings.kind].name
            : 'Välj en scen och prova den här.'}{' '}
          {ctx.editable
            ? 'Sparas för projektet i den här webbläsaren. Kund-ZIP innehåller bara webbplatsen.'
            : 'Öppna ett redigerbart projekt för att spara.'}
        </p>
      </header>
      {ctx.error && (
        <p role="alert">
          Det sparade valet kunde inte laddas.{' '}
          <button type="button" onClick={ctx.retry}>
            Försök igen
          </button>
        </p>
      )}
      <fieldset disabled={working}>
        <legend>Välj effekt</legend>
        {suggested && !draft && (
          <button
            className={styles.recommendation}
            type="button"
            onClick={() => useTemplate(suggested, true)}
          >
            {headings
              ? 'Prova Bildresa från Atlas plan'
              : 'Prova Bildresa · ' + templates[suggested][0]}
          </button>
        )}
        <div className={styles.choices}>
          {(Object.keys(presets) as Kind[]).map((k) => (
            <button
              type="button"
              key={k}
              aria-pressed={draft?.kind === k}
              onClick={() => {
                if (k === 'journey' && draft?.kind !== k && suggested)
                  return useTemplate(suggested, true)
                if (draft?.kind !== k)
                  change(defaults(k, draft?.label ?? ctx.name))
              }}
            >
              <span
                style={{
                  backgroundImage: 'url(' + base + presets[k].cover + '.webp)',
                }}
              >
                {k === 'product' && <img alt="" src={base + 'frames/0.webp'} />}
              </span>
              {presets[k].name}
            </button>
          ))}
        </div>
        {draft && (
          <>
            {draft.kind === 'journey' && (
              <>
                <h3>Berätta i tre steg</h3>
                <p>
                  Välj en textmall för att ersätta stegens texter. Följ samma
                  motiv genom alla tre bilderna. Låt en färg eller detalj
                  återkomma.
                </p>
                <div className={styles.themes}>
                  {(Object.keys(templates) as Theme[]).map((t) => (
                    <button
                      type="button"
                      key={t}
                      onClick={() => useTemplate(t)}
                    >
                      {templates[t][0]}
                    </button>
                  ))}
                </div>
                {headings && suggested && (
                  <button
                    type="button"
                    onClick={() => useTemplate(suggested, true)}
                  >
                    Hämta rubriker från planen
                  </button>
                )}
                <h4>1 · Utgångsläge</h4>
              </>
            )}
            <div className={styles.fields}>
              {(['label', 'title', 'detail'] as const).map((field, i) => (
                <label key={field}>
                  {
                    [
                      'Kundnamn',
                      'Rubrik',
                      draft.kind === 'drive'
                        ? 'Rubrik vid jämförelse'
                        : 'Beskrivning',
                    ][i]
                  }
                  <input
                    maxLength={[42, 48, draft.kind === 'drive' ? 40 : 90][i]}
                    value={draft[field]}
                    onChange={(e) =>
                      change({ ...draft, [field]: e.target.value })
                    }
                  />
                </label>
              ))}
            </div>
            {draft.kind === 'journey' && draft.journey && (
              <>
                {(
                  [
                    ['2 · Förvandling', ['middle', 'process']],
                    ['3 · Resultat', ['end', 'result']],
                    ['Erbjudande', ['price', 'cta', 'target']],
                  ] as const
                ).map(([name, keys]) => (
                  <div key={name}>
                    <h4>{name}</h4>
                    <div className={styles.fields}>
                      {keys.map((k: keyof Journey) => (
                        <label key={k}>
                          {
                            {
                              middle: 'Rubrik 2',
                              process: 'Beskrivning 2',
                              end: 'Rubrik 3',
                              result: 'Beskrivning 3',
                              price: 'Pris (valfritt)',
                              cta: 'Knapptext',
                              target: 'Avsnittets id (valfritt)',
                            }[k]
                          }
                          <input
                            value={draft.journey![k]}
                            maxLength={limits[k]}
                            onChange={(ev) => {
                              const value = ev.currentTarget.value
                              if (
                                k === 'target' &&
                                value &&
                                !/^[a-zA-Z][a-zA-Z0-9_-]*$/.test(value)
                              )
                                return
                              change({
                                ...draft,
                                journey: { ...draft.journey!, [k]: value },
                              })
                            }}
                          />
                        </label>
                      ))}
                    </div>
                  </div>
                ))}
                <p>
                  Ange t.ex. kontakt utan #. Om id saknas går knappen till
                  sidans första innehåll. Testa länken i Preview. Använd bara
                  bekräftade priser.
                </p>
                <label>
                  Tre egna bilder · {draft.frames ? 'valda' : 'demo med bil'}
                  <input
                    type="file"
                    accept="image/png,image/webp,image/jpeg"
                    multiple
                    onChange={(ev) => {
                      void upload(Array.from(ev.target.files ?? []))
                      ev.target.value = ''
                    }}
                  />
                  <span>
                    Välj tre lika stora bilder med filnamn som börjar med 1, 2
                    och 3. Håll motivet nära mitten. Demobilen visar före och
                    efter med en övergång i mitten.
                  </span>
                </label>
                {draft.frames && (
                  <button
                    type="button"
                    onClick={() => change({ ...draft, frames: undefined })}
                  >
                    Visa demobilen
                  </button>
                )}
              </>
            )}
            {['wash', 'polish', 'compare'].includes(draft.kind) && (
              <>
                <label>
                  {draft.kind === 'compare'
                    ? 'Välj 01 före och 02 efter med samma proportioner'
                    : 'Välj en egen resultatbild'}
                  <input
                    type="file"
                    accept="image/png,image/webp,image/jpeg"
                    multiple={draft.kind === 'compare'}
                    onChange={(ev) => {
                      void upload(Array.from(ev.target.files ?? []))
                      ev.target.value = ''
                    }}
                  />
                </label>
                {draft.frames && (
                  <button
                    type="button"
                    onClick={() => change({ ...draft, frames: undefined })}
                  >
                    Visa demobilder
                  </button>
                )}
              </>
            )}
            {draft.kind === 'product' && (
              <label>
                Egna produktbilder ·{' '}
                {draft.frames ? draft.frames.length + ' bilder' : 'demoflaska'}
                <input
                  type="file"
                  accept="image/png,image/webp,image/jpeg"
                  multiple
                  onChange={(e) => {
                    void upload(Array.from(e.target.files ?? []))
                    e.target.value = ''
                  }}
                />
                <span>
                  Välj 2–40 numrerade bilder med samma proportioner. Använd
                  gärna frilagda bilder.
                </span>
                {draft.frames && (
                  <button
                    type="button"
                    onClick={() => change({ ...draft, frames: undefined })}
                  >
                    Använd demoflaskan
                  </button>
                )}
              </label>
            )}
            <p>
              {draft.kind === 'polish'
                ? 'Dra skrapan över rutan.'
                : draft.kind === 'compare'
                  ? 'Dra i handtaget.'
                  : draft.kind === 'product'
                    ? 'Dra för att vrida produkten.'
                    : 'Skrolla i bilden för att prova.'}{' '}
              Kontrollera att bilderna får användas för kunden.
            </p>
            {src ? (
              <iframe
                key={example?.settings.kind}
                title="Prova effekt"
                sandbox="allow-scripts"
                referrerPolicy="no-referrer"
                srcDoc={src}
              />
            ) : message ? (
              <button
                type="button"
                onClick={() => {
                  tell('')
                  retry((n) => n + 1)
                }}
              >
                Försök igen
              </button>
            ) : (
              <p role="status">Läser in scenen…</p>
            )}
          </>
        )}
        <div className={styles.actions}>
          {draft && (
            <button
              type="button"
              disabled={
                !ctx.editable ||
                example?.settings !== draft ||
                !draft.title.trim() ||
                (draft.kind === 'journey' &&
                  (!draft.journey?.middle.trim() ||
                    !draft.journey.end.trim() ||
                    !draft.journey.cta.trim())) ||
                ctx.scene === example
              }
              onClick={() => apply(example)}
            >
              Använd på startsidan
            </button>
          )}
          {(ctx.scene || ctx.error) && (
            <button
              type="button"
              disabled={!ctx.editable}
              onClick={() => apply(null)}
            >
              Ta bort effekt
            </button>
          )}
        </div>
      </fieldset>
      <p role="status">{working ? 'Arbetar…' : message}</p>
    </section>
  )
}

export function EffectDownload({
  href,
  children,
}: {
  href: string
  children: ReactNode
}) {
  const ctx = useContext(Effects)
  const [working, lock] = useState(false),
    [error, fail] = useState(false)
  if (ctx?.busy) return <span role="status">Läser projektval…</span>
  if (ctx?.error)
    return (
      <span role="alert">
        Effekten kunde inte läsas. <a href={href}>Hämta original utan effekt</a>
      </span>
    )
  if (!ctx?.scene) return <a href={href}>{children}</a>
  const scene = ctx.scene
  async function download(customerOnly: boolean) {
    lock(true)
    fail(false)
    try {
      const res = await fetch(href, { cache: 'no-store', redirect: 'error' })
      if (!res.ok) throw Error()
      const { packageWithScene } =
        await import('@/lib/website-build/effects/export')
      const { name, blob } = await packageWithScene(
        await res.arrayBuffer(),
        href,
        scene,
        customerOnly,
      )
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = name
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 60000)
    } catch {
      fail(true)
    } finally {
      lock(false)
    }
  }
  return (
    <>
      <button
        type="button"
        onClick={() => download(false)}
        disabled={working}
        title="Hela projektet inklusive intern plan och tidigare version"
      >
        {working ? 'Packar…' : children} · {presets[scene.settings.kind].name}
      </button>
      <button
        type="button"
        disabled={working}
        onClick={() => download(true)}
        title="Endast webbplatsen, utan projektplan eller versionshistorik"
      >
        Kund-ZIP
      </button>
      {error && <span role="alert">Exporten misslyckades. Försök igen.</span>}
    </>
  )
}
