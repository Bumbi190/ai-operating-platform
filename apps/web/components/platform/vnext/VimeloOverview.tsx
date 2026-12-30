import Link from 'next/link'
import type { VimeloHubStatus, VimeloHubView } from '@/lib/vimelo-sales/hub.mjs'
import styles from './VimeloOverview.module.css'
import command from './ProjectCommandCenter.module.css'

function Status({ title, state }: { title:string; state:VimeloHubStatus }) {
  return <div className={styles.status}>
    <dt>{title}</dt>
    <dd data-tone={state.tone}>{state.label}<span>{state.detail}</span></dd>
  </div>
}

/** Native vNext project overview; the caller has already checked exact owner.
 * This is not a new project system or a synthetic queue. It links supported
 * workspace routes, exposes count-only project state and private materials. */
export function VimeloOverview({ view }: { view:VimeloHubView }) {
  return <section className={styles.hub} aria-label="VIMELOs samlade arbetsyta">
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
      <div className={command.sectionHead}><h2 className={command.sectionTitle}>Säljflöde · projektets egna uppgifter</h2></div>
      <p className={styles.intro}>Riktiga kandidater, prospekt, kontakter och utkast från VIMELOs egna tabeller. Testföretag visas endast i den separata testförhandsvisningen.</p>
      <dl className={styles.stats}>
        {view.stats.map(item=><div key={item.label}><dt>{item.label}</dt><dd>{item.value===null?'Okänt':item.value.toLocaleString('sv-SE')}</dd></div>)}
      </dl>
      <dl className={styles.states}>
        <Status title="Projektstopp" state={view.projectStop}/>
        <Status title="Avsändare" state={view.mailbox}/>
        <Status title="Utskickspolicy" state={view.sending}/>
        <Status title="Sociala medier" state={view.social}/>
      </dl>
      <p className={styles.note}>{view.initialSendJobLabel} Inga utskick, publiceringar eller testleads skapas från den här översikten.</p>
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
