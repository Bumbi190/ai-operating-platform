import Link from 'next/link'
import { ChevronRight, Menu, X } from 'lucide-react'
import { OfficeShortcut } from '../overview/OfficeShortcut'
import { AtlasInboxNotice } from './AtlasInboxNotice'
import { MobileMenuDisclosure } from './MobileMenuDisclosure'
import { MobileMenuLink } from './MobileMenuLink'
import { OmniraMark } from '@/components/platform/OmniraLogo'
import { TRADING_NAV_ITEMS, VNEXT_QUICK_NAV_HREFS, vnextNavItemsFor, type VNextNavItem } from '@/lib/nav/vnext-nav'
import styles from './AtlasHomeVNext.module.css'

function renderItem(item: VNextNavItem) {
  const Icon = item.icon
  const content = <>
    <span className={styles.mobileMenuIcon}><Icon size={18} aria-hidden="true" /></span>
    <span className={styles.mobileMenuText}>
      <span>{item.label}</span>
      {item.detail && <small>{item.detail}</small>}
    </span>
    <ChevronRight className={styles.mobileMenuArrow} size={16} aria-hidden="true" />
  </>
  return <li key={item.id}>
    {item.id === 'office' ? <OfficeShortcut>{content}</OfficeShortcut> :
      <MobileMenuLink href={item.href}>{content}</MobileMenuLink>}
  </li>
}

/** Both shells share navigation identities. Only the mobile presentation is grouped here. */
export function AtlasMobileNav({ showTradingLinks = false }: { showTradingLinks?: boolean }) {
  const links = vnextNavItemsFor('mobile', showTradingLinks)
  const trading = links.filter(item => TRADING_NAV_ITEMS.some(trade => trade.id === item.id))
  const quickLinks = links.filter(item => VNEXT_QUICK_NAV_HREFS.includes(item.href) && !trading.includes(item))
  const otherLinks = links.filter(item => !VNEXT_QUICK_NAV_HREFS.includes(item.href))
  return (
    <header data-shell-mobile-nav className={styles.mobileHeader}>
      <Link href="/dashboard?ui=vnext" className={styles.mobileBrand} aria-label="Omnira hem">
        <OmniraMark size={28} />
        <span>OMNIRA</span>
      </Link>
      <div className={styles.mobileHeaderActions}>
        <AtlasInboxNotice />
        <MobileMenuDisclosure className={styles.mobileMenu}>
          <summary aria-label="Huvudmeny">
            <span className={styles.mobileMenuOpen}><Menu size={19} aria-hidden="true" />Meny</span>
            <span className={styles.mobileMenuClose}><X size={19} aria-hidden="true" />Stäng</span>
          </summary>
          <nav aria-label="Huvudnavigation" className={styles.mobileMenuPanel}>
            <div className={styles.mobileMenuGroup}>
              <h2>Genvägar</h2>
              <ul>{quickLinks.map(renderItem)}</ul>
            </div>
            {trading.length > 0 && <div className={styles.mobileMenuGroup}>
              <h2>Trading</h2>
              <ul>{trading.map(renderItem)}</ul>
            </div>}
            <div className={styles.mobileMenuGroup}>
              <h2>Verktyg</h2>
              <ul>{otherLinks.map(renderItem)}</ul>
            </div>
          </nav>
        </MobileMenuDisclosure>
      </div>
    </header>
  )
}
