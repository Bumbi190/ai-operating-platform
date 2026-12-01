'use client'
import { Mic } from 'lucide-react'
import { useOptionalAtlas } from '@/lib/atlas/runtime'
import styles from './desk.module.css'

export function AtlasTalk() {
  const atlas = useOptionalAtlas()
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
