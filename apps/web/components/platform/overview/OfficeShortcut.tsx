'use client'
import type { MouseEvent, ReactNode } from 'react'

/** Reuse the installed Unreal launcher on Windows. Other devices get Office's connection page. */
export function OfficeShortcut({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}) {
  function open(event: MouseEvent<HTMLAnchorElement>) {
    if (
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      event.altKey ||
      !/Windows/i.test(navigator.userAgent)
    )
      return
    event.preventDefault()
    window.location.assign('omnira-office-current://open')
  }
  return (
    <a href="/atlas/office" onClick={open} className={className}>
      {children}
    </a>
  )
}
