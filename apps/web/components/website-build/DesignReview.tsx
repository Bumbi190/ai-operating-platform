'use client'
import { useEffect, useState } from 'react'
import {
  checks,
  reviewPage,
  widths,
  type Result,
} from '@/lib/website-build/design-review'
import type { WebsiteArtifact } from '@/lib/website-build/types'
import { useScene } from './StudioEffects'

export function DesignReview({
  artifact,
  readOnly,
}: {
  artifact: WebsiteArtifact
  readOnly: boolean
}) {
  const scene = useScene()
  const [round, retry] = useState(0)
  const [state, set] = useState({
    artifact,
    scene,
    round,
    rows: [] as Result[],
    accepted: false,
  })
  useEffect(() => {
    const controller = new AbortController()
    const rows: Result[] = []
    async function run() {
      for (const page of artifact.pages)
        for (const width of widths) {
          if (controller.signal.aborted) return
          const result = await reviewPage(
            artifact,
            page.key,
            width,
            scene,
            controller.signal,
          )
          if (controller.signal.aborted) return
          rows.push(result)
          set({ artifact, scene, round, rows: [...rows], accepted: false })
        }
    }
    void run()
    return () => controller.abort()
  }, [artifact, scene, round])
  const current =
    state.artifact === artifact &&
    state.scene === scene &&
    state.round === round
  const rows = current ? state.rows : []
  const total = artifact.pages.length * widths.length
  const done = total > 0 && rows.length === total
  const issues = rows.filter((r) => r.failed || r.remaining.length)
  const fixed = rows.reduce((n, r) => n + r.fixed.length, 0)
  const status = !done
    ? 'Testar ' + rows.length + '/' + total
    : issues.length
      ? 'Åtgärda ' + issues.length + ' av ' + total + ' vyer'
      : state.accepted
        ? 'Godkänd i den här vyn'
        : 'Klar för din granskning'
  return (
    <details
      style={{
        fontSize: '0.85rem',
        maxHeight: '28vh',
        overflow: 'auto',
        flexShrink: 0,
      }}
    >
      <summary style={{ cursor: 'pointer', padding: '6px 0' }}>
        Atlas designkontroll · {status}
      </summary>
      <p>
        {artifact.pages.length} sidor i 320, 390 och 1440 px. {fixed} åtgärdade
        avvikelser. Rullning mäts i din webbläsare med 24 bildintervall före och
        efter CSS-optimering. P95 visas i millisekunder. Kontrollera även bilder
        och menyer på en riktig mobil.
      </p>
      <ul style={{ paddingLeft: 20 }}>
        {rows.map((r) => (
          <li key={r.page + ':' + r.width}>
            <strong>
              {artifact.pages.find((p) => p.key === r.page)?.title} · {r.width}{' '}
              px
            </strong>{' '}
            —{' '}
            {r.failed
              ? 'Kunde inte testas'
              : r.remaining.map((k) => checks[k]).join(', ') || 'OK'}
            {r.metrics && (
              <small style={{ display: 'block' }}>
                Rullning P95 {Math.round(r.metrics.before.p95)} →{' '}
                {Math.round(r.metrics.after.p95)} ms · {r.metrics.after.slow}/24
                över 34 ms · {Math.ceil(r.metrics.bytes / 1024)} KiB
                provdokument · {(r.metrics.pixels / 1000000).toFixed(1)} MP
                bilder · {r.metrics.nodes} element
              </small>
            )}
            {r.fixed.length > 0 &&
              ' · Rättat automatiskt — ' +
                r.fixed.map((k) => checks[k]).join(', ')}
          </li>
        ))}
      </ul>
      {done && issues.length > 0 && (
        <p>
          Minska tunga effekter, bildstorlek eller mängden innehåll. Håll fliken
          synlig och testa igen. En blockerad vy kan inte godkännas här.
        </p>
      )}
      {done && (
        <button type="button" onClick={() => retry((r) => r + 1)}>
          Testa igen
        </button>
      )}
      {!readOnly && done && !issues.length && !state.accepted && (
        <button
          type="button"
          onClick={() => set((s) => ({ ...s, accepted: true }))}
        >
          Godkänn design i den här vyn
        </button>
      )}
      <p>
        Godkännandet gäller tills du byter version, ändrar effekt eller lämnar
        vyn. Ingenting publiceras.
      </p>
    </details>
  )
}
