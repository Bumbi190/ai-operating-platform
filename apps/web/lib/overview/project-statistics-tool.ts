import 'server-only'
import { resolveProjectSlug } from '@/lib/nav/registry'
import { readProjectStatistics } from './project-statistics-reader'

export const PROJECT_STATISTICS_TOOL = {
  name: 'read_project_statistics',
  description:
    'Läs eller visa ett projekts registrerade AI-kostnader per dag, arbetsmoment, agent, leverantör och modell samt aktiva körningar och konfigurerade agenter. Använd för frågor om vad ett namngivet projekt kostar och vilka agenter som jobbar. Använd projektet från pågående samtal vid följdfrågor. Sätt visa endast om användaren vill se statistiken på skärmen.',
  input_schema: {
    type: 'object' as const,
    properties: {
      project: { type: 'string' },
      days: { type: 'integer', enum: [7, 30] },
      visa: { type: 'boolean' },
    },
    required: ['project'],
  },
}
export async function projectStatisticsTool(
  input: Record<string, unknown>,
  allowed: string[],
) {
  if (
    typeof input.project !== 'string' ||
    !allowed.length ||
    (input.days !== undefined && input.days !== 7 && input.days !== 30)
  )
    return { ok: false }
  const slug = resolveProjectSlug(input.project)
  if (!slug) return { ok: false }
  const period = input.days === 30 ? 30 : 7
  const stats = await readProjectStatistics(slug, period, allowed)
  if (!stats) return { ok: false }
  const costs = stats.costs && {
    ...stats.costs,
    lines: stats.costs.lines.slice(0, 25),
    groupCount: stats.costs.lines.length,
  }
  const agents =
    stats.agents?.map(({ name, model, inRunningWorkflow }) => ({
      name,
      model,
      inRunningWorkflow,
    })) ?? null
  return {
    ok: true,
    ...stats,
    agents,
    costs,
    ...(input.visa === true
      ? {
          href:
            '/projects/' +
            encodeURIComponent(stats.slug) +
            '/statistics?period=' +
            period,
        }
      : {}),
  }
}
