import { test, expect } from '@playwright/test'

test.describe('Responsive UI & Risk-First Visual Integrity', () => {
  const viewports = [
    { name: 'Desktop', width: 1440, height: 900, expectDrawerButton: false },
    { name: 'Tablet', width: 768, height: 1024, expectDrawerButton: true },
    { name: 'Mobile', width: 390, height: 844, expectDrawerButton: true },
  ]

  for (const vp of viewports) {
    test(`renders risk-first layout without overflow on ${vp.name} (${vp.width}x${vp.height})`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height })
      await page.goto('/')
      await page.getByRole('button', { name: 'EN', exact: true }).click()

      const solvencyBanner = page.getByTestId('solvency-banner')
      const drawdownChart = page.locator('#drawdown-chart')
      const growthChart = page.locator('#portfolio-growth-chart')

      await expect(solvencyBanner).toBeVisible({ timeout: 15000 })
      await expect(drawdownChart).toBeVisible({ timeout: 15000 })
      await expect(growthChart).toBeVisible({ timeout: 15000 })
      await expect(page.locator('.recharts-surface').first()).toBeVisible({ timeout: 15000 })

      // Outdated Market Monitor tab must not be rendered
      await expect(page.getByRole('button', { name: 'Market' })).toHaveCount(0)

      // Single-line compact header across mobile, tablet, and desktop
      const layout = await page.evaluate(() => {
        const header = document.querySelector('header')
        const solvency = document.querySelector('[data-testid="solvency-banner"]')
        const drawdown = document.querySelector('#drawdown-chart')
        const growth = document.querySelector('#portfolio-growth-chart')
        return {
          scrollWidth: document.documentElement.scrollWidth,
          clientWidth: document.documentElement.clientWidth,
          headerHeight: header ? header.getBoundingClientRect().height : 0,
          solvencyY: solvency ? solvency.getBoundingClientRect().top : 0,
          drawdownY: drawdown ? drawdown.getBoundingClientRect().top : 0,
          growthY: growth ? growth.getBoundingClientRect().top : 0,
        }
      })

      expect(layout.scrollWidth).toBeLessThanOrEqual(layout.clientWidth)
      expect(layout.headerHeight).toBeLessThanOrEqual(64)
      // Verify risk-first ordering: Solvency Check -> Historical Drawdown -> Historical Growth Reference
      expect(layout.solvencyY).toBeLessThan(layout.drawdownY)
      expect(layout.drawdownY).toBeLessThan(layout.growthY)

      // Verify internal _yAnchor is never exposed in the chart legend
      const legendText = await growthChart.locator('.recharts-legend-wrapper').innerText()
      expect(legendText).not.toContain('_yAnchor')

      // Verify drawer toggle workflow on mobile/tablet
      if (vp.expectDrawerButton) {
        const drawerTrigger = page.locator('header button').first()
        await expect(drawerTrigger).toBeVisible()
        await drawerTrigger.click()
        await expect(page.getByRole('button', { name: 'Run Comparison' })).toBeVisible()
      }
    })
  }

  test('opens and dismisses Math Models and Financial Report modals cleanly', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto('/')
    await page.getByRole('button', { name: 'EN', exact: true }).click()
    await expect(page.locator('.recharts-surface').first()).toBeVisible({ timeout: 15000 })

    // Open and close Math Models modal with Escape
    await page.getByRole('button', { name: 'Performance Math Models' }).first().click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).not.toBeVisible()

    // Open Financial Report modal and switch tabs
    await page.getByTitle('View Details').first().click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.getByRole('button', { name: 'Monthly Journal' }).click()
    await expect(page.locator('[role="dialog"] table')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).not.toBeVisible()
  })
})
