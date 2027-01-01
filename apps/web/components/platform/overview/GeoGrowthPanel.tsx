import type { Company } from "@/lib/overview/company-metrics";
import { geoBaselineDate, geoMeasurementGaps, getGeoObservation } from "@/lib/growth-intelligence/geo-observations";
import s from "./geo-growth.module.css";

export function GeoGrowthPanel({ company }: { company: Company }) {
  const audit = getGeoObservation(company);
  return (
    <details className={s.panel}>
      <summary className={s.summary}>
        <span><strong>Synlighet i AI-sök (GEO/AEO)</strong><small>Datakällor, webbkontroll och förbättringsförslag</small></span>
        <span className={s.tag}>0 kr ny spend</span>
      </summary>
      <div className={s.content}>
        <p>Inga nya anrop, schemalagda jobb eller automatiska ändringar. Förslag kräver ägarens godkännande före publicering.</p>
        <div className={s.metrics}>
          {geoMeasurementGaps.map(metric => <article key={metric.title}>
            <h4>{metric.title}</h4>
            <strong>–</strong><span>{metric.status}</span>
            <p>{metric.note}</p>
          </article>)}
        </div>
        {audit ? <>
          <section aria-label="Daterad webbkontroll" className={s.audit}>
            <h4>Historisk webbkontroll · <time dateTime={geoBaselineDate}>1 januari 2027, ca 12:32 CET</time></h4>
            <p>Utgångsläge före eventuella senare rättningar. Engångsobservation av offentlig HTTP-respons och rå HTML, inte live eller bekräftad indexering.</p>
            <ul>{audit.observations.map(observation => <li key={observation}>{observation}</li>)}</ul>
            <div className={s.sources}>{audit.sourceUrls.map(url => <a key={url} href={url} target="_blank" rel="noopener noreferrer">{url}</a>)}</div>
            <h4>Vanligt webbsök · samma datum</h4>
            <p>{audit.webSample} Detta är en liten ögonblicksbild, inte ranking, räckvidd eller ett representativt test.</p>
          </section>
          {audit.recheck ? <section className={s.audit} aria-label="Daterad efterkontroll">
            <h4>Senaste verifierade efterkontroll · <time dateTime={audit.recheck.at}>{audit.recheck.label}</time></h4>
            <p>Daterad offentlig HTTP-kontroll, inte en liveindikator.</p>
            <ul>{audit.recheck.observations.map(observation => <li key={observation}>{observation}</li>)}</ul>
            <p><strong>Åtgärdat vid kontrollen:</strong> {audit.recheck.resolved}</p>
            <p><strong>Nästa kontroll:</strong> {audit.recheck.next}</p>
          </section> : null}
          <div className={s.plan}>
            <section><h4>Prioriterad checklista från utgångsläget</h4><p>Historiska förbättringsförslag. Kontrollera aktuell status innan åtgärd; senare kontroller kan redan ha löst punkter.</p><ol>{audit.actions.map(action => <li key={action}>{action}</li>)}</ol></section>
            <section><h4>Kundfrågor att besvara</h4><p>Innehållsidéer, ännu inte publicerade eller belagda med sökvolym.</p><ul>{audit.questions.map(question => <li key={question}>{question}</li>)}</ul>
              <p><strong>Mätmål:</strong> {audit.conversionGoal}</p>
            </section>
          </div>
        </> : <section className={s.audit}>
          <h4>Publik webbkontroll – inte utförd</h4>
          <p>Ingen bekräftad, exakt domän eller källbunden observation i denna vy. Verifiera webbplats och ansvarig ägare innan granskning.</p>
        </section>}
        <p className={s.footer}>Nästa steg utan nya kostnader: bekräfta ägarskap och befintliga mätkällor; samla daterade svar med faktiska länkar; särskilj AI-hänvisningar och relevanta konverteringar. Ingen garanti om citeringar eller ranking.</p>
      </div>
    </details>
  );
}
