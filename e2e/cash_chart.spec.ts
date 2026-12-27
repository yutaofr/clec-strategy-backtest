import { expect, test } from '@playwright/test'

test('the cash chart keeps stocks above 0% and draws the loan', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('app_language', 'en'))
  await page.goto('/')
  await page.evaluate(() => {
    const [profile] = JSON.parse(localStorage.getItem('app_profiles') ?? '[]')
    const config = {
      ...profile.config,
      contributionAmount: 0,
      qqqWeight: 40,
      qldWeight: 30,
      cashYieldAnnual: 1.5,
    }
    const leverage = {
      ...config.leverage,
      enabled: true,
      withdrawType: 'FIXED',
      withdrawValue: 20000,
    }
    const plan = { ...profile, strategyType: 'SMART' }
    localStorage.setItem(
      'app_profiles',
      JSON.stringify([
        { ...plan, id: 'loan', name: 'Loan', config: { ...config, leverage } },
        { ...plan, id: 'plain', name: 'No loan', config },
      ]),
    )
  })
  await page.reload()

  const section = page.locator('section', { hasText: 'Stocks and cash as a share' })
  await section.scrollIntoViewIfNeeded()
  const charts = section.locator('.recharts-wrapper')
  await expect(charts).toHaveCount(2)
  await expect(charts.first().locator('.recharts-line')).toHaveCount(2)
  await expect(charts.last().locator('.recharts-line')).toHaveCount(1)
  await expect(charts.first().locator('.recharts-yAxis').first()).toContainText('100%')
  await expect(charts.first().locator('.recharts-yAxis').first()).not.toContainText('-')

  await charts.first().hover()
  await expect(charts.first().locator('.recharts-tooltip-wrapper')).toContainText('Loan Amount')
})
