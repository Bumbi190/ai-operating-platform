import {
  Activity,
  ArrowUpRight,
  BarChart3,
  Eye,
  LockKeyhole,
  Users,
} from "lucide-react";
import type { HandlarborsenTraffic } from "@/lib/atlas/project-analytics/handlarborsen-posthog-traffic";
import styles from "./HandlarborsenPosthogTraffic.module.css";

function number(value: number) {
  return value.toLocaleString("sv-SE");
}
function day(date: string) {
  return date.slice(8, 10) + "/" + date.slice(5, 7);
}

export function HandlarborsenPosthogTraffic({
  traffic,
}: {
  traffic: HandlarborsenTraffic;
}) {
  const connected = traffic.status === "available";
  const partial = traffic.status === "unavailable" || traffic.status === "missing_permission" ? traffic.nativeOverview : undefined;
  const sessionMetric = connected ? traffic.sessions : partial?.sessions;
  const visitorMetric = connected ? traffic.periodVisitors : partial?.visitors;
  const sessions = sessionMetric?.status === "available" ? sessionMetric.count : null;
  const periodVisitors = visitorMetric?.status === "available" ? visitorMetric.count : null;
  const period = connected ? traffic : partial;
  const sessionNote = sessions !== null
    ? "PostHog-sessioner · cookieless · 7 UTC-dagar"
    : sessionMetric?.status === "missing_permission"
      ? "Läsbehörighet för sessioner saknas"
      : sessionMetric?.status === "unavailable"
        ? "Sessionsdata kunde inte verifieras"
        : "Inväntar verifierad sessionsmätning";
  const hasDaily = connected && traffic.days.length === 7;
  const hasData = hasDaily && traffic.days.some(row => row.pageviews > 0);
  const peak = connected
    ? Math.max(1, ...traffic.days.map((row) => row.pageviews))
    : 1;

  const details = {
    not_connected: {
      headline: "Inväntar anslutning",
      text: "Datakällan är förberedd, men Omnira har ännu ingen godkänd, läsbehörig anslutning till Handlarbörsens PostHog-projekt.",
      status: "Ej ansluten",
    },
    missing_permission: {
      headline: "Läsbehörighet för trafik saknas",
      text: "Kontrollera nyckelns projektåtkomst och läsbehörigheten query:read i PostHog. Dashboardanslutningen är separat.",
      status: "Behörighet krävs",
    },
    unavailable: {
      headline: "Trafikdata kunde inte hämtas",
      text: "PostHog svarade inte med verifierbar statistik. Inga gamla siffror eller gissningar visas som aktuella.",
      status: "Tillfälligt otillgänglig",
    },
    waiting_for_events: {
      headline: "Väntar på första sidvisningen",
      text: "PostHog är kontaktat, men inga sidvisningar har ännu returnerats för de senaste sju UTC-dagarna.",
      status: "Inga händelser",
    },
    available: {
      headline: "Inga sidvisningar under perioden",
      text: "PostHog returnerade noll sidvisningar för perioden. Övriga mätvärden redovisas separat.",
      status: "Data mottagen",
    },
  }[traffic.status];

  return (
    <section
      className={styles.section}
      aria-labelledby="hb-posthog-traffic-title"
    >
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>HANDLARBÖRSEN / WEBBTRAFIK</p>
          <h2 id="hb-posthog-traffic-title">Besök och trafik</h2>
          <p className={styles.subtitle}>
            PostHog · separat från marknadsplatsens affärsstatistik
          </p>
          {period && <p className={styles.subtitle}>Fast period: {period.firstDate}–{period.lastDate} UTC · senast hämtade mätvärden, inte realtid</p>}
        </div>
        <span
          className={styles.status}
          data-ready={connected ? "yes" : undefined}
        >
          <span className={styles.statusDot} aria-hidden="true" />
          {partial || (connected && traffic.dailyStatus && traffic.dailyStatus !== "available") ? "Delvis data mottagen" : details.status}
        </span>
      </header>
      <div className={styles.metricGrid}>
        <div
          className={styles.metric}
          data-ready={connected ? "yes" : undefined}
        >
          <span className={styles.metricLabel}>
            <Eye size={16} aria-hidden="true" /> Sidvisningar
          </span>
          <strong className={styles.metricValue}>
            {connected ? number(traffic.totalPageviews) : "—"}
          </strong>
          <span className={styles.metricNote}>Senaste 7 UTC-dagarna{connected && traffic.pageviewsSource === "web_overview" ? " · PostHog period" : ""}</span>
        </div>
        <div className={styles.metric}>
          <span className={styles.metricLabel}>
            <Users size={16} aria-hidden="true" /> Observerade unika besökare (7 dagar)
          </span>
          <strong className={styles.metricValue}>{periodVisitors === null ? "—" : number(periodVisitors)}</strong>
          <span className={styles.metricNote}>{periodVisitors === null ? "Periodens unika kunde inte verifieras" : "PostHogs periodvärde · dagliga unika summeras inte"}</span>
        </div>
        <div className={styles.metric}>
          <span className={styles.metricLabel}>
            <Users size={16} aria-hidden="true" /> Unika besökare idag
          </span>
          <strong className={styles.metricValue}>{connected && traffic.visitorsToday !== undefined ? number(traffic.visitorsToday) : "—"}</strong>
          <span className={styles.metricNote}>
            {connected && traffic.visitorsToday !== undefined ? "PostHog dagliga unika · UTC · inte antal bilhandlare" : "Inväntar verifierad identitetsmetod"}
          </span>
        </div>
        <div className={styles.metric}>
          <span className={styles.metricLabel}>
            <Activity size={16} aria-hidden="true" /> Sessioner
          </span>
          <strong className={styles.metricValue}>{sessions === null ? "—" : number(sessions)}</strong>
          <span className={styles.metricNote}>{sessionNote}</span>
        </div>
      </div>
      {connected && traffic.registrationPageviews !== undefined && (
        <div className={styles.chartSurface}>
          <h3>Intresse för registrering</h3>
          <p><strong>{number(traffic.registrationPageviews)}</strong> sidvisningar på /registrera under de senaste sju UTC-dagarna.</p>
          <p>Detta är visningar av registreringssidan, inte påbörjade eller slutförda registreringar. En besökare kan öppna sidan flera gånger.</p>
        </div>
      )}
      {connected && traffic.registrationSubmissions !== undefined && (
        <div className={styles.chartSurface}>
          <h3>Inskickade registreringar</h3>
          <p><strong>{number(traffic.registrationSubmissions)}</strong> mottagna inskickshändelser med analyssamtycke under de senaste sju UTC-dagarna.</p>
          <p>Siffran är samtyckt analys, inte alla registreringar. Den visar inte verifierad e-post eller godkända handlare.</p>
        </div>
      )}
      <div className={styles.chartSurface}>
        <div className={styles.chartHeading}>
          <div>
            <h3>Sidvisningar per dag</h3>
            <p>
              {period
                ? period.firstDate + "–" + period.lastDate + " · UTC"
                : "Grafen fylls först med verkliga mätvärden"}
            </p>
          </div>
          <BarChart3
            size={22}
            aria-hidden="true"
            className={styles.chartIcon}
          />
        </div>
        {hasData ? (
          <div
            className={styles.chart}
            role="img"
            aria-label={
              "Antal sidvisningar per dag: " +
              traffic.days
                .map((row) => row.date + ": " + row.pageviews)
                .join(", ")
            }
          >
            {traffic.days.map((row) => (
              <div key={row.date} className={styles.dayColumn}>
                <span className={styles.barValue}>{number(row.pageviews)}</span>
                <div className={styles.barTrack}>
                  <div
                    className={styles.barFill}
                    style={{
                      height:
                        String(Math.round((row.pageviews / peak) * 100)) + "%",
                    }}
                  />
                </div>
                <time className={styles.dayLabel} dateTime={row.date}>
                  {day(row.date)}
                </time>
              </div>
            ))}
          </div>
        ) : (
          <div className={styles.empty} role="status">
            <span className={styles.emptyIcon}>
              <LockKeyhole size={24} aria-hidden="true" />
            </span>
            <strong>{connected && !hasDaily ? "Dagliga mätvärden kunde inte verifieras" : partial ? "Perioddata delvis tillgänglig" : details.headline}</strong>
            <p>{connected && !hasDaily ? "Periodens uppmätta värden visas separat; inga dagliga värden eller registreringstal uppskattas." : partial ? "PostHog gav vissa periodvärden men inga verifierade sidvisningar per dag." : details.text}</p>
          </div>
        )}
      </div>

      {connected && traffic.dailyPageviewsTotal !== undefined && traffic.dailyPageviewsTotal !== traffic.totalPageviews && (
        <p className={styles.metricNote}>PostHogs periodvärde och den separata dagsserien skiljer sig. Dagsserien summerar till {number(traffic.dailyPageviewsTotal)}; periodvärdet visas utan att blandas ihop med den.</p>
      )}
      {connected && traffic.days.some(row => row.visitors !== undefined) && (
        <div className={styles.chartSurface}>
          <h3>Daglig trafik · UTC</h3>
          <p className={styles.tableHint}>Rulla i sidled för fler kolumner på en liten skärm.</p>
          <div style={{overflowX:"auto"}} role="region" aria-label="Daglig trafik, rulla i sidled för fler kolumner" tabIndex={0}>
          <table className={styles.trafficTable}>
            <thead><tr><th>Datum</th><th>Sidvisningar</th><th>Dagliga unika besökare</th><th>Visningar /registrera</th><th>Inskick (analys)</th></tr></thead>
            <tbody>{traffic.days.map(row => <tr key={row.date}><td>{row.date}</td><td>{number(row.pageviews)}</td><td>{row.visitors === undefined ? "—" : number(row.visitors)}</td><td>{row.registrationPageviews === undefined ? "—" : number(row.registrationPageviews)}</td><td>{row.registrationSubmissions === undefined ? "—" : number(row.registrationSubmissions)}</td></tr>)}</tbody>
          </table>
          </div>
          <p>Dagliga unika besökare summeras inte till ett unikt antal för hela veckan. Dagens siffror är ännu ofullständiga. Endast handlarborsen.se och www.handlarborsen.se ingår.</p>
        </div>
      )}
      {periodVisitors !== null && (
        <p className={styles.metricNote}>Observerade besökare mäts av PostHog, inte alla faktiska besök eller identifierade personer. Konfigurerade testkonton är exkluderade.</p>
      )}
      {sessions !== null && (
        <p className={styles.metricNote}>Sessioner är PostHogs cookieless-mätning för hela perioden, inte ett exakt antal personer.</p>
      )}
      <footer className={styles.footer}>
        <span>
          {period
            ? "Senast hämtad " +
              period.checkedAt.slice(0, 16).replace("T", " ") +
              " UTC"
            : "Inga uppskattade eller simulerade trafikvärden används"}
        </span>
        <a
          href="https://eu.posthog.com/"
          target="_blank"
          rel="noopener noreferrer"
        >
          Öppna PostHog <ArrowUpRight size={14} aria-hidden="true" />
        </a>
      </footer>
    </section>
  );
}
