const projects = [
  ['handlarborsen','Handlarbörsen','Bilhandel','En marknadsplats för begagnade bilar mellan bilhandlare.'],
  ['familje-stunden','Familje-Stunden','Sagor och lek','Sagor och lek för barn och vuxna tillsammans.'],
  ['gainpilot','GainPilot','Träning','En träningsapp för att planera och följa dina pass.'],
  ['ai-media-automation','The Prompt','AI-nyheter','Ett engelskspråkigt nyhetsformat om AI med artiklar och korta videor.'],
]
export const OMNIRA_DEMO_PROJECTS = Object.freeze(projects.map(([slug,name,category,description])=>Object.freeze({slug,name,category,description,href:'/projects/'+slug+'?ui=vnext'})))
export const OMNIRA_DEMO_INTRO = 'Omnira samlar dina projekt. Atlas hjälper dig att förstå läget och välja nästa steg.'
export const OMNIRA_DEMO_END = 'I projektvyerna ser du arbetsflöden, kostnader och publiceringar.'
export const OMNIRA_DEMO_EXTRAS = 'Bygg med Atlas hjälper oss att bygga webbplatser. Trading granskar strategier, Crypto Lab simulerar kryptohandel och Office är det virtuella kontoret.'
export const OMNIRA_DEMO_SCRIPT = [OMNIRA_DEMO_INTRO,...OMNIRA_DEMO_PROJECTS.map(p=>p.name+'. '+p.description),OMNIRA_DEMO_EXTRAS].join(' ')
export const OMNIRA_DEMO_CONTEXT =
  'En bred fråga om vad Omnira är eller gör, till exempel ”ge mig en sammanfattning vad Omnira är och vad Omnira gör”, betyder att du ska ge hela den korta genomgången, även om användaren inte säger ordet projekt. ' +
  'Svara direkt på svenska: förklara hur Omnira och Atlas används och nämn alltid alla fyra projekten med en kort mening var i samma svar. Avsluta med Bygg med Atlas, Trading, Crypto Lab och Office. ' +
  'Håll genomgången till cirka 75 ord, utan hälsning eller följdfråga, så att alla fyra hinns med. Gäller även om användaren ber om ett kort svar. ' +
  'Om frågan uttryckligen gäller ett enda projekt, svara bara på det. Gissa inte om kunder, siffror eller vad som är publicerat. ' +
  'Använd följande som kort muntligt svar på en bred fråga: ' + OMNIRA_DEMO_SCRIPT

/** Owner Live has a shorter answer budget than the guided/web tour. */
export const OMNIRA_LIVE_OVERVIEW =
  'Omnira samlar Handlarbörsen för bilhandel, Familje-Stunden för sagor, GainPilot för träning och The Prompt för engelska AI-nyheter. ' +
  'Atlas hjälper mig välja nästa steg. Här finns också Trading, Crypto Lab, Office och Bygg med Atlas.'
export const OMNIRA_LIVE_CONTEXT =
  'Svara på svenska. Inga externa verktyg eller kontouppgifter. ' +
  'Om användaren frågar vad Omnira är eller gör, ber om en sammanfattning eller frågar vilka projekt som finns: läs följande svar ordagrant direkt. ' +
  'Första meningen är obligatorisk och ska komma först, även om användaren ber om ett mycket kort svar. Inga inledningar eller följdfrågor före den. ' +
  'Säg hela varje projektnamn. På frågor om ett enskilt projekt eller på en uttrycklig hälsningsbegäran, svara bara på just den frågan. Gissa inte om kunder eller siffror. ' +
  'Det exakta svaret på en bred fråga är: ' + OMNIRA_LIVE_OVERVIEW
