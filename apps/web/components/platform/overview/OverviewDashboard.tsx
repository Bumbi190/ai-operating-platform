import Link from 'next/link'
import { presentationForProject } from '@/lib/atlas/project-presentation'
import type { OverviewModel } from '@/lib/overview/types'
import { OverviewCharts, dataStateLabel } from './OverviewCharts'
import { AtlasScene } from './AtlasScene'
import { AtlasTalk } from './AtlasTalk'
import { CompanyMetricsVisibility } from './CompanyMetricsVisibility'
import s from './desk.module.css'

export function OverviewDashboard({
  model,
  operatorName,
  live=false,
  business,
}: {
  model: OverviewModel
  operatorName?: string
  live?: boolean
  business?: React.ReactNode
}) {
  const { projects, totals } = model
  const hour = Number(
    new Intl.DateTimeFormat('sv-SE', {
      hour: 'numeric',
      hourCycle: 'h23',
      timeZone: 'Europe/Stockholm',
    }).format(new Date(model.generatedAt)),
  )
  const greeting =
    hour < 5 || hour >= 18 ? 'God kväll' : hour < 10 ? 'God morgon' : 'Hej'
  const ranked = projects.rows
    .map((p) => ({ p, art: presentationForProject(p.slug, p.name) }))
    .sort(
      (a, b) =>
        Number(Boolean(b.art.heroImage)) - Number(Boolean(a.art.heroImage)),
    )
  return (
    <div className={s.workspace} aria-label="Översikt">
      <AtlasScene>
        <h1>
          {greeting}
          {operatorName ? ', ' + operatorName : ''}.
        </h1>
        <p>
          {totals.pendingApprovals.value === null ? (
            'Granskningsstatus är okänd.'
          ) : totals.pendingApprovals.value ? (
            <Link href="/approvals">
              {totals.pendingApprovals.value} väntar på granskning ↗
            </Link>
          ) : (
            'Inget väntar på granskning.'
          )}
        </p>
        <AtlasTalk live={live} />
      </AtlasScene>
      {business ? <CompanyMetricsVisibility view="dashboard">{business}</CompanyMetricsVisibility> : null}
      <section aria-label="Dina projekt">
        <h2>Dina projekt</h2>
        {projects.state !== 'complete' ? (
          <p role="status">{dataStateLabel(projects.state)}</p>
        ) : ranked.length ? (
          <>
            <div className={s.gallery}>
              {ranked.slice(0, 4).map(({ p, art }) => (
                <div key={p.id}>
                  <Link
                    className={s.tile}
                    href={p.href}
                    style={{
                      backgroundImage:
                        p.slug === 'handlarborsen'
                          ? "url('/project-covers/handlarborsen-showroom-v1.png')"
                          : art.heroImage
                            ? 'url(' + art.heroImage + ')'
                            : undefined,
                      backgroundPosition: art.heroPosition,
                    }}
                  >
                    <span>{p.name}</span>
                  </Link>
                  <Link
                    className={s.all}
                    aria-label={'Statistik för ' + p.name}
                    href={p.href + '/statistics'}
                  >
                    Projektstatistik ↗
                  </Link>
                </div>
              ))}
            </div>
            <Link className={s.all} href="/projects">
              Visa alla projekt ({ranked.length}) ↗
            </Link>
          </>
        ) : (
          <p>Inga projekt att visa ännu.</p>
        )}
      </section>
      <details className={s.sections} open={model.period === 30 || undefined}>
        <summary>Kostnader och körningar · alla projekt</summary>
        <div>
          <nav aria-label="Tidsperiod" className={s.period}>
            {([7, 30] as const).map((n) => (
              <Link
                key={n}
                href={'/dashboard?period=' + n}
                aria-current={model.period === n ? 'page' : undefined}
              >
                {n} dagar
              </Link>
            ))}
          </nav>
          <p>
            Pågår {totals.running.value ?? '—'} · Fel senaste dygnet{' '}
            {totals.failed24h.value ?? '—'}
          </p>
          <p>
            Uppdaterad{' '}
            {new Intl.DateTimeFormat('sv-SE', {
              dateStyle: 'short',
              timeStyle: 'short',
              timeZone: 'Europe/Stockholm',
            }).format(new Date(model.generatedAt))}
          </p>
          <OverviewCharts model={model} />
        </div>
      </details>
    </div>
  )
}