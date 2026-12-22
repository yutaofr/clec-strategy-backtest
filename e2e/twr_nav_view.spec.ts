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

  test('flags a wiped-out survivor and hints at leverage only where it applies', async ({
    page,
  }) => {
    const leverage = {
      enabled: false,
      interestRate: 5,
      qqqPledgeRatio: 0.7,
      qldPledgeRatio: 1,
      cashPledgeRatio: 0.95,
      maxLtv: 100000,
      withdrawType: 'FIXED',
      withdrawValue: 300000,
      inflationRate: 0,
      interestType: 'CAPITALIZED',
      ltvBasis: 'TOTAL_ASSETS',
    }
    const config = {
      initialCapital: 1000000,
      contributionAmount: 40000,
      contributionIntervalMonths: 1,
      yearlyContributionMonth: 12,
      qqqWeight: 0,
      qldWeight: 100,
      contributionQqqWeight: 0,
      contributionQldWeight: 100,
      cashYieldAnnual: 2,
      leverage,
    }
    const profile = { strategyType: 'NO_REBALANCE', color: '#2563eb' }
    const profiles = JSON.stringify([
      { ...profile, id: '1', name: 'Plain', config },
      {
        ...profile,
        id: '2',
        name: 'Rescued',
        config: { ...config, leverage: { ...leverage, enabled: true } },
      },
    ])
    await page.addInitScript((saved) => localStorage.setItem('app_profiles', saved), profiles)

    await page.goto('/')
    await page.getByRole('group', { name: 'Language' }).getByText('EN').click()
    await page.locator('button:has-text("Run Comparison")').last().click()

    const banner = page.getByTestId('solvency-banner')
    await expect(banner).toContainText('Equity Wipeout Warning', { timeout: 15000 })
    await expect(banner).toContainText('Rescued (2001-02-01')
    await expect(banner).not.toContainText('All tested strategies survived')

    const row = page.locator('tbody tr').filter({ hasText: 'Rescued' })
    await expect(row).toContainText('Equity wiped out (Unit NAV = 0)')
    await expect(page.getByTestId('leverage-twr-hint')).toBeVisible()
    // Winners of the Unit NAV cards are unleveraged here, so none may claim to be amplified
    await expect(page.getByText('Amplified by pledge leverage')).toHaveCount(0)
  })
})
