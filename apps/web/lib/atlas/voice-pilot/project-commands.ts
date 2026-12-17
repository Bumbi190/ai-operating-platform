import { OMNIRA_DEMO_PROJECTS } from '../demo/project-tour.mjs'

// Only this reviewed vocabulary may be pronounced or sent to Gemini.
// The server checks ownership independently on every read.
export const projects = OMNIRA_DEMO_PROJECTS
export type Reading = {
  project: string
  measuredAt: string
  running: number | null
  failed24h: number | null
  pending: number | null
  subscriptions: null | {
    asOf: string
    active: number | null
    createdMonthToDate: number | null
  }
}
export type Command =
  | { kind: 'status' | 'subscriptions' | 'open'; slug: string }
  | { kind: 'help' | 'choose' | 'stop' | 'unsupported' | 'overview' }

const normalize = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '')

export function wakePhrase(text: string, followup: boolean) {
  const heard = /^(?:hej[ ,.!-]*)?atlas\b[ ,.!?-]*/i
  if (!heard.test(text) && !followup) return null
  return text.replace(heard, '') || 'Hej'
}

export function commandFor(input: string, previous = ''): Command {
  const clean = normalize(input)
  if (/^(avsluta|stangav|stopp|laggpa)(atlas|samtalet|mikrofonen)?$/.test(clean)) return { kind: 'stop' }
  if (/^(hjalp|vadkandugora|hej|hejatlas|atlas)$/.test(clean)) return { kind: 'help' }
  if (/^(vilka(projekt|foretag)(finns|harvi|hardu)?|vadaromnira|ge(en|migen)oversikt)$/.test(clean))
    return { kind: 'overview' }
  const found = projects.filter(
    (p) =>
      clean.includes(normalize(p.name)) ||
      clean.includes(normalize(p.slug)) ||
      (p.slug === 'ai-media-automation' && clean.includes('thepromt')),
  )
  if (found.length > 1) return { kind: 'choose' }
  const slug = found[0]?.slug ?? previous
  if (/skicka|radera|publicera|godkann(?!ande)|betala|kopett|avprenumerera|tabort/.test(clean))
    return { kind: 'unsupported' }
  const kind = /prenumer|abonnemang|subscrib|hurmanganya/.test(clean)
    ? 'subscriptions'
    : /^(oppna|visa|gatill)/.test(clean) && found.length && !/status|korning|fel|beslut/.test(clean)
      ? 'open'
      : found.length || /status|laget|misslyck|vantar|korning|godkannande|beslut/.test(clean)
        ? 'status'
        : null
  if (!kind) return { kind: 'unsupported' }
  if (!projects.some((p) => p.slug === slug)) return { kind: 'choose' }
  return { kind, slug }
}

export function formatReading(row: Reading, subscriptions: boolean) {
  const name = projects.find((p) => p.slug === row.project)?.name
  if (!name) throw Error('unknown_project')
  if (subscriptions) {
    const s = row.subscriptions
    if (!s) return name + ' saknar tillgänglig prenumerationsstatistik.'
    const active =
      s.active === null
        ? 'Antalet aktiva prenumerationer saknas'
        : `Det fanns ${s.active} aktiva prenumerationer`
    const created =
      s.createdMonthToDate === null
        ? 'Antalet nya saknas'
        : `Sedan månadens början hade ${s.createdMonthToDate} tillkommit`
    return `${name}, mätning från ${s.asOf}. ${active}. ${created}.`
  }
  const running =
    row.running === null
      ? 'Antalet pågående körningar är okänt'
      : row.running === 1
        ? 'En körning pågår'
        : row.running === 0
          ? 'Inga körningar pågår'
          : `${row.running} körningar pågår`
  const pending =
    row.pending === null
      ? 'Antalet väntande beslut är okänt'
      : row.pending === 1
        ? 'Ett beslut väntar'
        : row.pending === 0
          ? 'Inga beslut väntar'
          : `${row.pending} beslut väntar`
  const failed =
    row.failed24h === null
      ? 'Antalet misslyckade körningar är okänt'
      : `Av körningarna som skapades senaste dygnet har ${row.failed24h} misslyckats`
  return `${name}. ${running}. ${pending}. ${failed}.`
}
