import Link from "next/link";
import type { BusinessResult } from "@/lib/overview/company-metrics-reader";
import type { Metric, SourceCard, State } from "@/lib/overview/company-metrics";
import { GeoGrowthPanel } from "./GeoGrowthPanel";
import s from "./company-metrics.module.css";
const labels: Record<State, string> = {
  fresh: "Senaste insamlade",
  stale: "Äldre / insamling försenad",
  unavailable: "Otillgänglig",
  not_connected: "Ej ansluten",
  blocked: "Spärrad",
};
const fmt = (n: number | null, unit?: "sek") =>
  n === null
    ? "—"
    : new Intl.NumberFormat(
        "sv-SE",
        unit
          ? { style: "currency", currency: "SEK", maximumFractionDigits: 2 }
          : { maximumFractionDigits: 0 },
      ).format(n);
const observed = (at: string) =>
  new Intl.DateTimeFormat("sv-SE", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "Europe/Stockholm",
  }).format(new Date(at));
function Series({ m }: { m: Metric }) {
  const points = m.points ?? [];
  if (points.length < 2) return null;
  const max = Math.max(1, ...points.map((p) => Math.abs(p.value)));
  return (
    <div className={s.history}>
      <div className={s.bars} aria-hidden="true">
        {points.map((p) => (
          <div key={p.date}>
            <i
              style={{ height: (Math.abs(p.value) / max) * 100 + "%" }}
              data-negative={p.value < 0 || undefined}
            />
            <small>{p.date.slice(-2)}</small>
          </div>
        ))}
      </div>
      <details>
        <summary>Historik · {points.length} observationer</summary>
        <table>
          <caption>
            Registrerade observationer, inga ifyllda saknade dagar
          </caption>
          <thead>
            <tr>
              <th>Datum</th>
              <th>{m.label}</th>
            </tr>
          </thead>
          <tbody>
            {points.map((p) => (
              <tr key={p.date}>
                <th scope="row">{p.date}</th>
                <td>{fmt(p.value, m.unit)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}
function Card({ card }: { card: SourceCard }) {
  return (
    <article className={s.sourceCard}>
      <div className={s.cardHead}>
        <h4>{card.title}</h4>
        <span className={s.badge} data-state={card.state}>
          {labels[card.state]}
        </span>
      </div>
      <p className={s.source}>
        {card.source}
        {card.at ? (
          <>
            {" "}
            · <time dateTime={card.at}>{observed(card.at)}</time>
          </>
        ) : null}
      </p>
      {card.metrics.length ? (
        <dl className={s.metrics}>
          {card.metrics.map((m) => (
            <div key={m.label}>
              <dt>{m.label}</dt>
              <dd>{fmt(m.value, m.unit)}</dd>
              {m.value !== null ? <Series m={m} /> : null}
            </div>
          ))}
        </dl>
      ) : (
        <p className={s.unknown}>—</p>
      )}
      {card.note ? <p className={s.note}>{card.note}</p> : null}
      {card.href ? (
        <Link className={s.trafficLink} href={card.href}>
          {card.hrefLabel ?? "Öppna trafikrapport ↗"}
        </Link>
      ) : null}
    </article>
  );
}
export function CompanyMetricsPanel({
  result,
  single = false,
}: {
  result: BusinessResult;
  single?: boolean;
}) {
  return (
    <section className={s.panel} aria-label="Verksamhetsstatistik">
      <header className={s.head}>
        <div>
          <p className={s.eyebrow}>VERKSAMHETER · KÄLLOR & INSAMLING</p>
          <h2>
            {single
              ? "Verksamhetsstatistik"
              : "Dina verksamheter på ett ställe"}
          </h2>
          <p>
            Webbtrafik, sociala kanaler och affärsmått. Källa och mättid visas
            för varje kort; — betyder okänt, aldrig noll.
          </p>
          <p>
            Kontosnapshots omfattar Facebook, Instagram och YouTube. LinkedIn,
            TikTok och övriga kanaler är inte integrerade i denna insamling.
          </p>
        </div>
        <span className={s.scope}>Ägarvy · endast aktiva projekt</span>
      </header>
      {result.state === "unavailable" ? (
        <p role="status">Verksamhetsunderlaget kunde inte verifieras.</p>
      ) : !result.companies.length ? (
        <p>Inga aktiva projekt i denna vy.</p>
      ) : (
        <div className={s.companies}>
          {result.companies.map((p) => (
            <article className={s.company} key={p.id}>
              <div className={s.companyHead}>
                <h3>{p.name}</h3>
                {!single ? (
                  <Link
                    href={
                      "/projects/" + encodeURIComponent(p.slug) + "/statistics"
                    }
                  >
                    Projektstatistik ↗
                  </Link>
                ) : null}
              </div>
              <div className={s.primary}>
                <Card card={p.website} />
                {p.business ? <Card card={p.business} /> : null}
              </div>
              <div className={s.social}>
                {p.social
                  .filter(
                    (c) => !c.title.includes(" · senaste verifierade inlägg"),
                  )
                  .map((c) => (
                    <Card card={c} key={c.title} />
                  ))}
              </div>
              {p.social.some((c) =>
                c.title.includes(" · senaste verifierade inlägg"),
              ) ? (
                <details className={s.posts}>
                  <summary>Senaste verifierade inlägg per kanal</summary>
                  <div className={s.social}>
                    {p.social
                      .filter((c) =>
                        c.title.includes(" · senaste verifierade inlägg"),
                      )
                      .map((c) => (
                        <Card card={c} key={c.title} />
                      ))}
                  </div>
                </details>
              ) : null}
              <GeoGrowthPanel company={p} />
            </article>
          ))}
        </div>
      )}
      <p className={s.footer}>
        Kontomått summeras inte över kanaler. Kontosnapshots omfattar Facebook,
        Instagram och YouTube. LinkedIn, TikTok och övriga kanaler är inte
        integrerade i denna insamling; saknade uppgifter betyder inte noll.
        Historik visar lagrade, identitetsverifierade mätpunkter (högst 30
        senaste observationer), inte realtidsdata.
      </p>
    </section>
  );
}
