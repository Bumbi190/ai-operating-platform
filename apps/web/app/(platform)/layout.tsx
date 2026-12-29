import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { redirect } from 'next/navigation'
import { cookies } from 'next/headers'
import { Sidebar } from '@/components/platform/Sidebar'
import { PlatformWorkspace } from '@/components/platform/os/PlatformWorkspace'
import {
  ActivityRail, CommandBar, CommandPaletteHost, OperatorModeProvider,
  MobileRailToggle, AtlasMiniOrb, ShellMobileNav, Breadcrumbs, KeyboardHints,
  type ActivityEvent,
} from '@/components/platform/os'
import { resolveDestination, type DestinationId } from '@/lib/nav/registry'
import { AtlasConversationProvider } from '@/lib/atlas/conversation/provider'
import { AtlasRuntimeProvider } from '@/lib/atlas/runtime'
import { atlasLocalVoiceRequired } from '@/lib/atlas/voice-pilot/deployment'
import { atlasVoiceConversationEntryEnabled } from '@/lib/atlas/voice-pilot/entry'
import { getAllowedProjectIds, scopeProjectFilter } from '@/lib/atlas/isolation'
import { resolveOrganizationReadScope } from '@/lib/auth/organization-project-read'
import { isPlatformOperatorEmail } from '@/lib/auth/platform-operator'
import { OPERATOR_DISPLAY_NAME } from '@/lib/atlas/identity'
import { AtlasProjectReturnShortcut } from '@/components/platform/vnext/AtlasProjectReturnShortcut'
import { AtlasGuidedTour } from '@/components/platform/vnext/AtlasGuidedTour'
import { AtlasLiveHost, HideDuringAtlasLive } from '@/components/platform/vnext/AtlasLiveHost'
import { runtimeAssistantConfig } from '@/lib/atlas/voice-pilot/owner-gemini-runtime-free.mjs'
import { resolveOwnerGeminiPreview } from '@/lib/atlas/voice-pilot/owner-gemini-access'
import { AtlasMobileNav } from '@/components/platform/vnext/AtlasMobileNav'
import { AtlasInboxProvider } from '@/components/platform/vnext/AtlasInboxProvider'
import { competitorInboxEnabled } from '@/lib/atlas/project-analytics/handlarborsen-candidate-inbox-service'
import { HANDLARBORSEN_PROJECT_ID } from '@/lib/atlas/collectors/handlarborsen-marketplace'
import { ShellTopBar } from '@/components/platform/vnext/ShellTopBar'
import { OMNIRA_UI_COOKIE, resolveUiGeneration, isVNext } from '@/lib/ui/generation'
import {
  DISPLAY_SCALE_ATTRIBUTE,
  DISPLAY_SCALE_FACTORS,
  DISPLAY_SCALE_STORAGE_KEY,
  MOTION_ATTRIBUTE,
  MOTION_STORAGE_KEY,
  REDUCED_MOTION_QUERY,
} from '@/lib/ui/display-preferences'

// Single source of truth for routes — resolve a registry href (with a safe
// fallback if a destination/project can't be resolved).
function navHref(
  id: DestinationId,
  opts: { project?: string; filters?: Record<string, string> } = {},
  fallback = '/atlas',
): string {
  return resolveDestination(id, opts)?.href ?? fallback
}

export default async function PlatformLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  // Which UI generation this request renders. Middleware has already written a
  // valid ?ui= choice onto the request, so the first request that enters vNext
  // resolves correctly here without a redirect. Selection only — never an auth
  // or authorization input.
  const cookieStore = await cookies()
  const uiGeneration = resolveUiGeneration({
    cookie: cookieStore.get(OMNIRA_UI_COOKIE)?.value ?? null,
  })

  const db = createAdminClient()
  const ownedProjectIds = await getAllowedProjectIds(db, user.id)
  // Display-only collaborator scope: NEVER write it back into the shared
  // owner/executor allowlist. No new role lookup for an existing project owner.
  const organizationScope = ownedProjectIds.length === 0
    ? await resolveOrganizationReadScope(supabase, db, user.id)
    : null
  const isCollaborator = organizationScope?.role.active
    && organizationScope.role.role === 'collaborator'
  const showTradingLinks = !isCollaborator && isPlatformOperatorEmail(user.email)
  const showGuidedTour = showTradingLinks && isVNext(uiGeneration) && await resolveOwnerGeminiPreview(user.id)
  const displayProjectIds = isCollaborator ? [...organizationScope.projectIds] : ownedProjectIds
  const scopedProjectIds = scopeProjectFilter(displayProjectIds)
  const allowedProjects = new Set(displayProjectIds)

  const [projectsRes, conversationsRes, runsRes, approvalsRes, pendingRes] = await Promise.allSettled([
    isCollaborator
      ? (db.from('projects') as any)
          .select('id, name, slug, color')
          .in('id', scopedProjectIds)
          .order('created_at', { ascending: true })
      : supabase
          .from('projects')
          .select('id, name, slug, color')
          .order('created_at', { ascending: true }),
    db
      .from('conversations')
      .select('id, title, project_id')
      .eq('user_id', user.id)
      .order('updated_at', { ascending: false })
      .limit(8),
    (db.from('runs') as any)
      .select('id, project_id, status, created_at, finished_at, workflows(name)')
      .in('project_id', scopedProjectIds)
      .order('created_at', { ascending: false })
      .limit(12),
    (db.from('approvals') as any)
      .select('id, project_id, status, output_key, created_at, reviewed_at')
      .in('project_id', scopedProjectIds)
      .order('created_at', { ascending: false })
      .limit(8),
    // The vNext top bar's notice dot: a scoped count, not a row read.
    (db.from('approvals') as any)
      .select('id', { count: 'exact', head: true })
      .eq('status', 'pending')
      .in('project_id', scopedProjectIds),
  ])

  const projectsRaw = projectsRes.status === 'fulfilled' ? (projectsRes.value.data ?? []) : []
  // Final pre-serialization guard: a service-role query can never expand the
  // shell beyond the authenticated user's project allow-list.
  const projects = projectsRaw.filter((project: any) => allowedProjects.has(project.id))
  const projectById = new Map(projects.map((project: any) => [project.id, project]))
  const conversations = conversationsRes.status === 'fulfilled' ? (conversationsRes.value.data ?? []) : []
  const runs = runsRes.status === 'fulfilled'
    ? (((runsRes.value as any).data ?? []) as any[]).filter((run) => allowedProjects.has(run.project_id))
    : []
  const approvals = approvalsRes.status === 'fulfilled'
    ? (((approvalsRes.value as any).data ?? []) as any[]).filter((approval) => (
        approval.project_id && allowedProjects.has(approval.project_id)
      ))
    : []

  const pendingApprovals: number | null =
    pendingRes.status === 'fulfilled' && !(pendingRes.value as any).error
      ? ((pendingRes.value as any).count ?? 0)
      : null

  const events: ActivityEvent[] = []

  // Människospråkiga, affärsfokuserade, åtgärdsinriktade händelser.
  for (const r of runs as any[]) {
    const w = Array.isArray(r.workflows) ? r.workflows[0] : r.workflows
    const p = projectById.get(r.project_id) as any
    const wf = w?.name ?? 'Ett arbetsflöde'
    if (r.status === 'failed') {
      events.push({
        id: `run-${r.id}-fail`,
        type: 'failure',
        title: `${wf} stötte på problem`,
        detail: 'Behöver en titt innan det kan gå vidare',
        project: p?.name,
        projectSlug: p?.slug,
        projectColor: p?.color,
        timestamp: r.finished_at ?? r.created_at,
        intense: true,
        action: isCollaborator ? undefined : { label: 'Åtgärda', href: navHref('activity', { project: p?.slug, filters: { status: 'failed' } }) },
      })
    } else if (r.status === 'running') {
      events.push({
        id: `run-${r.id}-active`,
        type: 'workflow',
        title: `${wf} arbetar just nu`,
        project: p?.name,
        projectSlug: p?.slug,
        projectColor: p?.color,
        timestamp: r.created_at,
        intense: true,
      })
    } else if (r.status === 'done') {
      events.push({
        id: `run-${r.id}-done`,
        type: 'publish',
        title: `${wf} är klart`,
        project: p?.name,
        projectSlug: p?.slug,
        projectColor: p?.color,
        timestamp: r.finished_at ?? r.created_at,
      })
    }
  }

  for (const a of approvals as any[]) {
    const p = projectById.get(a.project_id) as any
    if (a.status === 'pending') {
      events.push({
        id: `appr-${a.id}-pending`,
        type: 'approval',
        title: 'Innehåll väntar på ditt godkännande',
        detail: 'Granska så går det vidare till publicering',
        project: p?.name,
        projectSlug: p?.slug,
        projectColor: p?.color,
        timestamp: a.created_at,
        intense: true,
        action: isCollaborator ? undefined : { label: 'Granska', href: navHref('approvals', { project: p?.slug, filters: { state: 'pending' } }) },
      })
    } else if (a.status === 'approved') {
      events.push({
        id: `appr-${a.id}-ok`,
        type: 'decision',
        title: 'Du godkände ett innehåll',
        project: p?.name,
        projectSlug: p?.slug,
        projectColor: p?.color,
        timestamp: a.reviewed_at ?? a.created_at,
      })
    } else if (a.status === 'rejected') {
      events.push({
        id: `appr-${a.id}-rej`,
        type: 'decision',
        title: 'Du avvisade ett innehåll',
        project: p?.name,
        projectSlug: p?.slug,
        projectColor: p?.color,
        timestamp: a.reviewed_at ?? a.created_at,
      })
    }
  }

  events.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
  const activityEvents = events.slice(0, 22)
  const liveCount = events.filter(e => e.intense).length

  // ═══════════════════════════════════════════════════════════════════════════
  //
  //   OMNIRA · OS SHELL · TRUE THREE-COLUMN SPATIAL GRID
  //   ─────────────────────────────────────────────────
  //   Replaces the old "fixed sidebar + fixed rail + margin-pushed main"
  //   approach with a real CSS Grid where every column is a first-class
  //   participant. The canvas owns the entire `minmax(0,1fr)` middle column
  //   and breathes across the viewport from 1440 → 1920 → 2560 → 3840.
  //
  //     grid-cols → [sidebar 260px] [canvas 1fr] [rail 300px]
  //
  //   The sidebar column stays a PX literal on purpose. Making it 16.25rem so
  //   it followed the display-scale preference narrowed the canvas by ~39px at
  //   Large, and `responsive-table-contract` exists precisely because the table
  //   floors are computed against this width with only 16px of headroom. Shell
  //   geometry is therefore scale-invariant; typography inside it still scales.
  //     mobile    → canvas fills, sidebar + rail collapse to overlays
  //
  // ═══════════════════════════════════════════════════════════════════════════

  return (
    <AtlasInboxProvider key={user.id} audience={competitorInboxEnabled() && allowedProjects.has(HANDLARBORSEN_PROJECT_ID)
      ? (isCollaborator ? 'collaborator' : 'owner') : null}>
    <AtlasConversationProvider>
    <AtlasRuntimeProvider projects={isCollaborator ? [] : projects}
      voiceConversationEnabled={atlasVoiceConversationEntryEnabled(user.email, Boolean(isCollaborator))}
      voiceReadOnly={Boolean(isCollaborator)} legacyVoiceDisabled={atlasLocalVoiceRequired()}>
    <OperatorModeProvider uiGeneration={uiGeneration}>
    <AtlasLiveHost direct={showGuidedTour && !!runtimeAssistantConfig(process.env)} projectSlugs={showGuidedTour ? projects.map((project: any) => project.slug) : null}>
      {/* Presentation preferences are applied before first paint.
          Without this the provider would only reach the DOM after hydration, so
          an operator who asked for reduced motion would still see one frame of
          animation, and Large would flash at Standard first.

          Motion is applied in BOTH generations — it is an accessibility choice
          and must survive a UI rollback. Display scale is vNext-only, which is
          what keeps legacy rendering at the browser's default font size. */}
      <script
        // eslint-disable-next-line react/no-danger
        dangerouslySetInnerHTML={{
          __html: `(function(){try{var r=document.documentElement;`
            + `var m=localStorage.getItem(${JSON.stringify(MOTION_STORAGE_KEY)});`
            + `var reduce=m==='reduce'||(m!=='full'&&window.matchMedia(${JSON.stringify(REDUCED_MOTION_QUERY)}).matches);`
            + `r.setAttribute(${JSON.stringify(MOTION_ATTRIBUTE)},reduce?'reduce':'full');`
            + `if(${JSON.stringify(isVNext(uiGeneration))}){`
            + `var s=localStorage.getItem(${JSON.stringify(DISPLAY_SCALE_STORAGE_KEY)});`
            + `var f=${JSON.stringify(DISPLAY_SCALE_FACTORS)};`
            + `if(f[s]){r.setAttribute(${JSON.stringify(DISPLAY_SCALE_ATTRIBUTE)},s);`
            + `r.style.setProperty('--os-scale',String(f[s]));}}`
            + `}catch(e){}})()`,
        }}
      />
      <AtlasProjectReturnShortcut />
      <PlatformWorkspace
        uiGeneration={uiGeneration}
        className={`
          relative h-screen overflow-hidden
          grid
          grid-cols-1
          lg:[grid-template-columns:260px_minmax(0,1fr)]
          ${isVNext(uiGeneration) ? 'xl:[grid-template-columns:287px_minmax(0,1fr)] lg:[grid-template-rows:66px_minmax(0,1fr)]' : ''}
        `}
        style={{ background: '#030516' }}
      >
        {/* ─── vNext top bar · one row across both columns ──────────────────
            After the canonical Atlas Home mockup: the bar spans the window and
            the sidebar starts under it. Desktop only — below lg the mobile
            navigation owns the top of the screen. Pages that size themselves to
            the viewport subtract --os-shell-topbar (globals.css), so nothing
            is pushed into scrolling by it. Legacy renders no row here. */}
        {isVNext(uiGeneration) && (
          <div className="hidden lg:block lg:col-span-2" data-shell-topbar>
            <ShellTopBar pendingApprovals={pendingApprovals} />
          </div>
        )}

        {/* ─── Column 1 · Sidebar (260px; 287px from xl in vNext) ────────── */}
        <Sidebar
          projects={projects}
          userEmail={user.email ?? ''}
          operatorName={OPERATOR_DISPLAY_NAME}
          recentConversations={conversations}
          uiGeneration={uiGeneration}
          readOnly={Boolean(isCollaborator)}
          showTradingLinks={showTradingLinks}
        />

        {/* ─── Column 2 · Operating Canvas (fluid 1fr) ──────────────────── */}
        {/* The operating canvas is the narrowest boundary that scopes every OS
            page surface. The sidebar sits outside it and keeps the vNext skin
            it already resolves from A1, so it is not themed twice. */}
        <main
          data-ui-generation={uiGeneration}
          className="relative overflow-y-auto scrollbar-thin os-stage os-grain"
        >
          {/* Ambient backdrop — grid + orbs + scan line                        */}
          <div className="os-grid" aria-hidden />
          <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
            <div className="orb orb-indigo animate-orb"     style={{ top: '-10%',   left: '4%',    width: 640, height: 640 }} />
            <div className="orb orb-violet animate-orb-rev" style={{ top: '32%',    right: '-10%', width: 560, height: 560 }} />
            <div className="orb orb-gold animate-orb"       style={{ bottom: '-18%', left: '36%',  width: 500, height: 500, animationDelay: '6s' }} />
            <div className="orb orb-cyan animate-orb"       style={{ top: '8%',     right: '22%',  width: 300, height: 300, animationDelay: '10s', opacity: 0.55 }} />
          </div>
          <div className="scan-line" aria-hidden />

          {/* ─── Command layer ─────────────────────────────────────────────
              vNext has no permanent top bar. Rather than hiding it, the bar is
              simply not rendered: its wrapper goes too, so no empty sticky band
              is left behind to reserve height or swallow clicks. Nothing else
              depended on that height — the bar sat in normal flow, so the page
              canvas rises into the freed space on its own.

              What the bar was NOT allowed to take with it is ⌘K. The palette
              was only ever *mounted* by CommandBar, so vNext mounts it headless
              instead and keeps jump-to-page, jump-to-project and "ask Atlas".

              Legacy renders exactly what it rendered before — it remains the
              rollback path until PR #82 is merged and production is proven. */}
          {isVNext(uiGeneration) ? (
            <CommandPaletteHost
              projects={projects.map((p: any) => ({ name: p.name, slug: p.slug }))}
            />
          ) : (
            <div className="relative z-bar">
              <CommandBar
                operator={user.email ?? undefined}
                projects={projects.map((p: any) => ({ name: p.name, slug: p.slug }))}
              />
            </div>
          )}

          {/* ─── Mobile shell navigation ───────────────────────────────────
              Below lg the vNext shell has no other navigation: the sidebar is
              `hidden lg:flex`, there is no CommandBar, the Atlas launcher is
              desktop-only, and ⌘K has no touch affordance. This is that missing
              surface, and it is the SAME component and the same canonical model
              Atlas Home already uses.

              Atlas Home keeps rendering its own — its mobile layout subtracts
              the header's 62px from `.workspace`, so hoisting it out would add
              scroll to a locked design. The shell therefore covers every route
              EXCEPT /atlas, which is what keeps the count at exactly one. It
              sits in normal flow, so nothing is overlapped or obscured, and CSS
              alone hides it from 1024px up. */}
          <ShellMobileNav uiGeneration={uiGeneration}>
            <AtlasMobileNav showTradingLinks={showTradingLinks} />
          </ShellMobileNav>

          {/* ─── Breadcrumbs ───────────────────────────────────────────────
              Orientation for every vNext route except Atlas Home, which is the
              locked surface, owns its whole canvas, and is where the root crumb
              already points. Legacy is untouched: it keeps CommandBar, which
              carries its own chrome, and the rollback path stays as it was.

              The projects handed down are the same allow-listed set the sidebar
              renders from, so a project crumb can name a project without this
              layer querying anything or widening scope. */}
          <Breadcrumbs
            uiGeneration={uiGeneration}
            projects={projects.map((p: any) => ({ slug: p.slug, name: p.name }))}
          />

          {/* Page canvas */}
          <div className="relative z-content" data-shell-page>
            {children}
            {showGuidedTour && <HideDuringAtlasLive><AtlasGuidedTour /></HideDuringAtlasLive>}
          </div>

          {/* ─── Keyboard hints ────────────────────────────────────────────
              One contextual strip for the whole vNext shell, describing the
              bindings the specialist surfaces already own — it registers no
              listener and takes no shortcut away from them.

              Stands down on Atlas Home, which is the locked surface and
              already carries its own composer hint. Legacy renders nothing:
              CommandBar shows its own ⌘K caps. */}
          <KeyboardHints uiGeneration={uiGeneration} />
        </main>

        {/* ─── Aktivitets-peek (P0): railen är inte längre en permanent kolumn.
             Samma händelseström nås via flytande knapp → panel, alla skärmstorlekar.
             Fullvyn bor i /agent-activity. ─────────────────────────────── */}
        <MobileRailToggle liveCount={liveCount} uiGeneration={uiGeneration}>
          <ActivityRail events={activityEvents} />
        </MobileRailToggle>
      </PlatformWorkspace>

      {/* Atlas permanent närvaro — fixed bottom-right, dold på /atlas */}
      <HideDuringAtlasLive><AtlasMiniOrb uiGeneration={uiGeneration} /></HideDuringAtlasLive>
    </AtlasLiveHost>
    </OperatorModeProvider>
    </AtlasRuntimeProvider>
    </AtlasConversationProvider>
    </AtlasInboxProvider>
  )
}
