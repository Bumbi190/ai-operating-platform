'use client'
import { Mic } from 'lucide-react'
import { useOptionalAtlas } from '@/lib/atlas/runtime'
import styles from './desk.module.css'

export function AtlasTalk({ live = false }: { live?: boolean }) {
  const atlas = useOptionalAtlas()
  if (live)
    return (
      <a className={styles.talk} href="/atlas?ui=vnext&live=1" onClick={() => atlas?.deactivate()}>
        <Mic size={19} aria-hidden="true" />
        Atlas Live
      </a>
    )
  if (!atlas)
    return (
      <a className={styles.talk} href="/atlas">
        Öppna Atlas
      </a>
    )
  return (
    <button
      type="button"
      className={styles.talk}
      onClick={atlas.isSessionActive ? atlas.deactivate : atlas.activate}
    >
      <Mic size={19} aria-hidden="true" />
      {atlas.isSessionActive ? 'Avsluta samtalet' : 'Prata med Atlas'}
    </button>
  )
}
