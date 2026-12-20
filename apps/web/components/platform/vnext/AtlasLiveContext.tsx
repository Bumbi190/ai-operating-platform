'use client'

import { createContext, useContext } from 'react'
import type { createLiveNavigation } from '@/lib/atlas/voice-pilot/live-destinations'
import type { DirectDial } from './AtlasGeminiOwnerEntry'

type Navigation = Pick<ReturnType<typeof createLiveNavigation>, 'navigate' | 'current'>
type LivePanel = {
  active: boolean
  launch: () => void
  dial?: DirectDial['start']
  navigation: Navigation
}
export const LiveContext = createContext<LivePanel | null>(null)
const unavailable: Navigation = {
  navigate: async () => false,
  current: () => ({ view: 'unknown' }),
}

export function useLivePanel() {
  return useContext(LiveContext)
}

export function useLiveNavigation(): Navigation {
  return useLivePanel()?.navigation ?? unavailable
}
