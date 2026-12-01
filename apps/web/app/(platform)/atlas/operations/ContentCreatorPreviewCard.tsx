import type { CreatorCalendarPreview } from '@/lib/content-growth/content-creator-calendar-bridge'
import { presentCreatorCalendarPreview } from '@/lib/content-growth/content-creator-presentation'

/** Inactive, read-only view. No scheduling or publication controls. */
export function ContentCreatorPreviewCard({ preview }: {preview:CreatorCalendarPreview}) {
  const view=presentCreatorCalendarPreview(preview)
  return (
    <section aria-label={view.title} className="min-w-0 rounded-xl border border-border bg-card p-4 sm:p-5">
      <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Growth Engine · Innehållsplanering</p>
      <h2 className="mt-1 text-xl font-semibold tracking-tight">{view.title}</h2>
      <p className="mt-2 text-sm text-muted-foreground">{view.range}</p>
      <p className="mt-3 text-sm font-medium">{view.status}</p>
      <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{view.note}</p>
      <dl className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
        {[['Tillfällen för granskning',view.counts.occasions],['Bokade tillfällen hoppade över',view.counts.reserved],['Redan förberedda veckor',view.counts.prepared],['Dagar reserverade enligt plan',view.counts.policyReserved]].map(([label,count])=>(
          <div key={label} className="min-w-0 rounded-lg border border-border bg-background/30 p-3">
            <dt className="break-words text-xs text-muted-foreground">{label}</dt>
            <dd className="mt-1 text-xl font-semibold tabular-nums">{count??'—'}</dd>
          </div>
        ))}
      </dl>
      {view.metricsNote&&<p className="mt-2 text-xs text-muted-foreground">{view.metricsNote}</p>}
      {view.gaps.length>0&&(
        <div className="mt-4 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3">
          <h3 className="text-sm font-semibold">{view.gapHeading}</h3>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
            {view.gaps.map((gap,i)=><li key={i}>{gap}</li>)}
          </ul>
        </div>
      )}
      {view.rows.length>0&&(
        <details className="mt-4 rounded-lg border border-border p-3">
          <summary className="cursor-pointer rounded text-sm font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4">Visa innehållsförslag ({view.rows.length})</summary>
          <div className="mt-3 space-y-2">
            {view.rows.map((item,i)=>(
              <div key={i} className="min-w-0 rounded-lg border border-border p-3">
                <p className="text-xs text-muted-foreground">{item.date} · {item.time} · {item.channel}</p>
                <p className="mt-1 break-words text-sm font-medium">{item.topic}</p>
                <p className="mt-1 text-xs text-muted-foreground">{item.state}</p>
              </div>
            ))}
          </div>
        </details>
      )}
    </section>
  )
}
