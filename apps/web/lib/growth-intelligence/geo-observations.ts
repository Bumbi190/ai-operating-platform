/**
 * Dated public observations only. Never provider telemetry or evidence of
 * AI-engine visibility. No requests, credentials, spend or action execution.
 * The owner-scoped company-metrics registry is the caller.
 */
import type { Company } from "@/lib/overview/company-metrics";

type Audit = {
  site: string;
  observations: readonly string[];
  sourceUrls: readonly string[];
  webSample: string;
  actions: readonly string[];
  questions: readonly string[];
  conversionGoal: string;
  recheck?: { at: string; label: string; observations: readonly string[]; resolved: string; next: string };
};

const baselineDate = "2027-01-01";
const audits: Record<string, Audit & { name: string; id?: string }> = {
  "familje-stunden": {
    name: "Familje-Stunden", id: "77cda551-57c9-4dc0-b019-1bb6438777f7",
    site: "https://familje-stunden.se/",
    observations: [
      "Startsida HTTP 200, canonical till sig själv, index/follow. Fyra JSON-LD-script; rå HTML saknar h1 (appskal, inte ett bevis på att indexering misslyckas).",
      "robots.txt tillåter wildcard men saknar Sitemap-direktiv. sitemap.xml är giltig XML med tre adresser: /, /spel, /dinosauriespel."
    ],
    sourceUrls: ["https://familje-stunden.se/", "https://familje-stunden.se/robots.txt", "https://familje-stunden.se/sitemap.xml"],
    webSample: "Sågs i ett begränsat neutralt webbsök utan varumärket. Inte verifierad AI-citering.",
    actions: ["P1: Lägg in Sitemap-direktiv och kontrollera att viktiga publika landningssidor finns i XML.", "P2: Serverrendera eller förhandsrendera viktiga publika rubriker och svar; behåll medlemsinnehåll skyddat.", "P3: Validera befintliga strukturerade data mot innehållet."],
    questions: ["Vad kan man göra med barn hemma en regnig dag?", "Hur fungerar ett digitalt månadsäventyr för familjer?", "Vilka dinosaurieaktiviteter kan barn prova gratis?"],
    conversionGoal: "Verifierad provstart (inte bara klick)."
  },
  "gainpilot": {
    name: "GainPilot",
    site: "https://gainpilot.se/",
    observations: [
      "Startsida HTTP 200; rå HTML saknar h1 och JSON-LD; canonical ej hittad (SPA-skal, inte bevis på att indexering misslyckas).",
      "robots.txt tillåter wildcard, saknar Sitemap-direktiv. /sitemap.xml svarar HTTP 200 med HTML i stället för XML."
    ],
    sourceUrls: ["https://gainpilot.se/", "https://gainpilot.se/robots.txt", "https://gainpilot.se/sitemap.xml"],
    webSample: "Inte sedd i det begränsade neutrala urvalet. Varumärkessökning hittade sidan; inget AI-resultat verifierat.",
    actions: ["P1: Ersätt appskalets /sitemap.xml med faktisk XML och ange den i robots.txt.", "P1: Serverrendera publik landningssida med unik rubrik, canonical och läsbar produkttext.", "P2: Lägg till korrekt, validerad produktinformation i strukturerade data. Indexera inte personliga träningsvyer."],
    questions: ["Hur får jag ett träningsprogram efter min utrustning och nivå?", "Hur följer jag min styrkeutveckling och personbästa?", "Hur byter jag en övning i min träningsplan?"],
    conversionGoal: "Verifierad betaansökan eller slutförd onboarding.",
    recheck: {
      at: "2027-01-01T13:13:00+01:00", label: "1 januari 2027, 13:13 CET",
      observations: ["Publik sitemap.xml HTTP 200 med application/xml och endast startsidan som loc. robots.txt har Sitemap-direktiv.", "Okänd XML-adress gav 404; privata sidor, autentisering och API hade noindex. Startsida och tillhörande resurser svarade korrekt."],
      resolved: "Den tidigare felaktiga HTML-sitemapens format och Sitemap-direktivet är rättade vid efterkontrollen.",
      next: "Kontrollera läsbar serverrenderad produkttext, canonical och strukturerade produktdata i nästa manuella genomgång; ingen aktuell indexering eller konvertering är verifierad."
    }
  },
  "handlarborsen": {
    name: "Handlarbörsen", id: "8f673c09-1c8f-4d78-876e-4c14bf1c89b3",
    site: "https://www.handlarborsen.se/",
    observations: [
      "Domän utan www omdirigerar 308 till www; startsida HTTP 200 med en h1. Canonical ej hittad; inga JSON-LD-script i rå HTML.",
      "robots.txt och sitemap.xml på www svarar HTTP 404."
    ],
    sourceUrls: ["https://handlarborsen.se/", "https://www.handlarborsen.se/", "https://www.handlarborsen.se/robots.txt", "https://www.handlarborsen.se/sitemap.xml"],
    webSample: "Inte sedd i det begränsade neutrala urvalet. Varumärkessökning hittade en LinkedIn-sida; inget AI-resultat verifierat.",
    actions: ["P1: Publicera robots.txt och giltig sitemap.xml för avsedda publika sidor; respektera B2B-inloggning.", "P1: Ange konsekvent canonical på www och validera omdirigeringar.", "P2: Skapa saklig publik guide för verifiering, annonsering och hjälp att komma igång; inga påhittade lagerstorlekar."],
    questions: ["Hur köper och säljer bilhandlare bilar mellan företag?", "Hur blir jag verifierad som bilhandlare?", "Hur lägger jag upp min första bil?"],
    conversionGoal: "Verifierad återförsäljarregistrering och första publicerade annons.",
    recheck: {
      at: "2027-01-01T13:04:00+01:00", label: "1 januari 2027, 13:04 CET",
      observations: ["Publik www-startsida svarade; robots.txt HTTP 200 text/plain och sitemap.xml HTTP 200 giltig XML med fem publika adresser.", "Privat app har noindex och omdirigerar till autentisering."],
      resolved: "robots.txt och sitemap.xml som tidigare gav 404 är åtgärdade vid efterkontrollen.",
      next: "Kontrollera canonical på publika sidor och utvärdera en faktabaserad publik guide för verifiering och annonsering; ingen aktuell indexering eller konvertering är verifierad."
    }
  },
  "vimelo": {
    name: "VIMELO", id: "bfe68a52-7ccf-4c8e-8304-2e0414b69e36",
    site: "https://vimelo.se/",
    observations: [
      "Startsida HTTP 200, canonical till sig själv, en h1 och ett JSON-LD-script i rå HTML. robots.txt tillåter wildcard och har Sitemap-direktiv.",
      "Giltig sitemap.xml innehåller bara /, /integritet och /villkor. Sex länkade exempel har noindex; de är fiktiva och ska förbli avindexerade."
    ],
    sourceUrls: ["https://vimelo.se/", "https://vimelo.se/robots.txt", "https://vimelo.se/sitemap.xml"],
    webSample: "Inte sedd i det begränsade neutrala urvalet. Verifierad officiell varumärkesträff saknas i den kontrollen; inget AI-resultat verifierat.",
    actions: ["P1: Förbered separata faktabaserade tjänstesidor och inkludera endast godkända publika adresser i sitemap.", "P2: Beskriv aktuell teknisk validering av AI-receptionen och verkligt erbjudande; undvik löften om färdig teknik eller fiktiva kundcase.", "P2: Behåll noindex på fiktiva exempel. Granska innehåll och aktuella priser med ägarna innan publicering."],
    questions: ["Vad kostar en hemsida för ett serviceföretag?", "Hur fungerar en AI-receptionist vid missade samtal?", "Hur kan ett företag få fler lokala kundförfrågningar?"],
    conversionGoal: "Verifierad bokad demo eller kvalificerad offertförfrågan."
  }
};

export const geoBaselineDate = baselineDate;
export function getGeoObservation(company: Company): Audit | null {
  // Static public evidence is tied to exact known brand slugs/name and, where
  // independently present in the existing registry, the actual project ID.
  if (!Object.hasOwn(audits, company.slug)) return null;
  const entry = audits[company.slug];
  if (entry.name !== company.name || (entry.id && entry.id !== company.id)) return null;
  return entry;
}

export const geoMeasurementGaps = [
  { title: "AI-citeringar", status: "Ej ansluten", note: "Kräver daterade, faktiska svar med källa till rätt domän och dokumenterat urval." },
  { title: "AI-hänvisad webbtrafik", status: "Ej ansluten", note: "Kräver projektverifierad referrer/UTM-data från faktisk analyskälla. Vanlig webbtrafik räknas inte som AI-trafik." },
  { title: "AI-hänvisade konverteringar", status: "Ej ansluten", note: "Kräver korrekt kopplade konverteringshändelser från samma definierade hänvisningskohort." },
  { title: "Sökdata", status: "Ej ansluten", note: "Ingen verifierad Search Console- eller Bing-anslutning i denna vy." }
] as const;
