import { test, expect, Page } from '@playwright/test'

const openPanel = async (page: Page) => {
  await page.goto('/')
  await page.locator('button:has-text("EN")').last().click()
  const panel = page.locator('#monte-carlo')
  await expect(panel).toBeVisible({ timeout: 15000 })
  return panel
}

test.describe('Monte Carlo simulation', () => {
  test('simulates every profile and finds its limit', async ({ page }) => {
    const panel = await openPanel(page)
    await expect(panel.getByTestId('mc-table')).toHaveCount(0)

    await panel.getByTestId('mc-start').click()
    const rows = panel.getByTestId('mc-table').locator('tbody tr')
    await expect(rows).toHaveCount(2, { timeout: 20000 })
    await expect(rows.first()).toContainText('Conservative')
    await expect(rows.first().locator('td').first()).toHaveText('0%')

    // Every plan gets a limit, and a looser target never lowers it
    const limit = rows.first().locator('td').last()
    await expect(limit).toHaveText(/\$[\d,]+\/month/, { timeout: 20000 })
    const readLimit = async () => Number((await limit.innerText()).replace(/[^\d]/g, ''))
    const atFivePercent = await readLimit()
    await panel.getByRole('button', { name: '10%', exact: true }).click()
    expect(await readLimit()).toBeGreaterThan(atFivePercent)
    await expect(rows.last().locator('td').last()).toHaveText(/\/month/, { timeout: 20000 })

    // Charts appear only on request
    const chart = panel.getByTestId('mc-chart')
    await expect(chart).toHaveCount(0)
    await panel.getByTestId('mc-details').click()
    await expect(chart.locator('.recharts-area')).toHaveCount(2)
    await chart
      .locator('svg.recharts-surface')
      .first()
      .hover({ position: { x: 300, y: 150 } })
    await expect(chart.locator('.recharts-tooltip-wrapper')).toContainText('Total invested')
  })

  test('explains when and why a profile is ruined, and limits its loan', async ({ page }) => {
    await page.goto('/')
    // Turn on borrowing for the first default profile
    await page.evaluate(() => {
      const profiles = JSON.parse(localStorage.getItem('app_profiles') ?? '[]')
      profiles[0].config.leverage.enabled = true
      localStorage.setItem('app_profiles', JSON.stringify(profiles))
    })
    const panel = await openPanel(page)
    await panel.getByTestId('mc-start').click()

    const firstRow = panel.getByTestId('mc-table').locator('tbody tr').first()
    await expect(firstRow.locator('td').last()).toHaveText(/Borrow [\d.]+% of assets\/year/, {
      timeout: 20000,
    })

    await panel.getByTestId('mc-details').click()
    const ruin = panel.getByTestId('mc-ruin')
    await expect(ruin).toContainText('Liquidation')
    await expect(ruin.locator('.recharts-area')).toHaveCount(1)

    // The other profile does not borrow
    await panel.getByTestId('mc-plan-select').selectOption('1')
    await expect(ruin).toHaveCount(0)
    await expect(panel.getByTestId('mc-ruin-none')).toBeVisible()
  })

  test('shows one card per profile on a phone', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.addInitScript(() => localStorage.setItem('app_language', 'fr'))
    await page.goto('/')
    const panel = page.locator('#monte-carlo')
    await panel.getByTestId('mc-start').click()
    const cards = panel.getByTestId('mc-cards').locator('li')
    await expect(cards).toHaveCount(2, { timeout: 20000 })
    await expect(panel.getByTestId('mc-table')).toBeHidden()
    await expect(cards.last()).toContainText('/mois', { timeout: 20000 })
    const overflow = await panel.evaluate((element) => element.scrollWidth - element.clientWidth)
    expect(overflow).toBeLessThanOrEqual(0)
  })

  test('drops the result when the settings change', async ({ page }) => {
    const panel = await openPanel(page)
    await panel.getByTestId('mc-start').click()
    await expect(panel.getByTestId('mc-table')).toBeVisible({ timeout: 20000 })
    await panel.getByRole('button', { name: '10 years' }).click()
    await expect(panel.getByTestId('mc-table')).toHaveCount(0)
    await expect(panel.getByTestId('mc-start')).toBeVisible()
  })

  test('can be cancelled, and leaves the page responsive meanwhile', async ({ page }) => {
    // Enough profiles for the run to last while the test interacts with the page
    await page.addInitScript(() => {
      if (localStorage.getItem('app_profiles')) return
      const leverage = {
        enabled: true,
        interestRate: 5,
        qqqPledgeRatio: 0.7,
        qldPledgeRatio: 0,
        cashPledgeRatio: 0.95,
        maxLtv: 100,
        withdrawType: 'PERCENT',
        withdrawValue: 2,
        inflationRate: 0,
        interestType: 'CAPITALIZED',
        ltvBasis: 'TOTAL_ASSETS',
      }
      const profiles = Array.from({ length: 60 }, (_, i) => ({
        id: String(i),
        name: `Plan ${i}`,
        color: '#2563eb',
        strategyType: 'FLEXIBLE_1',
        config: {
          initialCapital: 1000000,
          contributionAmount: 5000,
          contributionIntervalMonths: 1,
          yearlyContributionMonth: 12,
          qqqWeight: 50,
          qldWeight: i % 50,
          contributionQqqWeight: 100,
          contributionQldWeight: 0,
          cashYieldAnnual: 2,
          leverage,
        },
      }))
      localStorage.setItem('app_profiles', JSON.stringify(profiles))
    })
    const panel = await openPanel(page)
    await panel.getByTestId('mc-start').click()
    await expect(panel.getByRole('progressbar')).toBeVisible()

    const longestGap = await page.evaluate(
      () =>
        new Promise<number>((resolve) => {
          let last = performance.now()
          let longest = 0
          let frames = 0
          const tick = (now: number) => {
            longest = Math.max(longest, now - last)
            last = now
            if (++frames < 30) requestAnimationFrame(tick)
            else resolve(longest)
          }
          requestAnimationFrame(tick)
        }),
    )
    expect(longestGap).toBeLessThan(500)

    await panel.getByRole('button', { name: 'Cancel' }).click()
    await expect(panel.getByRole('progressbar')).toHaveCount(0)
    await expect(panel.getByTestId('mc-start')).toBeVisible()
    await page.waitForTimeout(1500)
    await expect(panel.getByTestId('mc-table')).toHaveCount(0)
  })

  test('reports a blocked worker and leaves the backtest alone', async ({ page }) => {
    await page.route('**/worker-*.js', (route) => route.abort())
    const panel = await openPanel(page)
    await panel.getByTestId('mc-start').click()
    await expect(panel.getByRole('alert')).toBeVisible({ timeout: 15000 })
    await expect(panel.getByRole('button', { name: 'Retry' })).toBeVisible()
    await expect(page.locator('#portfolio-growth-chart')).toBeVisible()
  })
})
