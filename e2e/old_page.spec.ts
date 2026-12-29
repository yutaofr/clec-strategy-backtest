import { test, expect, type Page } from '@playwright/test'

const ENTRY = /\/assets\/index-[\w-]+\.js/
const OLD_ENTRY = '/assets/index-previous.js'

/** Opens the page as an earlier version: another entry script, and on-demand files that are gone. */
const openOldPage = async (page: Page, missing: RegExp): Promise<{ loads: () => number }> => {
  let loads = 0
  let isOld = true
  let entry = ''
  await page.route(
    (url) => url.pathname === '/',
    async (route) => {
      const response = await route.fetch()
      const html = await response.text()
      entry = html.match(ENTRY)?.[0] ?? ''
      if (route.request().isNavigationRequest() && ++loads > 1) isOld = false
      const body = loads === 1 && route.request().isNavigationRequest()
      await route.fulfill({ response, body: body ? html.replace(entry, OLD_ENTRY) : html })
    },
  )
  await page.route(`**${OLD_ENTRY}`, async (route) => {
    const response = await route.fetch({ url: new URL(entry, page.url()).href })
    await route.fulfill({ response })
  })
  await page.route(missing, (route) =>
    isOld ? route.fulfill({ status: 404, body: 'Not found' }) : route.continue(),
  )
  await page.goto('/')
  return { loads: () => loads }
}

test.describe('A page opened before a release', () => {
  test('updates itself and carries on with the simulation', async ({ page }) => {
    const { loads } = await openOldPage(page, /\/assets\/worker-/)
    const panel = page.locator('#monte-carlo')
    await panel.getByRole('button', { name: '10 years' }).click()
    await panel.getByTestId('mc-start').click()

    await expect(panel.locator('table').first()).toBeVisible({ timeout: 45000 })
    expect(loads()).toBe(2)
    await expect(panel.getByRole('button', { name: '10 years' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await expect(panel).toBeInViewport()

    await page.reload()
    await expect(panel.getByTestId('mc-start')).toBeVisible()
  })

  test('updates itself and carries on with the PDF', async ({ page }) => {
    const { loads } = await openOldPage(page, /\/assets\/reportService-/)
    await expect(page.locator('#drawdown-chart svg.recharts-surface').first()).toBeVisible()
    const download = page.waitForEvent('download', { timeout: 45000 })
    await page.getByRole('button', { name: 'Download Professional Report' }).click()
    await download
    expect(loads()).toBe(2)
  })

  test('updates itself when the charts are gone', async ({ page }) => {
    const { loads } = await openOldPage(page, /\/assets\/recharts-/)
    await expect(page.locator('#drawdown-chart svg.recharts-surface').first()).toBeVisible()
    expect(loads()).toBe(2)
  })
})

test('says so when the PDF fails for another reason', async ({ page }) => {
  await page.route(/\/assets\/reportService-/, (route) => route.abort())
  await page.goto('/')
  await expect(page.locator('#drawdown-chart svg.recharts-surface').first()).toBeVisible()
  await page.getByRole('button', { name: 'Download Professional Report' }).click()
  await expect(page.getByTestId('pdf-note')).toContainText('could not be created')
  await expect(page.getByRole('button', { name: 'Download Professional Report' })).toBeEnabled()
})

for (const path of ['/', '/ladder/index.html']) {
  test(`fetches ${path} again when it cannot start`, async ({ page }) => {
    let failures = 0
    await page.route(/\/assets\/(index|ladder)-[\w-]+\.js/, (route) =>
      failures++ < 1 ? route.fulfill({ status: 404, body: 'Not found' }) : route.continue(),
    )
    await page.goto(path)
    await expect(page.locator('#root header')).toBeVisible({ timeout: 15000 })
  })
}

test('stops fetching the page when it still cannot start', async ({ page }) => {
  let loads = 0
  await page.clock.install()
  await page.route(
    (url) => url.pathname === '/',
    (route) => {
      loads++
      return route.continue()
    },
  )
  await page.route(/\/assets\/index-[\w-]+\.js/, (route) => route.abort())
  await page.goto('/')
  for (let i = 2; i <= 4; i++) {
    await page.clock.runFor(10_000)
    await expect.poll(() => loads).toBe(i)
    await page.waitForLoadState('load')
  }
  await page.clock.runFor(60_000)
  expect(loads).toBe(4)
})

test('opens without showing the "ready to run" card or moving the page', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 800 })
  await page.addInitScript(() => {
    const seen = { card: false, shift: 0 }
    Object.assign(window, { seen })
    new MutationObserver(() => {
      if (document.querySelector('main')?.textContent?.includes('Run Comparison')) seen.card = true
    }).observe(document, { childList: true, subtree: true })
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries())
        seen.shift += (entry as unknown as { value: number }).value
    }).observe({ type: 'layout-shift', buffered: true })
  })
  await page.goto('/')
  await expect(page.locator('#drawdown-chart svg.recharts-surface').first()).toBeVisible()
  const seen = await page.evaluate(
    () => (window as unknown as { seen: { card: boolean; shift: number } }).seen,
  )
  expect(seen.card).toBe(false)
  expect(seen.shift).toBeLessThan(0.02)
})
