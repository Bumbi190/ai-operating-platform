const projects = [
  ['handlarborsen','Handlarbörsen','Bilhandel','Marknadsplats där professionella bilhandlare köper och säljer begagnade bilar till varandra.'],
  ['familje-stunden','Familje-Stunden','Sagor och lek','Digitala månadsäventyr där barn och vuxna får en saga och aktiviteter att göra tillsammans.'],
  ['gainpilot','GainPilot','Träning','En träningsapp för att planera pass, följa sin utveckling och byta övningar när det behövs.'],
  ['ai-media-automation','The Prompt','AI-nyheter','Ett svenskt nyhetsformat om AI som samlar material till artiklar och korta videor.'],
]
export const OMNIRA_DEMO_PROJECTS = Object.freeze(projects.map(([slug,name,category,description])=>Object.freeze({slug,name,category,description,href:'/projects/'+slug+'?ui=vnext'})))
export const OMNIRA_DEMO_INTRO = 'Omnira är ett AI-drivet operativsystem under utveckling. Det samlar mina projekt i en arbetsyta, med Atlas som ingång för att förstå läget och välja nästa steg.'
export const OMNIRA_DEMO_END = 'På morgonen börjar jag i Atlas: vad har ändrats, vad är viktigast idag och vad behöver jag besluta? I projektet ser jag kostnader, publiceringar och arbetsflöden. Atlas hjälper mig att prioritera, men åtgärder styrs av behörighet och godkännande. I Bygg med Atlas går jag från idé till utkast.'
export const OMNIRA_DEMO_SCRIPT = [OMNIRA_DEMO_INTRO,...OMNIRA_DEMO_PROJECTS.map(p=>p.name+'. '+p.description),OMNIRA_DEMO_END].join(' ')
export const OMNIRA_DEMO_CONTEXT = 'Om André frågar om Omnira eller projekten, utgå från följande läraranpassade fakta. Gissa inte om kunder, siffror eller vad som är publicerat. På en fråga om alla projekt, nämn de fyra som ingår i demon. Börja med Omnira och Atlas; säg en kort mening per projekt. '+OMNIRA_DEMO_SCRIPT
