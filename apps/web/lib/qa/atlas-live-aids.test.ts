import React, { type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LiveDraft, LiveScreen } from '../../components/platform/vnext/AtlasLiveAids'

// The QA suite runs in Node. Exercise the components' actual click handlers and
// effect cleanups with synthetic media and fields, without a browser or device.
const hooks = vi.hoisted(() => ({
  values: [] as unknown[],
  next: 0,
  nextEffect: 0,
  effects: [] as Array<{ deps: unknown[]; cleanup: void | (() => void) }>,
}))
vi.mock('react', async original => {
  const react = await original<typeof import('react')>()
  return {
    ...react,
    useCallback: (fn: unknown) => fn,
    useRef: (current: unknown) => ({ current }),
    useState(initial: unknown) {
      const index = hooks.next++
      if (!(index in hooks.values)) hooks.values[index] = initial
      return [hooks.values[index], (value: unknown) => { hooks.values[index] = value }]
    },
    useEffect(effect: () => void | (() => void), deps: unknown[]) {
      const index = hooks.nextEffect++
      const previous = hooks.effects[index]
      if (previous && deps.every((value, i) => Object.is(value, previous.deps[i]))) return
      previous?.cleanup?.()
      hooks.effects[index] = { deps, cleanup: effect() }
    },
  }
})

function unmount() {
  hooks.effects.splice(0).forEach(item => item.cleanup?.())
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
  vi.stubGlobal('React', React)
  vi.stubGlobal('window', Object.assign(new EventTarget(), { innerWidth: 1000, innerHeight: 900 }))
  vi.stubGlobal('location', { href: 'https://example.test/chat' })
})
afterEach(() => {
  unmount()
  hooks.next = hooks.nextEffect = hooks.values.length = 0
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function button(tree: ReactNode, label: string) {
  type Props = { children?: ReactNode; onClick?: (event: { isTrusted: boolean }) => unknown }
  let click: Props['onClick']
  function visit(node: ReactNode) {
    if (!React.isValidElement<Props>(node)) return
    if (node.type === 'button' && node.props.children === label) click = node.props.onClick
    else React.Children.forEach(node.props.children, visit)
  }
  visit(tree)
  if (!click) throw new Error('Missing button ' + label)
  return click as NonNullable<Props['onClick']>
}

function display() {
  const track = Object.assign(new EventTarget(), { readyState: 'live', muted: false, stop: vi.fn() })
  const stream = { getTracks: () => [track], getVideoTracks: () => [track] }
  const getDisplayMedia = vi.fn(async () => stream)
  vi.stubGlobal('navigator', { mediaDevices: { getDisplayMedia } })
  const video = { videoWidth: 4096, videoHeight: 2160, readyState: 2, play: vi.fn(async () => {}) }
  const jpeg = 'data:image/jpeg;base64,'
  const canvas = {
    width: 0, height: 0, getContext: () => ({ drawImage: vi.fn() }),
    toDataURL: vi.fn(() => jpeg + 'Zm9v').mockReturnValueOnce(jpeg + 'x'.repeat(145000)),
  }
  vi.stubGlobal('document', { createElement: (tag: string) => tag === 'video' ? video : canvas })
  const onFrame = vi.fn()
  const start = button(LiveScreen({ active: true, onFrame }), 'Dela skärm med Gemini')
  return { track, getDisplayMedia, video, canvas, onFrame, start }
}

describe('Atlas Live screen sharing', () => {
  it('only captures on request, downscales oversized JPEGs and clears frames when sharing ends', async () => {
    const f = display()
    expect(f.getDisplayMedia).not.toHaveBeenCalled()
    await f.start({ isTrusted: true })
    expect(f.getDisplayMedia).toHaveBeenCalledWith({ video: true, audio: false })
    expect(f.canvas.toDataURL).toHaveBeenCalledTimes(2)
    expect(f.canvas.width).toBeLessThan(1280)
    expect(f.onFrame.mock.calls).toEqual([['Zm9v']])
    vi.advanceTimersByTime(1999)
    expect(f.onFrame).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(51)
    expect(f.onFrame).toHaveBeenCalledTimes(2)
    f.track.muted = true
    vi.advanceTimersByTime(2050)
    expect(f.onFrame).toHaveBeenCalledTimes(2)
    f.track.dispatchEvent(new Event('ended'))
    expect(f.track.stop).toHaveBeenCalledOnce()
    expect(f.onFrame).toHaveBeenLastCalledWith(null)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('stops the stream on unexpected image formats', async () => {
    const f = display()
    f.canvas.toDataURL.mockReset().mockReturnValue('data:image/png;base64,Zm9v')
    await f.start({ isTrusted: true })
    expect(f.onFrame.mock.calls).toEqual([[null]])
    expect(f.track.stop).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('stops sharing on pagehide and ignores the picker if the call ended before selection', async () => {
    const f = display()
    await f.start({ isTrusted: true })
    window.dispatchEvent(new Event('pagehide'))
    expect(f.track.stop).toHaveBeenCalledOnce()
    expect(f.onFrame).toHaveBeenLastCalledWith(null)
    const pending = f.start({ isTrusted: true })
    unmount()
    await pending
    expect(f.track.stop).toHaveBeenCalledTimes(2)
    expect(f.video.play).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
  })
})

class TextArea {
  id = 'atlas-chat-composer'
  name = ''
  hidden = false
  isConnected = true
  maxLength = 100
  selectionEnd = 2
  private text = 'a b'
  get value() { return this.text }
  set value(value: string) { this.text = value }
  closest(selector: string) { return selector.startsWith('main') ? {} : null }
  matches() { return false }
  checkVisibility() { return !this.hidden }
  getBoundingClientRect() { return { width: 50, height: 25, left: 0, top: 0, right: 50, bottom: 25 } }
  setSelectionRange = vi.fn()
  dispatchEvent = vi.fn()
}

describe('Atlas Live draft', () => {
  it('escapes markup and only supplies subject and body to the recipient-free compose link', () => {
    const draft = { subject: 'Hej\r\nBcc: <boss>&bcc=bad', body: 'Hej! &bcc=attacker\n<script>alert()</script>\uD800' }
    const html = renderToStaticMarkup(LiveDraft({ draft, onDismiss: vi.fn() }))
    const link = new URL(html.match(/href="(mailto:[^"]+)"/)![1].replace(/&amp;/g, '&'))
    expect(link.pathname).toBe('')
    expect([...link.searchParams.keys()]).toEqual(['subject', 'body'])
    expect(link.searchParams.get('subject')).not.toMatch(/[\r\n]/)
    expect(link.searchParams.get('body')).toContain('\r\n')
    expect(html).not.toContain('<script>')
  })

  it('requires a trusted selection and confirmation, keeping existing text and dispatching only input', () => {
    const select = vi.fn()
    vi.stubGlobal('HTMLTextAreaElement', TextArea)
    vi.stubGlobal('document', { addEventListener: select, removeEventListener: vi.fn() })
    const field = new TextArea()
    const render = () => {
      hooks.next = hooks.nextEffect = 0
      return LiveDraft({ draft: { subject: 'Ämne', body: 'test' }, onDismiss: vi.fn() })
    }
    const trusted = { isTrusted: true }
    button(render(), 'Fyll i fält')(trusted)
    render()
    const pick = select.mock.calls[0][1]
    field.id = 'settings-api-key'
    pick({ ...trusted, target: field })
    field.id = 'atlas-chat-composer'
    field.hidden = true
    pick({ ...trusted, target: field })
    field.hidden = false
    pick({ isTrusted: false, target: field })
    expect(() => button(render(), 'Infoga text')).toThrow('Missing button')
    pick({ ...trusted, target: field })
    const insert = button(render(), 'Infoga text')
    insert({ isTrusted: false })
    expect(field.value).toBe('a b')
    insert(trusted)
    expect(field.value).toBe('a testb')
    expect(field.dispatchEvent).toHaveBeenCalledOnce()
    expect(field.dispatchEvent.mock.calls[0][0]).toMatchObject({ type: 'input', bubbles: true })
    button(render(), 'Fyll i fält')(trusted)
    render()
    select.mock.calls.at(-1)![1]({ ...trusted, target: field })
    const stale = button(render(), 'Infoga text')
    field.value = 'changed'
    stale(trusted)
    expect(field.value).toBe('changed')
    expect(field.dispatchEvent).toHaveBeenCalledOnce()
  })
})
