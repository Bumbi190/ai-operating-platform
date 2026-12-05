'use client'

import { useCallback, useRef, type ReactNode } from 'react'
import { useDismissOnOutside } from './useDismissOnOutside'

/** A native disclosure that can also close on Escape or an outside tap. */
export function MobileMenuDisclosure({ className, children }: { className: string; children: ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null)
  const close = useCallback(() => {
    const menu = ref.current
    if (!menu?.open) return
    const focusInside = menu.contains(document.activeElement)
    menu.open = false
    if (focusInside) menu.querySelector('summary')?.focus()
  }, [])
  // Read native open state, including on Escape immediately after opening.
  useDismissOnOutside(ref, true, close)
  return <details ref={ref} className={className}>{children}</details>
}
