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
