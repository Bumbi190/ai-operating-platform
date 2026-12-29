import { test, expect } from '@playwright/test'
import { previewArtifact, previewSession } from './atlas-preview-fixture'

for (const width of [390, 1440]) {
  test(
    'project effects apply only to the homepage at ' + width,
    async ({ page }) => {
      const errors: string[] = []
      page.on('pageerror', (e) => errors.push(e.message))
      await page.setViewportSize({ width, height: 844 })
      await page.route('**/api/website-builds/**', (route) => {
        expect(route.request().method()).toBe('GET')
        return route.fulfill({
          json: route.request().url().includes('/revisions/')
            ? previewArtifact
            : previewSession,
        })
      })
      await page.goto('/build?preview=1')
      const edit = async () => {
        if (width < 1000)
          await page.getByLabel('Fler arbetsvyer').selectOption('effects')
        else await page.getByRole('tab', { name: 'Effekter' }).click()
      }
      await edit()
      await page.getByRole('button', { name: 'Bilvård', exact: true }).click()
      await page.getByLabel('Kundnamn').fill('Norrvik')
      await page.getByRole('button', { name: 'Använd på startsidan' }).click()
      await expect(
        page.getByRole('status').filter({ hasText: 'Sparad.' }),
      ).toBeVisible()
      await page.getByRole('tab', { name: 'Preview', exact: true }).click()
      const frame = page.frameLocator('iframe[title="Webbpreview version 1"]')
      await expect(frame.locator('[data-wb-scene="drive"]')).toBeVisible()
      await frame.getByRole('link', { name: 'Policy', exact: true }).click()
      await expect(
        frame.getByRole('heading', { name: 'Policy', exact: true }),
      ).toBeVisible()
      await expect(frame.locator('[data-wb-scene]')).toHaveCount(0)
      await page.reload()
      await edit()
      await expect(page.getByLabel('Kundnamn')).toHaveValue('Norrvik')
      await page.getByRole('button', { name: 'Ta bort effekt' }).click()
      await expect(page.getByText('Effekten är borttagen.')).toBeVisible()
      expect(errors).toEqual([])
    },
  )
}

for (const width of [390, 1440]) {
  test(
    'Bildresa from brief to saved preview at ' + width,
    async ({ page }, testInfo) => {
      const errors: string[] = []
      page.on('pageerror', (err) => errors.push(err.message))
      await page.setViewportSize({ width, height: 844 })
      // Inspect the closed scene only in the isolated browser fixture.
      await page.addInitScript(() => {
        const attach = Element.prototype.attachShadow
        Element.prototype.attachShadow = function (options) {
          return attach.call(
            this,
            this.hasAttribute('data-wb-scene')
              ? { ...options, mode: 'open' }
              : options,
          )
        }
      })
      await page.route('**/api/website-builds/**', (route) =>
        route.fulfill({
          json: route.request().url().includes('/revisions/')
            ? previewArtifact
            : previewSession,
        }),
      )
      await page.goto('/build?preview=1')
      async function edit() {
        if (width < 1000)
          await page.getByLabel('Fler arbetsvyer').selectOption('effects')
        else await page.getByRole('tab', { name: 'Effekter' }).click()
      }
      await edit()
      await page
        .getByRole('button', { name: 'Prova Bildresa från Atlas plan' })
        .click()
      await expect(page.getByLabel('Rubrik 2')).toHaveValue('Vid hyvelbänken')
      await page
        .getByRole('button', { name: 'Bilvård', exact: true })
        .last()
        .click()
      await page.getByLabel('Pris (valfritt)').fill('Från 750 kr')
      await page.getByLabel('Knapptext').fill('Se behandlingar')
      await page.getByRole('button', { name: 'Använd på startsidan' }).click()
      await expect(
        page.getByText('Sparad. Öppna Preview för att se startsidan.'),
      ).toBeVisible()
      await page.reload()
      await edit()
      await expect(page.getByLabel('Knapptext')).toHaveValue('Se behandlingar')
      await page.getByRole('tab', { name: 'Preview', exact: true }).click()
      const f = page.frameLocator('iframe[title="Webbpreview version 1"]')
      const steps = f.locator('#steps button')
      await expect(steps.first()).toHaveAttribute('aria-pressed', 'true')
      await expect(f.getByText('Från 750 kr')).toBeVisible()
      await page.screenshot({ path: testInfo.outputPath('start.jpg') })
      await steps.nth(1).click()
      await expect(
        f.getByRole('heading', { name: 'Steg för steg' }),
      ).toBeVisible()
      await steps.nth(2).focus()
      await page.keyboard.press('Enter')
      await expect(
        f.getByRole('heading', { name: 'Tillbaka i glans' }),
      ).toBeVisible()
      await page.screenshot({ path: testInfo.outputPath('end.jpg') })
      await f.locator('#stage').evaluate(() => window.scrollTo(0, 0))
      await expect(steps.first()).toHaveAttribute('aria-pressed', 'true')
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await steps.nth(1).click()
      await expect(steps.nth(1)).toHaveAttribute('aria-pressed', 'true')
      expect(
        await f
          .locator('#story')
          .evaluate((el) => el.clientHeight <= innerHeight + 1),
      ).toBe(true)
      await f.getByRole('button', { name: 'Se behandlingar' }).click()
      await expect(f.getByRole('link', { name: 'Policy' })).toBeInViewport()
      await edit()
      await page
        .getByLabel('Tre egna bilder')
        .setInputFiles(
          ['frames/2', 'frames/0', 'frames/1'].map(
            (x) => 'public/webbuilder-effects/v1/' + x + '.webp',
          ),
        )
      await expect(page.getByText(/Tre egna bilder · valda/)).toBeVisible()
      await page.getByRole('button', { name: 'Använd på startsidan' }).click()
      await expect(
        page.getByText('Sparad. Öppna Preview för att se startsidan.'),
      ).toBeVisible()
      await page.getByRole('tab', { name: 'Preview', exact: true }).click()
      await expect(f.locator('#photographs.custom img')).toHaveCount(3)
      expect(errors).toEqual([])
    },
  )
}

for (const width of [390, 1440]) {
  test('Service effects at ' + width, async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (err) => errors.push(err.message))
    await page.setViewportSize({ width, height: 844 })
    // Inspect the closed scene only in the isolated browser fixture.
    await page.addInitScript(() => {
      const attach = Element.prototype.attachShadow
      Element.prototype.attachShadow = function (options) {
        return attach.call(
          this,
          this.hasAttribute('data-wb-scene')
            ? { ...options, mode: 'open' }
            : options,
        )
      }
    })
    await page.route('**/api/website-builds/**', (route) =>
      route.fulfill({
        json: route.request().url().includes('/revisions/')
          ? previewArtifact
          : previewSession,
      }),
    )
    await page.goto('/build?preview=1')
    async function edit() {
      if (width < 1000)
        await page.getByLabel('Fler arbetsvyer').selectOption('effects')
      else await page.getByRole('tab', { name: 'Effekter' }).click()
    }
    await edit()
    const demo = page.frameLocator('iframe[title="Prova effekt"]')
    for (const [name, kind] of [
      ['Moppsvep', 'wash'],
      ['Fönsterputs', 'polish'],
      ['Före och efter', 'compare'],
    ]) {
      await page.getByRole('button', { name, exact: true }).click()
      await expect(
        demo.locator('[data-wb-scene="' + kind + '"] #photo'),
      ).toBeVisible()
      if (kind === 'wash') await expect(demo.locator('#mop')).toBeVisible()
      if (kind === 'polish') {
        await demo.locator('#wipe').click()
        await expect(demo.locator('#shineStatus')).toHaveText('Skinande rent!')
        await demo.locator('#reset').click()
        await expect(demo.locator('#shineStatus')).toHaveText(
          'Dra för att putsa',
        )
      }
      if (kind === 'compare') {
        await demo.locator('#slider').press('Home')
        await expect(demo.locator('#slider')).toHaveValue('0')
      }
    }
    expect(errors).toEqual([])
  })
}
