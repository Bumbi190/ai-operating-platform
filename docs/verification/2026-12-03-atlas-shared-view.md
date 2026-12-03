# Atlas delad vy — lokal verifiering

Arbets-ID `ATLAS-DELAD-VY-20261203`. Bas `f3b3efdad19b0dd214a7a2882339f3ad02ce0a79`. Git-preflight gav `new_branch_approved` efter inventering av 126 öppna PR:er. PR #631 gäller den äldre Nova Desktop-loopbacken. PR #408 gäller den separata Windows-kodbrokern och ändras inte här.

## Användarflöde

1. Öppna en vanlig Atlas-konversation och klicka på **Dela vy**. Webbläsaren låter dig välja en flik, ett fönster eller en skärm.
2. Atlas-chatten visar en enskild bild. Fångsten avslutas direkt och skickar inget ljud. Bilden går inte till modellen förrän användaren skickar frågan.
3. Bilden analyseras separat från historik och projektsammanhang. Inga verktyg eller terminalkommandon erbjuds i den turen. Frågan och svaret kan sparas som text i den egna konversationen. Bilden läggs inte i konversationsdatabasen.
4. **Bifoga bild** är fortfarande tillgängligt i webbläsare utan stöd för skärmdelning.

## Verifiering

- 42/42 fokuserade Vitest-tester, inklusive bildfångst, ägargräns, verktygsfri analys, avslag, bildtransport genom OpenAI-adaptern och ordinarie konversationsägarskap.
- Brave och Chrome på Hultgren behandlade en syntetisk 800 × 600-vy med riktig MediaStream-, video- och JPEG-kod. Två signaturpixlar verifierades, alla spår stoppades och ingen webbförfrågan gjordes. Webbläsarens systemdialog och en riktig inloggad session ingick inte.
- Tre fel i `lib/qa/atlas-chat.test.ts` reproducerades med samma testnamn på opåverkad huvudgrensbas. Ingen av de tre gäller den delade vyn.
- Full typkontroll rapporterade samma 12 diagnostikposter i bas och kandidat. Inga nya typfel.
- Terminalåtkomst till Hultgren och rätt D:-projektrot verifierades separat i denna arbetschatt. Det är inte bevis på att Atlas kan använda den terminalen.
- Inga betalda modellanrop, flaggändringar, scheman, pushar eller driftsättningar.

## Nästa moment

Testa systemdialogen och den skyddade chattkedjan med en inloggad operatör. Koppla sedan en uttrycklig felsökningsarbetsorder till den registrerade Hultgren-arbetaren, med befintliga projekt- och arbetskopiegränser. Den kursen kräver inte att den delade bilden får terminalbehörighet. För att kalla flödet sammanhängande ska samma arbetsorder visa resultatet från Hultgren också när den öppnas på Pixel.

## Uppföljning — röst mitt i samtalet

Samma arbetsspår. **Dela vy i samtalet** finns i det globala röstsamtalet, även i den minimerade panelen. Användaren väljer källan en gång via webbläsaren. Därefter tar en uttrycklig röstfråga, som ”Atlas, sammanfatta den här sidan”, en enskild bild från den valda vyn och skickar frågan i samma konversation. Inget extra Skicka och ingen förhandsbild behöver hanteras. Atlas kan också ge ett skrivförslag baserat på det som är synligt. Det är inte en läsning av hela sidans osynliga innehåll.

Ingen bild kodas eller skickas mellan uttryckliga frågor. En vanlig talad fråga får ingen bildbilaga. Om delningen stoppas före en väntande fråga skickas, används inte den gamla bilden. Delningen stängs när samtalet avslutas och kan även stoppas separat. Den verktygsfria bildhanteringen från första etappen gäller också under samtalet. Webbläsare utan skärmdelning har fortfarande det ordinarie bildbilageflödet.

- 69/69 fokuserade tester och 2/2 avgränsade Chrome/Playwright-flöden på Hultgren. Testet använde den riktiga Atlas-röstkoden, webbläsarens media-, video- och JPEG-flöde, en syntetisk delad yta, inspelat testljud och simulerade providergränser. Det verifierade byte av innehåll efter val av vy, vanlig navigering utan tappad delning, automatiskt bildbärande chattanrop, uppläsningsanrop och att spåret stoppade när samtalet avslutades.
- Test utan delning gav en instruktion att dela en vy och skickade ingen chattfråga till modellen. Ingen kostnad eller produktionsändring.
- Webbläsarens riktiga systemdialog, din fysiska mikrofon och en riktig inloggad Omnira-session återstår att verifiera tillsammans.
