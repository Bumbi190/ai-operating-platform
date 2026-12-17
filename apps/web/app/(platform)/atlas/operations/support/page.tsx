import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { OSLayer, OSPage } from '@/components/platform/os'
import { manualInstagramPostLink } from '@/lib/atlas/instagram-manual-import'
import { isSupportProjectSlug, MAX_SUPPORT_TEXT, supportProjectSlugs } from '@/lib/atlas/support-draft'
import { isManualInstagramProject } from '@/lib/media/manual-instagram-comments'
import { createClient } from '@/lib/supabase/server'
import { InstagramImportForm } from './InstagramImportForm'
import { SupportComposer } from './SupportComposer'

export const dynamic = 'force-dynamic'

export default async function SupportPage({ searchParams }: { searchParams: Promise<{ projekt?: string | string[] }> }) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const { data: projects, error } = await supabase.from('projects')
    .select('id, name, slug').eq('owner_id', user.id).in('slug', supportProjectSlugs).order('name')
  if (error || !projects?.length) notFound()

  const { projekt } = await searchParams
  const selected = projekt === undefined ? projects[0] : projects.find(project => project.slug === projekt)
  if (!selected || !isSupportProjectSlug(selected.slug)) notFound()

  const { data, error: commentError } = await supabase.from('comment_replies')
    .select('id, platform, comment_text, reply_status, comment_id, post_id')
    .eq('project_id', selected.id).in('platform', ['instagram', 'facebook'])
    .order('received_at', { ascending: false }).limit(10)
  const instagramImportEnabled = isManualInstagramProject(selected.id)
  const comments = (data ?? []).filter(comment => comment.comment_text.length <= MAX_SUPPORT_TEXT)
    .map(comment => ({
      id: comment.id, platform: comment.platform, comment_text: comment.comment_text,
      reply_status: comment.reply_status,
      sourceUrl: instagramImportEnabled ? manualInstagramPostLink(comment) : null,
    }))

  return (
    <OSPage>
      <OSLayer layer="hero">
        <Link href="/atlas/operations" className="text-sm text-muted-foreground underline">Atlas Operations</Link>
        <h1 className="mt-2 text-2xl font-bold tracking-tight">Support</h1>
        <p className="mt-2 text-sm text-muted-foreground">Ta fram korta svar för granskning.</p>
      </OSLayer>
      <OSLayer layer="operational" className="space-y-4">
        <nav aria-label="Supportprojekt" className="flex flex-wrap gap-2">
          {projects.map(project => (
            <Link key={project.id} href={`/atlas/operations/support?projekt=${encodeURIComponent(project.slug)}`}
              aria-current={project.id === selected.id ? 'page' : undefined}
              className="rounded-md border border-border px-3 py-1.5 text-sm aria-[current=page]:bg-card aria-[current=page]:font-semibold">
              {project.name}
            </Link>
          ))}
        </nav>
        {instagramImportEnabled && <InstagramImportForm key={selected.id} />}
        {commentError && <p role="status" className="text-sm text-amber-300">Kommentarerna kunde inte hämtas.</p>}
        <SupportComposer key={selected.id} project={selected.slug} comments={comments} />
      </OSLayer>
    </OSPage>
  )
}
