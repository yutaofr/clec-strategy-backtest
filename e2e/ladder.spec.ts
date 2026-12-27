import { test, expect, type Page } from '@playwright/test'
import { buildLadder, FUNDS, type LadderState } from '../services/ladder/ladder'

const NOW = new Date('2026-12-26T12:00:00Z')
const closes = (market: string): Record<string, number> =>
  Object.fromEntries(
    FUNDS.filter((fund) => fund.market === market).map((fund, i) => [fund.code, 2.249 + i / 100]),
  )
const STATE: LadderState = {
  index: {
    date: '2026-12-24',
    peak: 31224.47,
    peakDate: '2026-10-06',
    lowestClose: 25028.98,
    lowestLow: 24910.48,
    lowestLowDate: '2026-11-20',
    recent: [
      { date: '2026-12-23', close: 27865.04 },
      { date: '2026-12-24', close: 28003.51 },
    ],
  },
  us: { date: '2026-12-24', closes: { QQQ: 680.84, QLD: 77.81 } },
  cn: { date: '2026-12-25', closes: closes('cn') },
  tw: { date: '2026-12-24', closes: closes('tw') },
}

const open = async (page: Page, state: LadderState, language = 'EN'): Promise<void> => {
  const ladder = buildLadder(state, NOW)
  await page.route('**/api/ladder.json', (route) => route.fulfill({ json: { ladder } }))
  await page.goto('/ladder/')
  await page.getByRole('button', { name: language, exact: true }).click()
}

test('shows the drawdown and every market on a computer', async ({ page }) => {
  await open(page, STATE)
  await expect(page.getByText('-10.3%')).toBeVisible()
  await expect(page.getByText('31,224.47 points')).toBeVisible()
  const next = page.getByTestId('ladder-us').getByRole('row', { name: /^25%/ })
  await expect(next).toContainText('569.36')
  await expect(next).toContainText('52.33')
  await expect(next).toContainText('Next')
  await expect(page.getByTestId('ladder-tw')).toBeVisible()

  const qdii = page.getByTestId('ladder-cn')
  await expect(qdii.getByRole('row')).toHaveCount(13)
  await expect(qdii.getByRole('row', { name: /513100/ })).toContainText('1.881')
  await expect(qdii.getByRole('status')).toContainText('lower price limit')
  await qdii.getByRole('button', { name: /^10%/ }).click()
  await expect(qdii.getByRole('row', { name: /513100/ })).toContainText('2.257')
  await expect(qdii.getByRole('status')).toBeEmpty()
})

test('never shows the latest index level or market prices', async ({ page }) => {
  await open(page, STATE)
  await expect(page.getByTestId('ladder-us')).toBeVisible()
  const html = await page.content()
  for (const price of ['28003', '28,003', '680.84', '77.81', '2.249']) {
    expect(html).not.toContain(price)
  }
})

for (const width of [360, 390]) {
  test(`fits a ${width}px phone in every language and remembers the market`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    await open(page, STATE)
    for (const language of ['EN', 'FR', '简', '繁']) {
      await page.getByRole('button', { name: language, exact: true }).click()
      for (const [i, market] of ['us', 'cn', 'tw'].entries()) {
        await page.locator('main [role="group"]').first().getByRole('button').nth(i).click()
        await expect(page.getByTestId(`ladder-${market}`)).toBeVisible()
        const card = page.getByTestId(`ladder-${market}`)
        const overflow = await card.evaluate((element) =>
          Math.max(
            document.documentElement.scrollWidth - document.documentElement.clientWidth,
            (element.querySelector('table')?.offsetWidth ?? 0) -
              (element.clientWidth - 2 * parseFloat(getComputedStyle(element).paddingLeft)),
          ),
        )
        expect(overflow, `${language} ${market}`).toBeLessThanOrEqual(0)
      }
    }
    await page.reload()
    await expect(page.getByTestId('ladder-tw')).toBeVisible()
    await expect(page.getByTestId('ladder-us')).toBeHidden()
  })
}

test('hides one market’s prices when its latest close is missing', async ({ page }) => {
  await open(page, { ...STATE, cn: { date: '2026-12-24', closes: closes('cn') } })
  await expect(page.getByTestId('ladder-cn')).toContainText('not in yet')
  await expect(page.getByTestId('ladder-cn').getByRole('table')).toHaveCount(0)
  await expect(page.getByTestId('ladder-us').getByRole('table')).toBeVisible()
})

test('says so when there is nothing current, and tries again on request', async ({ page }) => {
  await open(page, {})
  await expect(page.getByText('not in yet')).toBeVisible()
  await page.unroute('**/api/ladder.json')
  const ladder = buildLadder(STATE, NOW)
  await page.route('**/api/ladder.json', (route) => route.fulfill({ json: { ladder } }))
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByText('-10.3%')).toBeVisible()
})

test('links to the backtest and back without loading its chart code', async ({ page }) => {
  const scripts: string[] = []
  page.on('request', (request) => {
    if (request.url().endsWith('.js')) scripts.push(request.url())
  })
  await open(page, STATE)
  await expect(page.getByTestId('ladder-us')).toBeVisible()
  expect(scripts.filter((url) => /recharts|reportService/.test(url))).toEqual([])

  await page.getByRole('link', { name: 'Backtest', exact: true }).click()
  await expect(page.getByTestId('solvency-banner')).toBeVisible({ timeout: 15000 })
  await page.getByRole('link', { name: 'Nasdaq-100 drawdown levels' }).click()
  await expect(page.getByTestId('ladder-us')).toBeVisible()
})

test('asks again when the first request gets lost', async ({ page }) => {
  const ladder = buildLadder(STATE, NOW)
  let requests = 0
  await page.route('**/api/ladder.json', async (route) => {
    requests += 1
    if (requests > 1) await route.fulfill({ json: { ladder } }) // The first one never gets an answer
  })
  await page.goto('/ladder/')
  await expect(page.getByText('-10.3%')).toBeVisible({ timeout: 9_000 })
  await page.waitForTimeout(7_000)
  expect(requests).toBe(2)
})

test('requests the figures once when the network is fine', async ({ page }) => {
  let requests = 0
  await page.route('**/api/ladder.json', async (route) => {
    requests += 1
    const headers = { 'Cache-Control': 'public, max-age=60' }
    await route.fulfill({ json: { ladder: buildLadder(STATE, NOW) }, headers })
  })
  await page.goto('/ladder/')
  await expect(page.getByText('-10.3%')).toBeVisible()
  await page.waitForTimeout(5_000)
  expect(requests).toBe(1)
})
