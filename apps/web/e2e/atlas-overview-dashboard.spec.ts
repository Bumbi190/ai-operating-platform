import { test, expect } from '@playwright/test'
for (const width of [390, 1280, 1920]) {
  test('overview layout ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/dashboard')
    await expect(
      page.getByRole('heading', { level: 1 })
    ).toBeVisible()
    await expect(page.locator('[data-overview-chart]')).toHaveCount(2)
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth)
    ).toBeLessThanOrEqual(width)
    await page.locator('header img[src="/atlas/atlas-face.png"]').evaluate(node => (node as HTMLImageElement).decode())
    await page.screenshot({
      path:
        '../../.superpowers/sdd/2026-10-15-atlas-overview-messenger-plan/overview-' +
        width +
        '.png',
      fullPage: true
    })
  })
}
test('7 and 30 day controls and honest source states', async ({ page }) => {
  await page.goto('/dashboard?period=30')
  await expect(
    page.getByRole('link', { name: '30 dagar', exact: true })
  ).toHaveAttribute('aria-current', 'page')
  await page.goto('/dashboard?fixture-state=partial')
  await expect(page.getByText('Ofullständiga data').first()).toBeVisible()
  await expect(page.locator('[data-overview-chart]')).toHaveCount(0)
  await page.goto('/dashboard?fixture-state=unavailable')
  await expect(page.getByText('Data kunde inte läsas').first()).toBeVisible()
  await page.goto('/dashboard?fixture-empty=1')
  await expect(
    page.getByText('Inga projekt', { exact: false }).first()
  ).toBeVisible()
})

test('period links preserve an open chat draft', async ({ page }) => {
  await page.goto('/dashboard')
  await page.getByRole('button', { name: 'Öppna Atlas' }).click()
  await page.getByRole('textbox').fill('Spara mitt utkast')
  await page.getByText('Kostnader och körningar · alla projekt').click()
  await page.getByRole('link', { name: '30 dagar', exact: true }).click()
  await expect(
    page.getByRole('link', { name: '30 dagar', exact: true })
  ).toHaveAttribute('aria-current', 'page')
  await expect(page.getByRole('textbox')).toHaveValue('Spara mitt utkast')
})

for (const width of [390,1280]) {
  test('opens the project cost breakdown at '+width, async ({page})=>{
    await page.setViewportSize({width,height:850})
    await page.goto('/dashboard')
    await page.getByRole('link',{name:'Statistik för Testprojekt'}).click()
    await expect(page.getByRole('heading',{name:'Testprojekt',exact:true})).toBeVisible()
    await page.getByRole('button',{name:/2026-10-15/}).click()
    await expect(page.getByRole('status').filter({hasText:'12,00'})).toBeVisible()
    await page.getByText('Scenbild',{exact:true}).click()
    await expect(page.getByText('Testleverantör')).toBeVisible()
    await expect(page.getByRole('cell',{name:'Ingen körning'})).toBeVisible()
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  })
}

test('the dashboard call reaches listening and releases its audio track on hangup', async ({ page }) => {
  await page.addInitScript(() => {
    const diagnostic = { legacy: 0, track: null as MediaStreamTrack | null }
    Object.assign(window, { atlasMicTest: diagnostic, SpeechRecognition: class {
      constructor() { diagnostic.legacy++ }
    } })
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
      value: async () => {
        const audio = new AudioContext({ sampleRate: 16000 })
        const stream = audio.createMediaStreamDestination().stream
        diagnostic.track = stream.getAudioTracks()[0]
        return stream
      },
    })
  })
  await page.route('**/api/atlas/voice-pilot/speech', route => route.fulfill({ json: { voices: [] } }))
  await page.goto('/dashboard?voice-live=1')
  await page.getByRole('button', { name: 'Prata med Atlas' }).click()
  const dock = page.getByRole('complementary', { name: 'Pågående röstsamtal med Atlas' })
  await expect(dock.getByText('Lyssnar', { exact: true })).toBeVisible({ timeout: 20000 })
  await dock.getByRole('button', { name: 'Lägg på' }).click()
  await expect(dock).toBeHidden()
  expect(await page.evaluate(() => {
    const state = (window as unknown as { atlasMicTest: { legacy: number; track: MediaStreamTrack } }).atlasMicTest
    return [state.legacy, state.track.readyState]
  })).toEqual([0, 'ended'])
})
