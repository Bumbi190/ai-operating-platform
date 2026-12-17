import { projectVoiceOwner } from '@/lib/atlas/voice-pilot/owner-projects'
import { notFound } from 'next/navigation'
import { ProjectStatistics } from '@/components/platform/overview/ProjectStatistics'
import { readProjectStatistics } from '@/lib/overview/project-statistics-reader'

export default async function StatisticsPage({ params, searchParams }: { params: { slug: string }; searchParams: { period?: string } }) {
  const stats = await readProjectStatistics(params.slug, searchParams.period === '30' ? 30 : 7)
  if (!stats) notFound()
  return <ProjectStatistics live={!!(await projectVoiceOwner().catch(()=>null))} stats={stats} />
}
