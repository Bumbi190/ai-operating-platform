export type AtlasChatImage = {
  mediaType: 'image/png' | 'image/jpeg' | 'image/webp'
  data: string
  source?: 'shared_view'
}

const JPEG_PREFIX = 'data:image/jpeg;base64,'
const MAX_SIDE = 2048
const FRAME_TIMEOUT_MS = 5000

export function sharedViewDimensions(width: number, height: number) {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1) {
    throw new Error('Vyn gav ingen läsbar bild.')
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(width, height))
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
}

async function waitForFrame(video: HTMLVideoElement, track: MediaStreamTrack, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => finish(new Error('Ingen bild kom från den delade vyn.')), FRAME_TIMEOUT_MS)
    const aborted = () => finish(new DOMException('Avbruten', 'AbortError'))
    const ended = () => finish(new Error('Skärmdelningen avslutades innan bilden togs.'))
    const loaded = () => finish()
    const failed = () => finish(new Error('Den delade vyn kunde inte läsas.'))
    function finish(error?: Error) {
      clearTimeout(timeout)
      signal.removeEventListener('abort', aborted)
      track.removeEventListener('ended', ended)
      video.removeEventListener('loadeddata', loaded)
      video.removeEventListener('error', failed)
      if (error) reject(error)
      else resolve()
    }
    signal.addEventListener('abort', aborted, { once: true })
    track.addEventListener('ended', ended, { once: true })
    video.addEventListener('loadeddata', loaded, { once: true })
    video.addEventListener('error', failed, { once: true })
    if (signal.aborted) aborted()
    else if (track.readyState === 'ended') ended()
    else if (video.readyState >= 2 && video.videoWidth > 0) loaded()
    else void video.play().catch(failed)
  })
}

export type SharedViewFrame = AtlasChatImage & { preview: string; source: 'shared_view' }
export type OpenSharedView = { takeFrame(): SharedViewFrame; close(): void }

function encodeSharedFrame(video: HTMLVideoElement, track: MediaStreamTrack): SharedViewFrame {
  if (track.readyState !== 'live' || track.muted || video.readyState < 2) {
    throw new Error('Den delade vyn är inte tillgänglig just nu.')
  }
  const canvas = document.createElement('canvas')
  const { width, height } = sharedViewDimensions(video.videoWidth, video.videoHeight)
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Vyn kunde inte förhandsvisas.')
  context.drawImage(video, 0, 0, width, height)
  const preview = canvas.toDataURL('image/jpeg', 0.88)
  if (!preview.startsWith(JPEG_PREFIX) || preview.length - JPEG_PREFIX.length > 5_333_336) {
    throw new Error('Skärmbilden kunde inte läsas eller blev för stor.')
  }
  return { mediaType: 'image/jpeg', data: preview.slice(JPEG_PREFIX.length), preview, source: 'shared_view' }
}

/** User gesture opens the source. No frames are encoded until takeFrame is called. */
export async function openSharedView(signal: AbortSignal, onEnded: () => void = () => {}): Promise<OpenSharedView> {
  if (!navigator.mediaDevices?.getDisplayMedia) throw new Error('Använd Bifoga bild i den här webbläsaren.')
  const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false })
  const track = stream.getVideoTracks()[0]
  let video: HTMLVideoElement | undefined
  let closed = false
  const ended = () => { close(); onEnded() }
  function close() {
    if (closed) return
    closed = true
    signal.removeEventListener('abort', close)
    track?.removeEventListener('ended', ended)
    for (const owned of stream.getTracks()) owned.stop()
    if (video) {
      video.pause()
      video.srcObject = null
    }
  }
  try {
    signal.throwIfAborted()
    if (!track) throw new Error('Ingen vy valdes.')
    signal.addEventListener('abort', close, { once: true })
    track.addEventListener('ended', ended, { once: true })
    const activeVideo = document.createElement('video')
    video = activeVideo
    video.muted = true
    video.playsInline = true
    video.srcObject = stream
    await waitForFrame(video, track, signal)
    signal.throwIfAborted()
    if (closed || track.readyState !== 'live') throw new Error('Vyn delas inte längre.')
    return {
      takeFrame() {
        if (closed) throw new Error('Vyn delas inte längre.')
        return encodeSharedFrame(activeVideo, track)
      },
      close,
    }
  } catch (error) {
    close()
    throw error
  }
}

/** One-shot composer attachment retains its existing start–capture–stop flow. */
export async function captureSharedView(signal: AbortSignal) {
  const view = await openSharedView(signal)
  try {
    return view.takeFrame()
  } finally {
    view.close()
  }
}

export function sharedViewCaptureError(error: unknown) {
  if (error instanceof DOMException) {
    if (error.name === 'NotAllowedError' || error.name === 'AbortError') return ''
    if (error.name === 'NotReadableError') return 'Webbläsaren kunde inte fånga den valda vyn. Prova att bifoga en skärmbild.'
    return 'Det gick inte att dela vyn. Prova att bifoga en skärmbild.'
  }
  return error instanceof Error ? error.message : 'Det gick inte att dela vyn.'
}
