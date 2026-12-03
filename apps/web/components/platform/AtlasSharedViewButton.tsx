'use client'

import { useEffect, useRef, useState } from 'react'
import { Monitor } from 'lucide-react'
import { captureSharedView, sharedViewCaptureError, type AtlasChatImage } from '@/lib/atlas/shared-view'

export function AtlasSharedViewButton({ className, disabled, iconOnly, onCapture, onError }: {
  className?: string
  disabled?: boolean
  iconOnly?: boolean
  onCapture: (image: AtlasChatImage & { preview: string }) => void
  onError: (message: string) => void
}) {
  const [available, setAvailable] = useState(false)
  const [busy, setBusy] = useState(false)
  const capture = useRef<AbortController | null>(null)
  useEffect(() => {
    setAvailable(typeof navigator.mediaDevices?.getDisplayMedia === 'function')
    return () => capture.current?.abort()
  }, [])
  if (!available) return null

  async function share() {
    if (disabled || capture.current) return
    const task = new AbortController()
    capture.current = task
    setBusy(true)
    onError('')
    try {
      const image = await captureSharedView(task.signal)
      if (!task.signal.aborted) onCapture(image)
    } catch (error) {
      const message = sharedViewCaptureError(error)
      if (!task.signal.aborted && message) onError(message)
    } finally {
      if (capture.current === task) capture.current = null
      if (!task.signal.aborted) setBusy(false)
    }
  }

  return (
    <button
      type="button"
      className={className}
      aria-label="Dela vy med Atlas"
      title="Ta en skärmbild av vald flik, fönster eller skärm"
      aria-busy={busy}
      disabled={disabled || busy}
      onClick={() => void share()}
    >
      {iconOnly ? <Monitor size={18} aria-hidden="true" /> : busy ? 'Väljer vy…' : 'Dela vy'}
    </button>
  )
}
