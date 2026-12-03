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

/** Only callable from a user gesture. One frame, no audio, no ongoing share. */
export async function captureSharedView(signal: AbortSignal): Promise<AtlasChatImage & { preview: string }> {
  if (!navigator.mediaDevices?.getDisplayMedia) throw new Error('Använd Bifoga bild i den här webbläsaren.')
  const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false })
  let video: HTMLVideoElement | undefined
  try {
    signal.throwIfAborted()
    const track = stream.getVideoTracks()[0]
    if (!track) throw new Error('Ingen vy valdes.')
    video = document.createElement('video')
    video.muted = true
    video.playsInline = true
    video.srcObject = stream
    await waitForFrame(video, track, signal)
    signal.throwIfAborted()
    if (track.readyState !== 'live') throw new Error('Vyn delas inte längre.')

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
  } finally {
    for (const track of stream.getTracks()) track.stop()
    if (video) {
      video.pause()
      video.srcObject = null
    }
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
