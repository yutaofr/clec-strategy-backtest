import { test, expect } from '@playwright/test'

test.describe('Benchmark Integration', () => {
  test('should include QQQ and QLD benchmarks in results', async ({ page }) => {
    await page.goto('/')

    // Switch to English for consistent text assertions if needed
    await page.locator('button:has-text("EN")').last().click()

    // Ensure we are in Backtest view
    const backtestBtn = page.getByRole('button', { name: 'Backtest' })
    if (await backtestBtn.isVisible()) {
      await backtestBtn.click()
    }

    // Enable Benchmarks explicitly
    const benchmarkToggle = page.getByText('Show Benchmarks (QQQ & QLD)')
    await benchmarkToggle.scrollIntoViewIfNeeded()
    await benchmarkToggle.click()

    // Run Simulation (using a more specific locator and ensuring it's in view)
    const runBtn = page.getByRole('button', { name: 'Run Comparison' })
    await runBtn.scrollIntoViewIfNeeded()
    await runBtn.click()

    // Wait for results
    await expect(page.locator('.recharts-surface').first()).toBeVisible({ timeout: 15000 })

    // Check for Benchmark Names in the UI (Legend or Cards)
    await expect(page.getByText('Benchmark: QQQ').first()).toBeVisible()
    await expect(page.getByText('Benchmark: QLD').first()).toBeVisible()
  })

  test('says when withdrawals use up a benchmark and keeps its own return', async ({ page }) => {
    await page.addInitScript(() => {
      const leverage = {
        enabled: false,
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
      const config = {
        initialCapital: 1000000,
        contributionAmount: -2000,
        contributionIntervalMonths: 1,
        yearlyContributionMonth: 12,
        qqqWeight: 40,
        qldWeight: 30,
        contributionQqqWeight: 0,
        contributionQldWeight: 0,
        cashYieldAnnual: 2,
        annualExpenseAmount: 30000,
        cashCoverageYears: 15,
        leverage,
      }
      const profile = {
        id: '1',
        name: 'Plan',
        color: '#2563eb',
        strategyType: 'FLEXIBLE_1',
        config,
      }
      window.localStorage.setItem('app_language', 'en')
      window.localStorage.setItem('app_show_benchmark', 'true')
      window.localStorage.setItem('app_backtest_start_month', '2000-03')
      window.localStorage.setItem('app_backtest_end_month', '2026-11')
      window.localStorage.setItem('app_backtest_window_custom', 'true')
      window.localStorage.setItem('app_profiles', JSON.stringify([profile]))
    })
    await page.goto('/')

    const note = page.getByTestId('benchmark-depletion')
    await expect(note).toContainText('All in QQQ: used up in March 2023', { timeout: 15000 })
    await expect(note).toContainText('All in QLD: used up in April 2004')

    const banner = page.getByTestId('solvency-banner')
    await expect(banner).toContainText('1/1 Survived / 0 Liquidated')
    await expect(banner).not.toContainText('Benchmark')

    const row = page.getByRole('row', { name: /Benchmark: QQQ/ })
    await expect(row).toContainText('Used up 2023-03')
    await expect(row).toContainText('6.96%')
    await expect(row).not.toContainText('-100.00%')
    await expect(page.getByTestId('rr-benchmark')).toHaveCount(2)
  })
})
