import { test, expect } from '@playwright/test'
import { previewArtifact, previewSession } from './atlas-preview-fixture'
import { designRepairs } from '../lib/website-build/design-repairs'
for (const blocked of [false, true]) {
  test(
    'Atlas measures all pages, applies repairs and gates unresolved designs ' +
      blocked,
    async ({ page }) => {
      await page.setViewportSize({ width: blocked ? 390 : 1440, height: 844 })
      const artifact = {
        ...previewArtifact,
        pages: previewArtifact.pages.map((p, i) => ({
          ...p,
          html: p.html
            .replace(
              '</head>',
              '<style>nav a{line-height:20px}</style>' +
                designRepairs +
                '</head>',
            )
            .replace(
              '<h1>',
              '<main style="width:810px"><p>Kontroll</p></main>' +
                (blocked && i === 2 ? '<button></button>' : '') +
                '<h1>',
            ),
        })),
      }
      await page.route('**/api/website-builds/**', (route) =>
        route.fulfill({
          json: route.request().url().includes('/revisions/')
            ? artifact
            : previewSession,
        }),
      )
      await page.goto('/build?preview=1')
      if (blocked)
        await page.getByRole('tab', { name: 'Preview', exact: true }).click()
      const summary = page
        .locator('summary')
        .filter({ hasText: 'Atlas designkontroll' })
      await summary.click()
      const report = summary.locator('..')
      await expect(report.locator('li')).toHaveCount(9, { timeout: 15000 })
      await expect(
        report.locator('li').filter({ hasText: 'Rättat automatiskt' }),
      ).toHaveCount(6)
      await expect(
        report
          .locator('li')
          .filter({ hasText: /Rättat automatiskt.*Liten tryckyta/ }),
      ).toHaveCount(6)
      const approve = report.getByRole('button', { name: /Godkänn design/ })
      if (blocked) {
        await expect(
          report.getByText(/Kontroll utan namn/).first(),
        ).toBeVisible()
        await expect(approve).toHaveCount(0)
      } else {
        await expect(
          report.locator('li').filter({ hasText: /— OK/ }),
        ).toHaveCount(9)
        await approve.click()
        await expect(summary).toContainText('Godkänd')
        await report.getByText('Testa igen').click()
        await expect(summary).not.toContainText('Godkänd')
      }
      await expect(
        page.locator('iframe[title="Atlas layoutkontroll"]'),
      ).toHaveCount(0)
    },
  )
}
