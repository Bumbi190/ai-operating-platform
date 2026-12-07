'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import type { ReactNode } from 'react'

/** Close the native menu before Next.js starts client-side navigation. */
export function closeMobileMenuOnNavigation(link: HTMLAnchorElement): void {
  let menu = link.closest('details')
  while (menu) {
    menu.removeAttribute('open')
    menu = menu.parentElement?.closest('details') ?? null
  }
}

/**
 * Tiny client leaf: AtlasMobileNav stays server-rendered and continues to
 * consume the canonical navigation model. This also closes on a same-page tap.
 */
export function MobileMenuLink({ href, children }: { href: string; children: ReactNode }) {
  const active = usePathname() === href
  return (
    <Link href={href} aria-current={active ? 'page' : undefined} onClick={(event) => closeMobileMenuOnNavigation(event.currentTarget)}>
      {children}
    </Link>
  )
}
