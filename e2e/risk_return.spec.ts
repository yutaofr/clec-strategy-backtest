import { test, expect, Page } from '@playwright/test'

const openChart = async (page: Page) => {
  await page.addInitScript(() => localStorage.setItem('app_show_benchmark', 'true'))
  await page.goto('/')
  await page.getByRole('group', { name: 'Language' }).getByText('EN').click()
  await page.locator('button:has-text("Run Comparison")').last().click()
  const chart = page.locator('#risk-return-chart')
  await expect(chart).toBeVisible({ timeout: 15000 })
  await chart.scrollIntoViewIfNeeded()
  return chart
}

test.describe('Return vs risk chart', () => {
  test('plots every configuration and switches metrics', async ({ page }) => {
    const chart = await openChart(page)
    const rowCount = await page.locator('tbody tr').filter({ hasText: '%' }).count()
    expect(rowCount).toBeGreaterThan(1)
    const benchmarks = chart.getByTestId('rr-benchmark')
    const configs = chart.getByTestId('rr-config')
    await expect(benchmarks).toHaveCount(2)
    expect((await configs.count()) + (await benchmarks.count())).toBe(rowCount)

    await expect(chart.getByTestId('rr-y-title')).toHaveText('TTWROR (annualized)')
    await expect(chart.getByTestId('rr-x-title')).toHaveText('Volatility (annualized)')
    await expect(chart.getByTestId('rr-unit-line')).toBeVisible()

    await chart.getByTestId('risk-return-menu').click()
    const menu = chart.getByTestId('risk-return-menu-panel')
    await menu.getByRole('radio', { name: 'IRR' }).check()
    await menu.getByRole('radio', { name: 'Downside volatility' }).check()
    await menu.getByRole('checkbox', { name: 'Unit risk line' }).uncheck()
    await expect(chart.getByTestId('rr-y-title')).toHaveText('IRR (annualized)')
    await expect(chart.getByTestId('rr-x-title')).toHaveText('Downside volatility (annualized)')
    await expect(chart.getByTestId('rr-unit-line')).toHaveCount(0)

    await page.keyboard.press('Escape')
    await expect(menu).toHaveCount(0)
  })

  test('shows the same return as the comparison table', async ({ page }) => {
    const chart = await openChart(page)
    const row = page.locator('tbody tr').filter({ hasText: 'Benchmark: QQQ' }).first()
    const cagr = (await row.locator('td').nth(8).innerText()).trim()

    await chart.getByTestId('rr-benchmark').first().hover()
    const tooltip = chart.getByTestId('rr-tooltip')
    await expect(tooltip).toContainText('Benchmark: QQQ')
    await expect(tooltip).toContainText(cagr)
  })
})

test.describe('Return vs risk chart on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

  test('pins the tapped point below the chart', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('app_language', 'en')
      localStorage.setItem('app_show_benchmark', 'true')
    })
    await page.goto('/')
    const chart = page.locator('#risk-return-chart')
    await expect(chart).toBeVisible({ timeout: 15000 })

    await chart.getByTestId('rr-benchmark').first().tap()
    const pinned = chart.getByTestId('rr-pinned')
    await expect(pinned).toContainText('Benchmark: Q')
    await expect(chart.getByTestId('rr-tooltip')).toHaveCount(0)
    await pinned.getByRole('button', { name: 'Clear selection' }).click()
    await expect(pinned).toHaveCount(0)

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    )
    expect(overflow).toBeLessThanOrEqual(0)
  })
})
