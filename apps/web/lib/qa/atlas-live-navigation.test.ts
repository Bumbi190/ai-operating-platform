import { afterEach, describe, expect, it, vi } from 'vitest'
import { createLiveNavigation, livePath, liveViews } from '../atlas/voice-pilot/live-destinations'

const projects = ['gainpilot', 'ai-media-automation']
afterEach(() => vi.useRealTimers())

describe('Atlas Live view commands', () => {
  it('round-trips each known view and does not expose a URL in current()', () => {
    const nav = createLiveNavigation()
    for (const view of Object.keys(liveViews)) {
      const slug = view === 'project' ? 'gainpilot' : undefined
      const href = livePath(view, slug, projects)
      expect(href).toMatch(/^\/[a-z0-9-]+(?:\/[a-z0-9-]+)?$/)
      nav.sync(href!, projects, vi.fn())
      expect(nav.current()).toEqual(slug ? { view, slug } : { view })
    }
    for (const path of ['/chat/private-id', '/projects/not-owned', '/projects/gainpilot/runs', '/other']) {
      nav.sync(path, projects, vi.fn())
      expect(nav.current()).toEqual({ view: 'unknown' })
    }
  })

  it('never sends arbitrary paths, inherited keys, wrong scopes or unknown projects to the router', async () => {
    const push = vi.fn()
    const nav = createLiveNavigation()
    nav.sync('/atlas', [...projects, 'new', '../admin', 'x?a=b', 'x/y', '%2f'], push)
    for (const view of ['__proto__', 'constructor', 'toString', 'https://other.invalid', '//other', '/atlas', '']) {
      expect(await nav.navigate(view)).toBe(false)
    }
    for (const slug of [undefined, 'not-owned', 'new', '../admin', 'x?a=b', 'x/y', '%2f', 'GainPilot']) {
      expect(await nav.navigate('project', slug)).toBe(false)
    }
    expect(await nav.navigate('calendar', 'gainpilot')).toBe(false)
    expect(push).not.toHaveBeenCalled()
  })

  it('confirms only the rendered route, rejects overlap and keeps the same callbacks across pages', async () => {
    const push = vi.fn()
    const { sync, navigate, current } = createLiveNavigation()
    sync('/atlas', projects, push)
    const opened = navigate('project', 'gainpilot')
    expect(push).toHaveBeenCalledWith('/projects/gainpilot')
    expect(current()).toEqual({ view: 'atlas' })
    expect(await navigate('calendar')).toBe(false)
    sync('/projects/gainpilot', projects, push)
    expect(await opened).toBe(true)
    expect(current()).toEqual({ view: 'project', slug: 'gainpilot' })
    expect(await navigate('project', 'gainpilot')).toBe(true)
    expect(push).toHaveBeenCalledTimes(1)
    const redirected = navigate('approvals')
    sync('/dashboard', projects, push)
    expect(await redirected).toBe(false)
    expect(current()).toEqual({ view: 'overview' })
  })

  it('fails closed on timeout, revoked access, router errors, or hangup', async () => {
    vi.useFakeTimers()
    const nav = createLiveNavigation()
    const push = vi.fn()
    nav.sync('/atlas', projects, push)
    const delayed = nav.navigate('knowledge')
    vi.advanceTimersByTime(8000)
    expect(await delayed).toBe(false)
    const revoked = nav.navigate('project', 'gainpilot')
    nav.sync('/projects/gainpilot', [], push)
    expect(await revoked).toBe(false)
    expect(nav.current()).toEqual({ view: 'unknown' })
    nav.sync('/atlas', projects, () => { throw new Error('router unavailable') })
    expect(await nav.navigate('projects')).toBe(false)
    nav.sync('/atlas', projects, push)
    const closing = nav.navigate('planning')
    nav.dispose()
    expect(await closing).toBe(false)
    expect(await nav.navigate('overview')).toBe(false)
    expect(nav.current()).toEqual({ view: 'unknown' })
    expect(vi.getTimerCount()).toBe(0)
  })
})
