# WebBuilder · Effekter på startsidan

Öppna ett aktivt projekt i Omnira under `/build`. Välj **Effekter** i arbetsytan eller välj **Mer → Effekter** i mobilen. Välj motiv, granska kundnamnet och fyll i texterna. Skrolla eller dra i provytan. Välj **Använd på startsidan** och öppna **Preview** på startsidan av en sparad webbversion.

- **Bilvård** flyttar bilen mellan två miljöer och låter besökaren jämföra före och efter. WebGL använder en bildbaserad modell med separata hjul. Vid utebliven WebGL används canvas. Bil och kameravinkel är fasta.
- **Kaffe** fyller koppen vid skrollning. Kaffets geometri följer glaset i den medföljande bilden.
- **Produkt** låter besökaren vrida demoflaskan mellan 37 renderade vinklar. Välj 2–40 egna numrerade bilder i samma proportioner för en kundprodukt. Håll kamera, ljus och produktens mittpunkt stilla mellan exponeringarna. Webbbyggaren sorterar filerna numeriskt och konverterar lokalt till WebP. Bakgrunden är fast.

Kontrollera bildrättigheter och produktens utseende före leverans. Inga knappar skickar material eller publicerar webbplatsen.

## Leverans

**Kund-ZIP** innehåller webbplatsens HTML-filer och website.js. Öppna index.html för att prova webbplatsen. Det fullständiga projektpaketet innehåller även arbetsmaterial, brief, planer och historik. Behåll det internt. Båda nedladdningarna följer versionsvalet i Preview respektive Filer. Funktionen kräver en sparad webbversion. Med **Ta bort effekt** återställs ursprunglig preview och export.

## Lagring och avgränsning

Valet gäller projektets startsida över alla förhandsvisade versioner i den här webbläsarprofilen. IndexedDB använder operatör och projekt som nyckel. Rensad webbplatsdata tar bort valet inklusive egna produktbilder. Ingen molnsynkronisering eller import av projektpaket. Serverns sparade versioner, publiceringsflöden, designutkast och direkta API-exporter är oförändrade.

I den aktiva vyn läggs scenen före sidans första innehåll. Den körs i en egen skuggrot. Vid reducerad rörelse visas slutläget direkt. Endast den valda scenens kod och bilder följer med kundsidan. Skriptet är statiskt och tillåts med SHA-256. Kundtexter HTML-kodas. Originalets scriptpolicy, navigering och nätverksbegränsningar finns kvar.

## Verifiering från apps/web

- `vitest run lib/website-build/effects` kontrollerar bland annat säkerhetspolicy, kundtexter, filurval, kontrollsummor och oförändrade versioner.
- `playwright test -c playwright.atlas-studio-ui.config.ts` provar arbetsytan, inklusive tillämpning, omladdning, sidbyte och borttagning på dator och mobil.
- Kör databasberoende WebBuilder-tester med en egen lokal märkt testdatabas och en arbetare åt gången.
