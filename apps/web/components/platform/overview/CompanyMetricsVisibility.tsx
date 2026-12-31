'use client'

import React, { useEffect, useId, useState } from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'
import s from './company-metrics-visibility.module.css'

export type BusinessMetricsView = 'dashboard' | 'project-statistics'
type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

// Deliberately fixed keys: no identity, project slug, metric or company data.
// Project statistics shares a presentation preference across project pages.
export const businessMetricsPreferenceKey = (view: BusinessMetricsView) =>
  `omnira.visibility.business-metrics.v1.${view}`

export function readBusinessMetricsHidden(
  storage: StorageLike | null,
  view: BusinessMetricsView,
): boolean {
  try {
    return storage?.getItem(businessMetricsPreferenceKey(view)) === '1'
  } catch {
    return false
  }
}

export function writeBusinessMetricsHidden(
  storage: StorageLike | null,
  view: BusinessMetricsView,
  hidden: boolean,
): void {
  try {
    const key = businessMetricsPreferenceKey(view)
    if (hidden) storage?.setItem(key, '1')
    else storage?.removeItem(key)
  } catch {
    // A blocked browser store must not prevent the immediate display toggle.
  }
}

function browserStorage(): StorageLike | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage
  } catch {
    return null
  }
}

export function CompanyMetricsVisibility({
  view,
  children,
}: {
  view: BusinessMetricsView
  children: React.ReactNode
}) {
  // Until hydration reads the browser preference, keep the body collapsed.
  // This prevents a previously hidden panel flashing on a slow reload.
  // With no preference the panel is shown immediately after the read.
  const [preference, setPreference] = useState<{ view: BusinessMetricsView; hidden: boolean } | null>(null)
  const hidden = preference?.view === view ? preference.hidden : null
  const contentId = useId()
  useEffect(() => {
    const sync = () => setPreference({ view, hidden: readBusinessMetricsHidden(browserStorage(), view) })
    sync()
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === businessMetricsPreferenceKey(view)) sync()
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [view])

  const toggle = () => {
    if (hidden === null) return
    const next = !hidden
    setPreference({ view, hidden: next })
    writeBusinessMetricsHidden(browserStorage(), view, next)
  }

  return (
    <div className={s.wrapper} aria-busy={hidden === null || undefined}>
      <div className={s.toolbar}>
        <span className={s.label}>
          {hidden === true ? 'Verksamhetsstatistik är dold' : 'Verksamhetsstatistik'}
        </span>
        <button
          type="button"
          className={s.toggle}
          aria-expanded={hidden === false}
          disabled={hidden === null}
          aria-controls={contentId}
          onClick={toggle}
        >
          {hidden === null ? 'Läser visningsval…' : hidden ? 'Visa verksamhetsstatistik' : 'Dölj verksamhetsstatistik'}
          {hidden !== false ? <ChevronDown size={17} aria-hidden="true" /> : <ChevronUp size={17} aria-hidden="true" />}
        </button>
      </div>
      {/* Display preference, not an access boundary. Keep the existing server-
          supplied content and all metric/source labels; no new fetch or query. */}
      <div id={contentId} className={s.body} hidden={hidden !== false}>
        {children}
      </div>
    </div>
  )
}
