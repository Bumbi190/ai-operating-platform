import Link from 'next/link'
import type { ProjectStatistics } from '@/lib/overview/project-statistics-reader'
import { formatSek } from '@/components/platform/overview/OverviewCharts'
import styles from './ProjectCommandCenter.module.css'

export function ProjectCommandMetrics({ stats, href }: { stats: ProjectStatistics | null; href: string }) {
  const costs = stats?.costs
  const max = Math.max(.01, ...(costs?.days.map(day => Math.abs(day.amount)) ?? []))
  return (
    <section className={styles.projectMetrics} aria-labelledby="pcc-project-metrics">
      <header className={styles.projectMetricsHead}>
        <h2 id="pcc-project-metrics">Senaste 7 dagarna</h2>
        <Link href={href}>Visa statistik ↗</Link>
      </header>
      <dl className={styles.projectMetricsTotals}>
        <div><dt>Registrerad AI-kostnad</dt><dd>{costs ? formatSek(costs.total) : 'Okänd'}</dd></div>
        {stats?.recordedPublishedMedia !== undefined ? (
          <div><dt>Publicerade videor med plattformslänk</dt><dd>{stats.recordedPublishedMedia ?? 'Okänt'}</dd></div>
        ) : null}
        <div><dt>Pågående körningar just nu</dt><dd>{stats?.running ?? 'Okänt'}</dd></div>
      </dl>
      {costs ? (
        <table className={styles.costTable}>
          <caption>Registrerad AI-kostnad per dag</caption>
          <thead><tr><th scope="col">Datum</th><th scope="col">Kostnad</th><th scope="col"><span className={styles.costAmplitude}>Beloppets storlek</span></th></tr></thead>
          <tbody>{costs.days.map(({ date, amount }) => (
            <tr key={date}>
              <th scope="row"><time dateTime={date}>{date.slice(8)} / {date.slice(5, 7)}</time></th>
              <td>{formatSek(amount)}</td>
              <td><span className={styles.costMeter} aria-hidden="true"><i style={{ width: Math.min(100, 100 * Math.abs(amount) / max) + '%' }} data-credit={amount < 0 || undefined} /></span></td>
            </tr>
          ))}</tbody>
        </table>
      ) : <p>Kostnadsunderlaget kunde inte läsas fullständigt.</p>}
    </section>
  )
}
