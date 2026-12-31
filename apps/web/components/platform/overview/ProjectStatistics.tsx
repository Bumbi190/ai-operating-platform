'use client'
import { useState } from 'react'
import Link from 'next/link'
import type { ProjectStatistics as Statistics } from '@/lib/overview/project-statistics-reader'
import { formatSek } from './OverviewCharts'
import { AtlasTalk } from './AtlasTalk'
import { CompanyMetricsVisibility } from './CompanyMetricsVisibility'
import s from './desk.module.css'

export function ProjectStatistics({ stats, live=false, business }: { stats: Statistics; live?:boolean; business?: React.ReactNode }) {
  const [selected, select] = useState<string | null>(null)
  const { costs, agents } = stats
  const day = costs?.days.find((d) => d.date === selected)
  const peak = Math.max(
    0.01,
    ...(costs?.days.map((d) => Math.abs(d.amount)) ?? []),
  )
  const base = '/projects/' + encodeURIComponent(stats.slug)
  return (
    <div className={s.workspace}>
      <header>
        <Link href={base}>← {stats.name}</Link>
        <h1>{stats.name}</h1>
        <h2>Projektstatistik</h2>
        <p>
          {stats.dates[0]} – {stats.dates[stats.dates.length - 1]}
        </p>
      </header>
      {business ? <CompanyMetricsVisibility view="project-statistics">{business}</CompanyMetricsVisibility> : null}
      <nav aria-label="Tidsperiod" className={s.period}>
        {([7, 30] as const).map((n) => (
          <Link
            key={n}
            href={base + '/statistics?period=' + n}
            aria-current={stats.period === n ? 'page' : undefined}
          >
            {n} dagar
          </Link>
        ))}
      </nav>
      <section className={s.summary}>
        <div>
          <p>Registrerad AI-kostnad</p>
          <strong>{costs ? formatSek(costs.total) : 'Okänd'}</strong>
          <p>
            {stats.running === null
              ? 'Körningsstatus okänd'
              : stats.running + ' pågående körningar'}
          </p>
        </div>
        {costs && (
          <div className={s.plot}>
            <div className={s.bars} key={stats.period}>
              {costs.days.map((d) => (
                <button
                  key={d.date}
                  type="button"
                  aria-label={d.date + ' · ' + formatSek(d.amount)}
                  aria-pressed={d.date === day?.date}
                  onClick={() => select(d.date)}
                >
                  <i
                    style={{
                      height: Math.max(2, (76 * Math.abs(d.amount)) / peak),
                    }}
                  />
                  <small>{d.date.slice(-2)}</small>
                </button>
              ))}
            </div>
            <output aria-live="polite">
              {day ? day.date + ' · ' + formatSek(day.amount) : 'Välj en dag'}
            </output>
          </div>
        )}
      </section>
      <h2>Vad kostade arbetet?</h2>
      {!costs ? (
        <p>Kostnadsunderlaget kunde inte läsas fullständigt.</p>
      ) : !costs.lines.length ? (
        <p>Inga registrerade kostnadsposter under perioden.</p>
      ) : (
        <div className={s.rows}>
          {costs.lines.map((line) => (
            <details
              key={JSON.stringify([
                line.operation,
                line.agent,
                line.model,
                line.provider,
              ])}
            >
              <summary>
                <span>{line.operation}</span>
                <strong>{formatSek(line.amount)}</strong>
              </summary>
              <dl>
                <dt>Agent</dt>
                <dd>{line.agent}</dd>
                <dt>Använd modell</dt>
                <dd>{line.model}</dd>
                <dt>Leverantör</dt>
                <dd>{line.provider}</dd>
                <dt>Kostnadsposter</dt>
                <dd>{line.count}</dd>
              </dl>
            </details>
          ))}
        </div>
      )}
      <h2>Agenter och modeller</h2>
      {agents?.length ? (
        <div className={s.scroll}>
          <table>
            <thead>
              <tr>
                <th>Agent</th>
                <th>Konfigurerad modell</th>
                <th>Aktivitet</th>
              </tr>
            </thead>
            <tbody>
              {agents.map((a) => (
                <tr key={a.id}>
                  <td>{a.name}</td>
                  <td>{a.model || 'Ej angiven'}</td>
                  <td>
                    {a.inRunningWorkflow
                      ? 'Ingår i pågående flöde'
                      : stats.running === 0
                        ? 'Ingen körning'
                        : 'Ej bekräftad'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p>
          {agents
            ? 'Inga konfigurerade agenter.'
            : 'Agentlistan kunde inte läsas.'}
        </p>
      )}
      <AtlasTalk live={live} />
    </div>
  )
}