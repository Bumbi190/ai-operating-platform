import { afterEach, describe, expect, it, vi } from 'vitest'
import { captureSharedView, sharedViewCaptureError, sharedViewDimensions } from '@/lib/atlas/shared-view'

const jpeg = '/9j/AAAAAAA='
function setup(options: { live?: boolean; withTrack?: boolean; badImage?: boolean } = {}) {
  const track = Object.assign(new EventTarget(), {
    readyState: 'live',
    stop: vi.fn(),
  })
  const stream = {
    getVideoTracks: () => options.withTrack === false ? [] : [track],
    getTracks: () => [track],
  }
  const getDisplayMedia = vi.fn(async () => stream)
  const video = Object.assign(new EventTarget(), {
    readyState: options.live === false ? 0 : 2,
    videoWidth: 3840,
    videoHeight: 2160,
    srcObject: null,
    pause: vi.fn(),
    play: vi.fn(async () => undefined),
  })
  const drawImage = vi.fn()
  const canvas = {
    getContext: () => ({ drawImage }),
    toDataURL: vi.fn(() => options.badImage ? 'data:,' : 'data:image/jpeg;base64,' + jpeg),
  }
  vi.stubGlobal('navigator', { mediaDevices: { getDisplayMedia } })
  vi.stubGlobal('document', { createElement: (tag: string) => tag === 'video' ? video : canvas })
  return { track, getDisplayMedia, video, canvas, drawImage }
}
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('Atlas delad vy', () => {
  it('scales wide/tall frames without distorting or upscaling them', () => {
    expect(sharedViewDimensions(3840, 2160)).toEqual({ width: 2048, height: 1152 })
    expect(sharedViewDimensions(1080, 3840)).toEqual({ width: 576, height: 2048 })
    expect(sharedViewDimensions(800, 600)).toEqual({ width: 800, height: 600 })
    expect(() => sharedViewDimensions(0, 600)).toThrow()
  })

  it('asks for one visual source, captures exactly one frame and stops capture', async () => {
    const { getDisplayMedia, drawImage, video, track } = setup()
    const result = await captureSharedView(new AbortController().signal)
    expect(getDisplayMedia).toHaveBeenCalledExactlyOnceWith({ video: true, audio: false })
    expect(result).toEqual({ data: jpeg, mediaType: 'image/jpeg', preview: 'data:image/jpeg;base64,' + jpeg, source: 'shared_view' })
    expect(drawImage).toHaveBeenCalledExactlyOnceWith(video, 0, 0, 2048, 1152)
    expect(track.stop).toHaveBeenCalledOnce()
    expect(video.srcObject).toBe(null)
  })

  it('does not capture or retain tracks if abandoned during source selection', async () => {
    const { getDisplayMedia, drawImage, track } = setup()
    const controller = new AbortController()
    const result = captureSharedView(controller.signal)
    expect(getDisplayMedia).toHaveBeenCalledOnce()
    controller.abort()
    await expect(result).rejects.toMatchObject({ name: 'AbortError' })
    expect(drawImage).not.toHaveBeenCalled()
    expect(track.stop).toHaveBeenCalledOnce()
  })

  it('cleans up when sharing ends before a frame arrives', async () => {
    const { video, track, drawImage } = setup({ live: false })
    const result = captureSharedView(new AbortController().signal)
    await Promise.resolve()
    expect(video.play).toHaveBeenCalledOnce()
    track.dispatchEvent(new Event('ended'))
    await expect(result).rejects.toThrow('Skärmdelningen avslutades')
    expect(drawImage).not.toHaveBeenCalled()
    expect(track.stop).toHaveBeenCalledOnce()
  })

  it('times out without retaining a paused capture', async () => {
    vi.useFakeTimers()
    const { track } = setup({ live: false })
    const result = captureSharedView(new AbortController().signal)
    const rejection = expect(result).rejects.toThrow('Ingen bild')
    await vi.advanceTimersByTimeAsync(5000)
    await rejection
    expect(track.stop).toHaveBeenCalledOnce()
  })

  it('cleans up on unsupported track and invalid encoding', async () => {
    const first = setup({ withTrack: false })
    await expect(captureSharedView(new AbortController().signal)).rejects.toThrow('Ingen vy')
    expect(first.track.stop).toHaveBeenCalledOnce()
    const second = setup({ badImage: true })
    await expect(captureSharedView(new AbortController().signal)).rejects.toThrow('Skärmbilden')
    expect(second.track.stop).toHaveBeenCalledOnce()
  })

  it('treats a cancelled browser picker as a non-error and offers fallback for capture errors', () => {
    expect(sharedViewCaptureError(new DOMException('cancelled', 'NotAllowedError'))).toBe('')
    expect(sharedViewCaptureError(new DOMException('cannot capture', 'NotReadableError'))).toContain('bifoga en skärmbild')
  })
})
