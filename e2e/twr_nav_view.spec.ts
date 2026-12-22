import { test, expect, Locator } from '@playwright/test'

const Y_AXIS_TICKS = '.recharts-yAxis .recharts-cartesian-axis-tick-value'

const readTooltipValues = async (chart: Locator): Promise<string[]> => {
  const surface = chart.locator('svg.recharts-surface').first()
  await surface.hover({ position: { x: 300, y: 150 } })

  const tooltip = chart.locator('.recharts-tooltip-wrapper')
  await expect(tooltip).toBeVisible({ timeout: 10000 })
  const values = await tooltip.locator('span.font-mono').allTextContents()
  expect(values.length).toBeGreaterThan(0)
  return values
}

test.describe('Unit NAV (TWR) growth view', () => {
  test('switches the growth chart between account equity and Unit NAV', async ({ page }) => {
    await page.goto('/')
    await page.locator('button:has-text("EN")').last().click()
    await page.locator('button:has-text("Run Comparison")').last().click()

    await expect(page.getByTestId('cagr-basis-notice')).toBeVisible({ timeout: 15000 })
    await expect(page.getByTestId('table-basis-legend')).toBeVisible()

    const chart = page.locator('#portfolio-growth-chart')
    await chart.scrollIntoViewIfNeeded()
    const ticks = chart.locator(Y_AXIS_TICKS)
    const equityToggle = page.getByTestId('growth-mode-equity')
    const navToggle = page.getByTestId('growth-mode-nav')

    // Account equity is the default view
    await expect(equityToggle).toHaveAttribute('aria-pressed', 'true')
    await expect(ticks.first()).toContainText('$')
    for (const value of await readTooltipValues(chart)) {
      expect(value).toContain('$')
    }

    // Unit NAV: plain numbers, no currency and no percent
    await navToggle.click()
    await expect(navToggle).toHaveAttribute('aria-pressed', 'true')
    await expect(ticks.first()).not.toContainText('$')
    const navTicks = await ticks.allTextContents()
    expect(navTicks.length).toBeGreaterThan(1)
    for (const text of navTicks) {
      expect(text).toMatch(/^\d+(\.\d+)?$/)
    }
    for (const value of await readTooltipValues(chart)) {
      expect(value.trim()).toMatch(/^\d+\.\d{4}$/)
    }

    // And back
    await equityToggle.click()
    await expect(ticks.first()).toContainText('$')
    for (const text of await ticks.allTextContents()) {
      expect(text).toContain('$')
    }
  })
})
