'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import dynamic from 'next/dynamic'
import { usePathname } from 'next/navigation'
import { AudioLines, X } from 'lucide-react'
import { useAtlas } from '@/lib/atlas/runtime'
import { createLiveNavigation } from '@/lib/atlas/voice-pilot/live-destinations'
import { AtlasGeminiOwnerEntry, type DirectDial } from './AtlasGeminiOwnerEntry'
import { LiveContext, useLivePanel } from './AtlasLiveContext'
import css from './AtlasDirectDial.module.css'

const ProjectVoice = dynamic(() => import('./AtlasProjectVoice').then((m) => m.AtlasProjectVoice))

export function HideDuringAtlasLive({ children }: { children: ReactNode }) {
  return useLivePanel()?.active ? null : <>{children}</>
}

// Keep the owner's audio controller mounted across route changes. A real user
// click can resume audio synchronously, without waiting for a lazy dialog.
export function AtlasLiveHost({
  children,
  projectSlugs,
  direct = false,
}: {
  children: ReactNode
  projectSlugs: string[] | null
  direct?: boolean
}) {
  const pathname = usePathname()
  const { openWorkspace, deactivate } = useAtlas()
  const [local, setLocal] = useState(false)
  const [panel, setPanel] = useState(false)
  const [inCall, setInCall] = useState(false)
  const controller = useRef<DirectDial>(null)
  const active = local || inCall
  const [navigation] = useState(createLiveNavigation)
  useEffect(() => {
    if (active && projectSlugs) navigation.sync(pathname, projectSlugs, openWorkspace)
    else navigation.dispose()
  }, [active, navigation, pathname, projectSlugs, openWorkspace])
  useEffect(() => () => navigation.dispose(), [navigation])

  if (!projectSlugs) return <>{children}</>
  function launch() {
    if (active) return
    deactivate()
    setLocal(true)
  }
  const dial: DirectDial['start'] = (event, mode = 'system') => {
    if (!event.isTrusted || inCall || !controller.current) return
    deactivate()
    setLocal(false)
    setPanel(true)
    controller.current.start(event, mode)
  }
  function dismiss() {
    controller.current?.close()
    setPanel(false)
  }
  return (
    <LiveContext.Provider value={{ active, launch, navigation, dial: direct ? dial : undefined }}>
      {children}
      {direct && (
        <aside className={css.call} aria-label="Atlas Live" hidden={!panel || local}>
          <header>
            <AudioLines aria-hidden="true" size={19} />
            <strong>Atlas Live</strong>
            <button
              type="button"
              aria-label={inCall ? 'Stäng och avsluta samtalet' : 'Stäng Atlas Live'}
              onClick={dismiss}
            >
              <X size={18} />
            </button>
          </header>
          <AtlasGeminiOwnerEntry direct={controller} onActive={setInCall} />
        </aside>
      )}
      {local && (
        <ProjectVoice
          hosted
          gemini={!direct}
          onActive={setLocal}
          onDirectDial={direct ? dial : undefined}
          onOpenProject={(slug) => navigation.navigate('project', slug)}
        />
      )}
    </LiveContext.Provider>
  )
}
