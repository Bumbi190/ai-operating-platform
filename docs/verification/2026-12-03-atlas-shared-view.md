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
