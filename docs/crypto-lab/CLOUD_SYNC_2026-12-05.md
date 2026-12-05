# Omnira Crypto Lab – privat molnsynk och dashboard (2026-12-05)

## Säkerhetsmodell
- Den befintliga paper trading-motorn på Hultgren är **kanonisk och orörd**.
- Fortfarande endast BTC/USD och ETH/USD, **PAPER_ONLY**, ingen hävstång eller riktig order.
- Molnet får **endast** en verifierad, begränsad kopia av journalens senaste status, statistik, senaste affärer, agenter och max 720 timvärden. Ingen handelsorder och inget konto-API.
- Payload produceras i `scripts/crypto-lab/cloud/serialize.mjs`, efter `verifyState` (hashkedjan måste stämma).
- Upload från Hultgren använder 256-bitars slumpgenererad **separat synkroniseringsnyckel**, aldrig någon börsnyckel eller Supabase service-role-nyckel.
- Nyckeln förvaras utanför Git i `%LOCALAPPDATA%/Omnira/CryptoLab/ingest-token-v1.txt`, med skyddad ACL. **Rånyckeln får inte loggas, klistras in eller skickas i chatt.**
- Endast hash SHA-256 av enhetens nyckel finns i `public.crypto_paper_devices`. Behörighet är kopplad till den enda aktiva ägaren.
- Endast tjänsterollen får lägga upp en ny sammanfattning via `crypto_paper_accept_snapshot`; för användare är funktionen otillgänglig.
- Endast autentiserad ägare får läsa `public.crypto_paper_snapshots`; RLS + explicit SELECT-grant. `anon` saknar rätt att läsa och `authenticated` saknar skrivbehörighet.
- Ingest-API `POST /api/crypto-lab/ingest` är avstängt tills `OMNIRA_CRYPTO_CLOUD_INGEST_ENABLED=true` sätts i servermiljön.
- Endast `https://omniraos.se/api/crypto-lab/ingest` (eller godkänt Omnira-värdnamn) får användas av synkroniseringsklienten. Den följer inga redirects.
- Varje uppladdning valideras för `PAPER_ONLY`, strategiversion, beloppsgränser, tidsstämplar och datastorlek. DB-funktionen kräver växande sequence och tillåter identisk retry utan dubblering.

## Lägesrapport från verifiering
- Migration skapades lokalt med Supabase CLI och applicerades på **AI Operating Platform**, Supabase-projektet i `eu-west-1`. Historikversion: `20261205110950`.
- Verifierat: RLS aktiv på båda tabeller, ingen anon-select, endast användarrollen SELECT på snapshot, ingen användar-INSERT, endast tjänsterollen EXECUTE på RPC.
- Verifierat: utan autentiserad användaridentitet syns **0** rader; när testets ägaridentitet tillämpas syns **1**.
- Verifierat: första faktiska paper-demosnapshoten accepterades som sequence **517**, **9 497,12 USD** i simulerat saldo, **19** avslutade affärer och **512** historiska timvärden.
- Verifierat: identisk retry accepteras, äldre sequence avvisas.
- Inga ändringar i Windows-uppgiften `OmniraCryptoLabPaper`, dess kod eller råjournalen.
- Webbpanelen har koden för en owner-only Supabase-läsning samt fallback för lokal journal i utvecklingsmiljö; publicerad webbläsarkontroll återstår.

## Drift efter release (inte aktiverad per 2026-12-05)
Windows på Hultgren, från ny godkänd kodgren med Node 22+:

```powershell
node scripts/crypto-lab/cloud/sync.mjs --dry-run
$env:OMNIRA_CRYPTO_SYNC_URL='https://omniraos.se/api/crypto-lab/ingest'
node scripts/crypto-lab/cloud/sync.mjs
```

- **Kör inte synkroniseringen automatiskt innan produktionsrouten är testad.**
- Lägg senare in en separat schemalagd upload cirka 5 minuter efter paper-motorns timkörning; den får inte ersätta eller stoppa paper-runnern.
- Synkstatus bör jämföras med `node scripts/crypto-lab/cli.mjs status` och senaste `last_sequence` i Supabase. Se skillnad mellan `fetch succeeded`, `snapshot accepted` och `rendered in browser`.
- Vid fel: stäng av enbart upload-jobbet eller feature flag. Fortsätt lokal paper-simulering oförändrad.
- Riktiga pengar kräver nytt uttryckligt godkännande efter framåttestning och riskgranskning. Molnsynk ger aldrig rätt till riktig handel.

## Kvarvarande releasegrindar
1. Förankra ovanstående granskade commits ovanpå senaste `origin/main`, utan att röra Axels tradinggren.
2. Kör Node-, Vitest- och TypeScript-tester samt lokalt Next-build och säkerhetsgranskning.
3. Gör ett avgränsat Vercel preview-test med rätt projekt och miljö, och kontrollera att inloggning och owner-only RLS fungerar.
4. Aktivera först därefter serverns import-route i godkänd produktionsmiljö, inte i andra projekt.
5. Installera upload-schema när serverfunktionen svarar korrekt; kontrollera två lyckade cykler utan dubbletter.
6. Följ 30-dagarsresultatet via den oförändrade kanoniska journalen, inte molnkopia eller historiska simuleringar.

## Kostnad och risk
- Extra tjänster: **inga**. Befintligt Supabase-projekt + befintligt Omnira/Vercel.
- Förväntad datastorlek: ~35 kB per snapshot, en överföring per timme när aktiverat, en overwritad rad per ägare.
- Remote build/deploy kan använda redan befintlig Vercel-kvot; gör inte obevakade massbyggen eller extra abonnemang.
- Hosted Next.js i projektet är pinnat till 14.2.29 och npm ger en säkerhetsvarning. Separat uppgradering/granskning bör ske inför bredare produktionsutökning.

## 5 december – verifierad integrationsgrind

- Strikt migrationsguard testad mot den faktiska produktionsledgern: **PASS**, 183 kanoniska SQL-filer / 169 enforced / 206 unika registrerade namn, inga okända eller dubbla. De 14 frysta grandfathered- och 30 legacy-reglerna är oförändrade.
- Lokal fullständig Next.js-produktionsbyggning: **PASS** med enbart projektets publika Supabase-URL/anon-nyckel som temporära processvariabler. Ingen service-role-nyckel behövde kopieras till lokal dator eller Git.
- Bygget innehåller de dynamiska sidorna /crypto-lab och /api/crypto-lab/ingest. Normal TypeScript-kontroll och riktade tester godkända.
- Startpushen av den nya grenen skapade ingen preview därför att Vercel-projektets *Ignored Build Step* stoppar en preview-branch utan associerat pull request-ID. GitHub PR #668 är nu skapat som **draft**. Skyddsinställningen i Vercel har inte ändrats.
- Release är **inte** godkänd enbart av ett lokalt bygge. Kräver faktisk preview, inloggad owner-read, riktiga fel- och säkerhetstester i målmiljön och separat godkännande av produktionsaktivering.

## Meny och livegraf i preview

- **Crypto Lab** ligger separat från Axels Trading i Omniras dator- och mobilmenyer för verifierad plattformsoperatör. Samma operatörskontroll gäller sidan och det nya skrivskyddade API:t. Cloudläsning är fortfarande RLS-bunden till den inloggade ägaren.
- Grafen hämtar offentliga femminutersljus från Kraken ungefär var 30:e sekund medan fliken är synlig. Demostatistik, plan och position hämtas separat från den timvisa körningens senaste verifierade sammanfattning. Gammal demodata märks tydligt och används inte som en aktuell plan.
- Aktiv simulering ritas med faktisk ingång, stop-loss och mål från demojournalen. En plan är en bevakningsreferens från den senaste lämpliga agentanalysen, aldrig en väntande order. Äldre snapshots utan referensen stöds men ger inte en plan.
- Grafens automatiska läsning aktiverar inte molnuppladdningen. På Hultgren kan en lokal operatörssession läsa den verifierade lokala journalen direkt. I preview kräver aktuella positioner och bevakningsplaner nyare snapshots från en separat godkänd synk; skydd och produktionsflaggor ändras inte av grafen.
