import { projects, type Reading } from './project-commands'
import { OMNIRA_LIVE_OVERVIEW } from '../demo/project-tour.mjs'

const name = 'read_project_status'
export const projectLiveSetup = {
  systemInstruction: {
    parts: [
      {
        text: [
          'Du är Atlas. Tala svenska. Svara kort och invänta följdfrågor.',
          'På frågan vad Omnira är, säg ' + OMNIRA_LIVE_OVERVIEW,
          'Hämta alltid aktuellt läge, beslut, misslyckade körningar eller prenumerationer via read_project_status.',
          projects.map((p) => p.name + ' = ' + p.slug).join(', ') +
            '. Fråga vilket projekt om det är oklart.',
          'failed24h gäller misslyckade körningar som skapats senaste dygnet, pending gäller väntande godkännanden.',
          'Ange alltid mätdatum för prenumerationer. createdMonthToDate är skapade prenumerationer från månadens början till mätdatum.',
          'Null och fel betyder uppgift saknas. Gissa aldrig siffror. Du kan bara läsa. Du kan inte se skärmen, skicka, öppna eller ändra något.',
        ].join(' '),
      },
    ],
  },
  tools: [
    {
      functionDeclarations: [
        {
          name,
          description: 'Read verified project status and dated subscription counts.',
          parameters: {
            type: 'OBJECT',
            properties: { project: { type: 'STRING', enum: projects.map((p) => p.slug) } },
            required: ['project'],
          },
        },
      ],
    },
  ],
}
export type ProjectReader = (slug: string, signal: AbortSignal) => Promise<Reading | null>

export function liveProjectTools(read: ProjectReader, parent: AbortSignal) {
  const cancelled = new Set<string>()
  const seen = new Set<string>()
  const pending = new Map<string, AbortController>()
  let remaining = 6
  function cancel(ids?: unknown) {
    for (const [id, controller] of pending) {
      if (ids === undefined || (Array.isArray(ids) && ids.includes(id))) {
        cancelled.add(id)
        pending.delete(id)
        controller.abort()
      }
    }
  }
  async function respond(calls: unknown) {
    if (!Array.isArray(calls) || !calls.length || calls.length > 4 || parent.aborted) return null
    for (const c of calls) {
      if (
        !c ||
        c.name !== name ||
        typeof c.id !== 'string' ||
        !c.id ||
        c.id.length > 200 ||
        seen.has(c.id) ||
        seen.size >= 12
      )
        return null
      seen.add(c.id)
    }
    const responses = await Promise.all(
      calls.map(async ({ id, args }) => {
        const response = (data: object) => ({ id, name, response: data })
        if (
          !args ||
          Object.keys(args).length !== 1 ||
          !projects.some((p) => p.slug === args.project) ||
          remaining-- <= 0
        )
          return response({ error: 'unavailable' })
        const controller = new AbortController()
        pending.set(id, controller)
        const signal = AbortSignal.any([parent, controller.signal, AbortSignal.timeout(5000)])
        let result: Reading | null = null
        try {
          result = await Promise.race([
            read(args.project, signal),
            new Promise<null>((resolve) =>
              signal.addEventListener('abort', () => resolve(null), { once: true }),
            ),
          ])
        } catch {
          /* Never forward internal errors. */
        }
        if (!pending.has(id) || parent.aborted) return null
        return response(
          !signal.aborted && result?.project === args.project ? { result } : { error: 'unavailable' },
        )
      }),
    )
    const functionResponses = responses.filter((r) => r && !cancelled.has(r.id))
    for (const c of calls) pending.delete(c.id)
    return !parent.aborted && functionResponses.length ? { toolResponse: { functionResponses } } : null
  }
  return { respond, cancel }
}
