import { OMNIRA_DEMO_PROJECTS } from './project-tour.mjs'

const step = (path, title, narration) => Object.freeze({ path, title, narration })
export const GUIDED_TOUR = Object.freeze([
  step('/atlas', 'Omnira och Atlas', 'Omnira samlar projekten på ett ställe. Atlas hjälper mig att se vad som hänt, vad som är viktigast och vad jag behöver besluta.'),
  ...OMNIRA_DEMO_PROJECTS.map(p => step('/projects/' + p.slug, p.name, p.name + '. ' + p.description)),
  step('/build', 'Bygg med Atlas', 'Bygg med Atlas är arbetsytan där vi tar fram webbplatser och granskar förslag innan de publiceras.'),
  step('/trading', 'Trading', 'I Trading tittar vi på hur en strategi kan följas upp i diagram och granskas. Den här visningen lägger inga riktiga order.'),
  step('/crypto-lab', 'Crypto Lab', 'Crypto Lab är ett separat labb för kryptostrategier. Här provar vi strategier i simulerad handel, utan riktiga pengar.'),
  step('/atlas/office', 'Omnira Office', 'Office är den virtuella arbetsplatsen. På datorn kan vi även öppna kontoret i Unreal. Ingen extern app startas automatiskt i den här visningen.'),
])

export function tourHref(step) {
  return GUIDED_TOUR.includes(step) ? step.path + '?ui=vnext' : null
}
