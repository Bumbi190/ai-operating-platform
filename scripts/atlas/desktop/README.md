# Atlas på Hultgren

I **Atlas Live** kan du prata om projekt, styra datorn och få mejl upplästa i samma samtal. Windows, Node 22, Python 3.12 och Brave på de granskade sökvägarna krävs för alla kommandon.

1. Kör `node --test control.test.mjs` och starta `node control.mjs` från den här mappen. På Hultgren finns genvägen **Atlas Styrning**. Starta den befintliga rösttjänsten om den inte redan körs.
2. För flikläsning, öppna tillägg i Brave, aktivera utvecklarläge och välj **Läs in okomprimerat**. Välj endast mappen `mejl` som innehåller manifestet och worker.js. Ladda om [Atlas](https://app.omniraos.se/atlas?ui=vnext) i samma profil.
3. Öppna **Atlas Live**, välj **Anslut Hultgren** och kontrollera att koden matchar dialogen i Windows innan du godkänner. Tillåt lokalt nätverk och mikrofon för app.omniraos.se om webbläsaren frågar.
4. Välj **Koppla mejlflikar**. Klicka på tillägget **Atlas – läs mejl** i varje önskad flik inom 90 sekunder. Välj rätt konto i Gmail och Handlarbörsens konto i Strato Webmail. Om du kopplar igen behöver du välja båda på nytt.
5. Välj **Starta Atlas Live**. När Hultgren är ansluten tolkas talet först lokalt. Om Gemini är valt skickas ljudet från det som tolkas som allmänna frågor till Gemini i högst 45 sekunder. Undvik att säga privata uppgifter. Dator, mejl och projekt fortsätter lokalt i samma panel i upp till tio minuter totalt. Utan ansluten dator går samtalsljudet direkt till Gemini om det alternativet är valt.
6. Säg ”Hej Atlas” före varje dator- eller mejlkommando. **Avsluta Atlas Live** avslutar. Klick på tillägget igen i en kopplad flik avslutar båda flikdelningarna. Den som hörs vid mikrofonen kan ge kommandon. Använd hörlurar i delade rum.

| Säg efter ”Hej Atlas” | Resultat |
| --- | --- |
| Öppna kalkylatorn, öppna anteckningar, öppna Brave, öppna kalendern, öppna Gmail eller öppna Strato | Ett förvalt program eller en fast webbplats |
| Höj volymen, sänk volymen, spela eller pausa, nästa låt | En medietangent |
| Läs Gmail eller läs Strato | Upp till tre synliga rubriker i vald lista eller senast expanderade synliga mejlet i läsvyn, högst 8 192 tecken |
| Läs Handlarbörsens mejl | Upp till tre sparade poster i Omnira med synktid och varning vid gammal synk |
| Läs mejl nummer två | Förhandsvisning i vald flik, eller komplett tidigare vald text från sparad Strato-post om tillgänglig |
| Fortsätt läsa | Nästa textstycke |

Öppna själv ett mejl i webbläsaren för att läsa mer än förhandsvisningen. Flikläsaren byter aldrig sida, skriver, skickar eller tar bort något. Andra vyer, ändrad webbdesign och skyddade ramar kan hindra läsning. Stäng delningen innan du byter konto. Mejlen behandlas som text och skickas till den lokala uppläsaren. Vanlig uppläsning kan inkludera känsliga koder och citerad text.

Webben kontrollerar ägarbehörighet och driftstopp för varje åtgärd. Datorprogrammet lyssnar på 127.0.0.1 port 19355 och kräver en separat tidsbegränsad nyckel efter lokalt godkännande. Styrningen har en fast lista med åtgärder. Inga valfria kommandorader eller sökvägar tas emot. Tillståndet ligger i minnet i högst tio minuter. Inget startas automatiskt vid inloggning.

För återställning, stäng panelen, ta bort tillägget i Brave och avsluta endast processen för control.mjs. Ta bort genvägen Atlas Styrning. Den separata rösten på 19354 och den befintliga mejlsynken behöver inte ändras.
