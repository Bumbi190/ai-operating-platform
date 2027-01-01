import Link from 'next/link'
import type { VimeloChartRow, VimeloDistributionChart, VimeloHubStatus, VimeloHubView, VimeloInventoryChart } from '@/lib/vimelo-sales/hub.mjs'
import styles from './VimeloOverview.module.css'
import command from './ProjectCommandCenter.module.css'

const amount = (value:number|null) => value===null?'Okänt':value.toLocaleString('sv-SE')
const percentage = (value:number) => value.toLocaleString('sv-SE',{maximumFractionDigits:1})+' %'

function Status({ title, state }: { title:string; state:VimeloHubStatus }) {
  return <div className={styles.status}>
    <dt>{title}</dt>
    <dd data-tone={state.tone}>{state.label}<span>{state.detail}</span></dd>
  </div>
}

function InventoryChart({ chart }: { chart:VimeloInventoryChart }) {
  return <figure className={styles.chart} aria-labelledby="vimelo-inventory">
    <figcaption className={styles.chartHeading}>
      <h3 id="vimelo-inventory">Säljregister</h3>
      <span className={styles.chartTag}>Ögonblicksbild</span>
    </figcaption>
    <p className={styles.chartDescription}>Fyra separata register. Staplarna delar skala, men utgör inte en konverteringstratt.</p>
    <ul className={styles.plotList}>
      {chart.rows.map(row=><li key={row.label} className={styles.plotRow}>
        <div className={styles.plotLabel}><span>{row.label}</span><strong>{amount(row.value)}</strong></div>
        <div aria-hidden="true" className={styles.track} data-unknown={row.percent===null?'true':undefined}>
          {row.percent!==null&&row.percent>0?<span className={styles.bar} data-tone={row.tone} style={{width:row.percent+'%'}}/>:null}
        </div>
      </li>)}
    </ul>
    {chart.state!=='ready'?<p className={styles.chartState} data-state={chart.state}>
      {chart.state==='empty'?'Ingen registrerad aktivitet ännu.':chart.state==='partial'?'Delvis tillgängliga uppgifter. Skalan gäller verifierade antal.':'Inga registerantal kunde verifieras.'}
    </p>:null}
  </figure>
}

function StatusLegend({ rows }: { rows:VimeloChartRow[] }) {
  return <ul className={styles.legend}>
    {rows.map(row=><li key={row.label}>
      <span className={styles.legendDot} data-tone={row.tone} aria-hidden="true"/>
      <span>{row.label}</span>
      <strong>{amount(row.value)}</strong>
    </li>)}
  </ul>
}

function DistributionChart({ chart, id, title, caption, promotionPercent }: {
  chart:VimeloDistributionChart; id:string; title:string; caption:string; promotionPercent?:number|null
}) {
  return <figure className={styles.chart} aria-labelledby={id}>
    <figcaption className={styles.chartHeading}>
      <h3 id={id}>{title}</h3>
      <span className={styles.chartTotal}>{amount(chart.total)}<span> totalt</span></span>
    </figcaption>
    <p className={styles.chartDescription}>{caption}</p>
    <div className={styles.segmentTrack} data-state={chart.state} aria-hidden="true">
      {chart.state==='ready'?chart.rows.filter(row=>row.percent!==null&&row.percent>0).map(row=><span key={row.label} data-tone={row.tone} style={{width:row.percent+'%'}}/>):null}
    </div>
    <StatusLegend rows={chart.rows}/>
    {chart.state!=='ready'?<p className={styles.chartState} data-state={chart.state}>
      {chart.state==='empty'?'Ingen registrerad aktivitet ännu.':'Fördelningen kunde inte verifieras. Inga andelar visas.'}
    </p>:null}
    {promotionPercent!==undefined?<div className={styles.conversion}>
      <span><strong>Andel kandidater överförda till CRM</strong><small>Inte vunna kunder eller en försäljningsgrad.</small></span>
      <b>{promotionPercent===null?(chart.state==='empty'?'Inget underlag':'Okänt'):percentage(promotionPercent)}</b>
    </div>:null}
  </figure>
}

/** Native vNext project overview; the caller has already checked exact owner.
 * This is not a new project system or a synthetic queue. It links supported
 * workspace routes, exposes count-only project state and private materials. */
export function VimeloOverview({ view }: { view:VimeloHubView }) {
  return <section className={styles.hub} aria-label="VIMELOs samlade arbetsyta">
    <article className={command.panel}>
      <div className={command.sectionHead}><h2 className={command.sectionTitle}>Veckans leads</h2></div>
      <p className={styles.intro}>Fem nya företag per vecka. Bocka av genomgången och behåll tidigare öppna företag i en egen VIMELO-lista.</p>
      <Link href="/projects/vimelo/weekly-leads" className={styles.link}>Öppna veckans arbetslista ↗</Link>
    </article>
    <article className={command.panel}>
      <div className={command.sectionHead}><h2 className={command.sectionTitle}>Säljflöde · överblick</h2></div>
      <p className={styles.intro}>Uppgifter från VIMELOs egna register. Siffrorna läses separat och kan förändras mellan avläsningarna. Testföretag finns endast i testförhandsvisningen.</p>
      <div className={styles.chartGrid}>
        <InventoryChart chart={view.charts.inventory}/>
        <DistributionChart chart={view.charts.discovery} id="vimelo-candidate-status" title="Kandidatstatus"
          caption="Status för upptäckta kandidater." promotionPercent={view.charts.promotionPercent}/>
        <DistributionChart chart={view.charts.sending} id="vimelo-send-status" title="Utskicksjobb"
          caption="Registrerad jobbstatus, inte en livekö. SMTP-acceptans bevisar inte leverans."/>
      </div>
      <p className={styles.measurementNote}><strong>Kundkonvertering:</strong> Saknar verifierat underlag för faktiska köp, bokade möten eller vunna kunder. Grafen visar inte en sådan andel.</p>
      <dl className={styles.states}>
        <Status title="Projektstopp" state={view.projectStop}/>
        <Status title="Avsändare" state={view.mailbox}/>
        <Status title="Utskickspolicy" state={view.sending}/>
        <Status title="Sociala medier" state={view.social}/>
      </dl>
      <p className={styles.note}>{view.initialSendJobLabel} Inga utskick, publiceringar eller testleads skapas från den här översikten.</p>
    </article>
    <article className={command.panel}>
      <div className={command.sectionHead}><h2 className={command.sectionTitle}>Material och marknadsföring</h2></div>
      <ul className={styles.material}>
        {view.material.map(item=><li key={item.label}>
          <div className={styles.materialHeading}><h3>{item.label}</h3><span className={styles.badge}>{item.badge}</span></div>
          <p>{item.description}</p>
          {item.href ? <a href={item.href} target="_blank" rel="noopener noreferrer" className={styles.link}>Öppna {item.label} ↗</a> : <span className={styles.note}>Privat länk ej konfigurerad</span>}
        </li>)}
      </ul>
    </article>
    <article className={command.panel}>
      <div className={command.sectionHead}><h2 className={command.sectionTitle}>Arbetsytor i Omnira</h2></div>
      <ul className={command.rows}>
        {view.workspace.map(item=><li key={item.href} className={command.row}>
          <div className={command.rowMain}><Link href={item.href} className={command.rowTitle}>{item.label} →</Link><span className={command.rowMeta}>{item.description}</span></div>
        </li>)}
      </ul>
      <p className={styles.note}>Separat leadfinder och kommunikationsvy behöver fortfarande kopplas till VIMELO. Vi länkar inte till ett annat projekts verktyg.</p>
    </article>
  </section>
}
