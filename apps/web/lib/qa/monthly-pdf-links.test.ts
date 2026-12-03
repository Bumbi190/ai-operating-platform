import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { GET } from '@/app/api/runs/[id]/monthly-pdf/route'
import { buildMonthlyPdfHtml } from '@/lib/ebook/monthlyPdfTemplate'

const storedId = 'c2012e99-9340-40bd-9e45-137c09dfc611'
const requestedId = storedId.toUpperCase()
const saga = '# Nova och Pling i skogen\n\nNova och Pling följde den gamla stigen till den lilla gläntan.'

const db = vi.hoisted(() => ({
  getUser: vi.fn(),
  from: vi.fn(),
  select: vi.fn(),
  eq: vi.fn(),
  single: vi.fn(),
}))

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth: { getUser: db.getUser }, from: db.from }),
}))

function request() {
  return GET(
    new NextRequest('https://studio.example.test/api/runs/' + requestedId + '/monthly-pdf'),
    { params: Promise.resolve({ id: requestedId }) },
  )
}

beforeEach(() => {
  vi.resetAllMocks()
  db.getUser.mockResolvedValue({ data: { user: { id: 'synthetic-owner' } } })
  db.from.mockReturnValue({ select: db.select })
  db.select.mockReturnValue({ eq: db.eq })
  db.eq.mockReturnValue({ single: db.single })
  db.single.mockResolvedValue({ data: { id: storedId, context: { saga } } })
})

describe('monthly package HTML', () => {
  it('uses the stored run ID in same-origin story and audio links', async () => {
    const response = await request()
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8')
    expect(db.eq).toHaveBeenCalledWith('id', requestedId)

    const html = await response.text()
    expect(html).toContain('Nova och Pling i skogen')
    expect(html).toContain('href="/api/runs/' + storedId + '/ebook?format=pdf"')
    expect(html).toContain('href="/api/runs/' + storedId + '/mp3-manus"')
    expect(html).not.toContain('studio.example.test')
  })

  it('keeps the story and audio links on the illustrated saga cover', () => {
    const html = buildMonthlyPdfHtml({
      runId: storedId,
      sagaTitle: 'Nova och Pling',
      sagaSubtitle: 'I skogen',
      omslagsbilder: JSON.stringify({ urls: ['/fixture-cover.png', '/fixture-saga-cover.png'] }),
    })
    expect(html).toContain('alt="Saga omslag"')
    expect(html).toContain('href="/api/runs/' + storedId + '/ebook?format=pdf"')
    expect(html).toContain('href="/api/runs/' + storedId + '/mp3-manus"')
  })

  it('requires an authenticated user before reading the run', async () => {
    db.getUser.mockResolvedValue({ data: { user: null } })
    expect((await request()).status).toBe(401)
    expect(db.from).not.toHaveBeenCalled()
  })

  it('returns 404 when the session cannot see the requested run', async () => {
    db.single.mockResolvedValue({ data: null })
    expect((await request()).status).toBe(404)
  })

  it('returns 400 when the visible run has no story', async () => {
    db.single.mockResolvedValue({ data: { id: storedId, context: null } })
    expect((await request()).status).toBe(400)
  })
})
