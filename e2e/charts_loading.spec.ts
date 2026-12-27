import { test, expect } from '@playwright/test'

const CHART_LIBRARY = /recharts/

test.describe('Charts load after the text', () => {
  test('shows the figures first and keeps the layout when charts arrive', async ({ page }) => {
    let release = (): void => undefined
    const held = new Promise<void>((resolve) => (release = resolve))
    await page.route(CHART_LIBRARY, async (route) => {
      await held
      await route.continue()
    })
    await page.goto('/')

    const drawdown = page.locator('#drawdown-chart')
    const pdfButton = page.getByRole('button', { name: 'Download Professional Report' })
    await expect(page.locator('table').first()).toBeVisible()
    await expect(drawdown.getByTestId('chart-loading')).toBeVisible()
    await expect(pdfButton).toBeDisabled()
    const heightBefore = (await drawdown.boundingBox())?.height

    release()
    await expect(drawdown.locator('svg.recharts-surface').first()).toBeVisible()
    await expect(page.getByTestId('chart-loading')).toHaveCount(0)
    await expect(pdfButton).toBeEnabled()
    expect((await drawdown.boundingBox())?.height).toBe(heightBefore)
  })

  test('keeps the figures and offers a reload when charts cannot load', async ({ page }) => {
    await page.route(CHART_LIBRARY, (route) => route.abort())
    await page.goto('/')

    const error = page.locator('#drawdown-chart').getByTestId('chart-error')
    await expect(error).toBeVisible()
    await expect(page.locator('table').first()).toBeVisible()

    await page.unroute(CHART_LIBRARY)
    await error.getByRole('button').click()
    await expect(page.locator('#drawdown-chart svg.recharts-surface').first()).toBeVisible()
  })
})
