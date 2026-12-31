import Link from 'next/link'
import { OmniraMark } from '@/components/platform/OmniraLogo'
import { visualIdentity, formatStudioCheckedAt, type AgentStudioModel, type StudioAgent } from '@/lib/agent-studio/model'
import styles from './AgentStudioView.module.css'

function Portrait({id}:{id:string}){
 const {hue,form,visor,emblem,signature}=visualIdentity(id)
 const color=(light:number,sat=32)=>`hsl(${hue} ${sat}% ${light}%)`
 const metal=color(48), shine=color(77), dark=color(17), glow=color(72,73)
 const key='portrait-'+signature
 const head=['M48 22 Q80 8 112 22 L123 57 113 85 80 96 47 85 37 57Z','M43 32 57 14 103 14 117 32 120 68 104 90 56 90 40 68Z','M44 25 Q80 12 116 25 L122 58 Q119 91 80 96 Q41 91 38 58Z','M39 37 52 21 80 13 108 21 121 37 117 77 103 90 57 90 43 77Z'][form]
 return <svg viewBox="0 0 160 160" aria-hidden="true" focusable="false" className={styles.portrait}>
   <defs><linearGradient id={key} x1="0" y1="0" x2="1" y2="1"><stop stopColor={shine}/><stop offset=".44" stopColor={metal}/><stop offset="1" stopColor={dark}/></linearGradient></defs>
   <ellipse cx="80" cy="142" rx="57" ry="9" fill="#020710" opacity=".7"/>
   <path d="M24 141 26 124 Q30 104 57 101 L67 94 93 94 103 101 Q130 104 134 124 L136 141Z" fill={`url(#${key})`} stroke={shine} strokeOpacity=".6"/>
   <path d="M37 140 43 116 59 110 67 131 93 131 101 110 117 116 123 140" fill={dark}/>
   <path d="M63 93 63 107 80 115 97 107 97 93" fill={metal}/>
   <path d={head} fill={`url(#${key})`} stroke={shine} strokeOpacity=".76" strokeWidth="1.5"/>
   <path d="M45 42 57 30 103 30 115 42 111 68 99 77 61 77 49 68Z" fill="#071220" stroke={metal} strokeWidth="2"/>
   {visor===0?<path d="M57 49 103 49 109 58 99 63 61 63 51 58Z" fill={glow}/>:visor===1?<g fill={glow}><rect x="57" y="49" width="18" height="12" rx="5"/><rect x="85" y="49" width="18" height="12" rx="5"/></g>:<path d="M53 60 66 48 80 57 94 48 107 60" fill="none" stroke={glow} strokeWidth="5" strokeLinecap="round"/>}
   <path d="M65 85 95 85" stroke={dark} strokeWidth="3" strokeLinecap="round"/>
   {emblem===0?<circle cx="80" cy="136" r="4" fill={glow}/>:emblem===1?<path d="M80 130 86 136 80 142 74 136Z" fill={glow}/>:emblem===2?<path d="M74 140 80 131 86 140Z" fill={glow}/>:<rect x="75" y="131" width="10" height="10" rx="2" fill={glow}/>}
 </svg>
}
function AgentCard({agent}:{agent:StudioAgent}){
 return <li className={styles.agentCard}><div className={styles.avatar}><Portrait id={agent.id}/></div>
   <div className={styles.agentDetails}><h3>{agent.name}</h3>{agent.description&&<p>{agent.description}</p>}{agent.model&&<small>Modell: {agent.model}</small>}
   <span className={styles.badge} data-state={agent.status}>{agent.status==='linked'?'Kopplad till pågående körning':agent.status==='idle'?(agent.workflows?.length?'Ingen verifierad pågående körning':'Inget verifierat uppdrag'):'Aktivitet okänd'}</span>
   {agent.running.length>0&&<p className={styles.workflows}>{agent.running.join(' · ')}</p>}
   <p className={styles.workflows}>{agent.workflows===null?'Arbetsflöden kunde inte verifieras':agent.workflows.length? 'Aktiva flöden: '+agent.workflows.join(' · '):'Inget verifierat aktivt arbetsflöde'}</p></div>
 </li>
}
export function AgentStudioView({model}:{model:AgentStudioModel}){
 const {projects,available}=model
 const agents=projects.flatMap(p=>p.agents)
 const links=agents.filter(a=>!!a.workflows?.length).length
 const knownLinks=available.workflows&&available.agents&&available.projects
 const stats=[['Aktiva projekt',available.projects?projects.length:'–','Ägarens projekt'],['Registrerade agenter',available.agents?agents.length:'–','Verkliga agentposter'],['Agenter i aktiva flöden',knownLinks?links:'–','Verifierad koppling']]
 return <div className={styles.page}>
  <header className={styles.header}><div><div className={styles.kicker}><OmniraMark size={24}/> Omnira / Agent Studio</div><h1>Ett team.<br/><em>En gemensam vision.</em></h1><p>Se vilka agenter som hör till dina projekt och vilka uppdrag som faktiskt går att verifiera. Dot och Atlas kan framöver föreslå nästa steg; du får överblicken.</p></div>
  <div className={styles.readonly}>Skrivskyddad översikt<small>Inga behörigheter eller agenter ändras.</small></div></header>
  <nav className={styles.links} aria-label="Agent Studio"><Link href="/organisation">← Organisation</Link><Link href="/atlas/office">Omnira Office ↗</Link></nav>
  <div className={styles.metrics}>{stats.map(([name,value,note])=><article key={name}><span>{name}</span><strong>{value}</strong><small>{note}</small></article>)}</div>
  <p className={styles.source}>Källa: projekt- och agentregistret, arbetsflöden och körningar. Kontrollerad <time dateTime={model.generatedAt}>{formatStudioCheckedAt(model.generatedAt)}</time> (Stockholm). – = okänt, inte noll.</p>
  {!Object.values(available).every(Boolean)&&<p className={styles.notice} role="status">Vissa uppgifter kunde inte verifieras. Okända värden visas neutralt.</p>}
  <section className={styles.panel}><div className={styles.sectionHead}><span>01</span><div><h2>Organisation & projekt</h2><p>Endast aktiva projekt och registrerade agenter.</p></div></div>
  <div className={styles.atlas}><OmniraMark size={34}/><div><strong>Omnira</strong><small>Dot + Atlas · visuell samordning</small></div></div>
  {!projects.length?<p className={styles.empty}>{available.projects?'Inga aktiva projekt i ditt register.':'Projektlistan kunde inte verifieras.'}</p>:<div className={styles.projects}>{projects.map(project=><article className={styles.project} key={project.id}><h3>{project.name}</h3><p>{available.agents?project.agents.length+(project.agents.length===1?' registrerad agent':' registrerade agenter'):'Agentregister okänt'} · {project.workflowCount===null?'Okänt antal flöden':project.workflowCount+(project.workflowCount===1?' aktivt flöde':' aktiva flöden')}</p>
  {project.agents.length?<details className={styles.agentGroup} open={project.agents.length<=6}><summary>Visa {project.agents.length} {project.agents.length===1?'agent':'agenter'} {available.workflows ? (' · '+project.agents.filter(a=>!!a.workflows?.length).length+' kopplade till aktiva flöden') : ' · kopplingar okända'}</summary><ul className={styles.agents}>{project.agents.map(agent=><AgentCard key={agent.id} agent={agent}/>)}</ul></details>:<p className={styles.empty}>{available.agents?'Inga registrerade agenter':'Agentlista ej verifierad'}</p>}</article>)}</div>}
  </section>
  <div className={styles.lower}><section className={styles.panel}><div className={styles.sectionHead}><span>02</span><div><h2>Förslag från Studio</h2><p>Du behöver inte fylla i några formulär.</p></div></div><div className={styles.empty}><strong>Ingen förslagskö ansluten</strong><p>Dot och Atlas kan senare föreslå roller och identiteter. Eventuella nya agenter, rättigheter och kostnader måste följa befintliga godkännanden.</p></div></section>
  <section className={styles.panel}><div className={styles.sectionHead}><span>03</span><div><h2>Office & identiteter</h2><p>Stabila visuella figurer i denna översikt.</p></div></div><p>Identiteterna utgår från varje agents register-ID. De är inte kopplade till det befintliga Unreal-kontoret eller en liveagent.</p><Link className={styles.officeLink} href="/atlas/office">Öppna befintliga Office ↗</Link></section></div>
 </div>
}
