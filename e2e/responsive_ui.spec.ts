import { test, expect } from '@playwright/test'

test.describe('Responsive UI & Visual Integrity', () => {
  const viewports = [
    { name: 'Desktop', width: 1440, height: 900, expectDrawerButton: false },
    { name: 'Tablet', width: 768, height: 1024, expectDrawerButton: true },
    { name: 'Mobile', width: 390, height: 844, expectDrawerButton: true },
  ]

  for (const vp of viewports) {
    test(`renders cleanly without horizontal overflow on ${vp.name} (${vp.width}x${vp.height})`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height })
      await page.goto('/')
      await page.getByRole('button', { name: 'EN', exact: true }).click()

      await expect(page.locator('#portfolio-growth-chart')).toBeVisible({ timeout: 15000 })
      await expect(page.locator('.recharts-surface').first()).toBeVisible({ timeout: 15000 })

      // Verify zero horizontal overflow
      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      }))
      expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth)

      // Verify internal _yAnchor is never exposed in the chart legend
      const legendText = await page
        .locator('#portfolio-growth-chart .recharts-legend-wrapper')
        .innerText()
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
    await page.locator('button:has-text("EN")').last().click()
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
    await expect(page.locator('dialog table, [role="dialog"] table')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).not.toBeVisible()
  })
})
