'use client'

import { useRef, type PointerEvent, type ReactNode } from 'react'
import s from './desk.module.css'

export function AtlasScene({ children }: { children: ReactNode }) {
  const scene = useRef<HTMLElement>(null)
  const frame = useRef<number | null>(null)

  function reset() {
    if (frame.current !== null) cancelAnimationFrame(frame.current)
    frame.current = null
    scene.current?.style.removeProperty('--parallax-x')
    scene.current?.style.removeProperty('--parallax-y')
  }

  function move(event: PointerEvent<HTMLElement>) {
    if (event.pointerType !== 'mouse' || frame.current !== null ||
        window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const { clientX, clientY } = event
    frame.current = requestAnimationFrame(() => {
      frame.current = null
      const node = scene.current
      if (!node) return
      const rect = node.getBoundingClientRect()
      node.style.setProperty('--parallax-x', ((clientX - rect.left) / rect.width - 0.5) * 16 + 'px')
      node.style.setProperty('--parallax-y', ((clientY - rect.top) / rect.height - 0.5) * 10 + 'px')
    })
  }

  return (
    <header ref={scene} className={s.hero} onPointerMove={move} onPointerLeave={reset} onPointerCancel={reset}>
      <div aria-hidden="true" className={s.stage}>
        <div className={s.halo} />
        <div className={s.orbit} />
        <img className={s.portrait} src="/atlas/atlas-face.png" alt="" width={560} height={665} fetchPriority="high" draggable={false} />
      </div>
      <div className={s.greeting}>{children}</div>
    </header>
  )
}
