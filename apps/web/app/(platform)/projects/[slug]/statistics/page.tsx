import { notFound } from 'next/navigation'
import { ProjectStatistics } from '@/components/platform/overview/ProjectStatistics'
import { readProjectStatistics } from '@/lib/overview/project-statistics-reader'

export default async function StatisticsPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ period?: string | string[] }> }) {
  const [{ slug }, { period }] = await Promise.all([params, searchParams])
  const stats = await readProjectStatistics(slug, period === '30' ? 30 : 7)
  if (!stats) notFound()
  return <ProjectStatistics stats={stats} />
}
