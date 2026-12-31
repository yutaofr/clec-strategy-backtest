import { test as base, expect, type LaunchOptions } from '@playwright/test'
import { buildLadder, FUNDS, type LadderState } from '../services/ladder/ladder'

// Tests hide scroll bars by default; on most Windows computers they take up page width
const test = base.extend<object, { launchOptions: LaunchOptions }>({
  launchOptions: [
    async ({ launchOptions }, use) => {
      await use({ ...launchOptions, ignoreDefaultArgs: ['--hide-scrollbars'] })
    },
    { scope: 'worker' },
  ],
})

const closes = (market: string): Record<string, number> =>
  Object.fromEntries(FUNDS.filter((fund) => fund.market === market).map(({ code }) => [code, 2.2]))
const STATE: LadderState = {
  index: {
    date: '2026-12-24',
    peak: 31224.47,
    peakDate: '2026-10-06',
    lowestClose: 25028.98,
    lowestLow: 24910.48,
    lowestLowDate: '2026-11-20',
    recent: [{ date: '2026-12-24', close: 28003.51 }],
  },
  us: { date: '2026-12-24', closes: closes('us') },
  cn: { date: '2026-12-25', closes: closes('cn') },
  tw: { date: '2026-12-24', closes: closes('tw') },
}

for (const [width, height] of [
  [1920, 950],
  [1366, 650],
]) {
  test(`does not move sideways when the figures arrive at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    let answer = (): void => {}
    const answered = new Promise<void>((resolve) => (answer = resolve))
    await page.route('**/api/ladder.json', async (route) => {
      await answered
      await route.fulfill({
        json: { ladder: buildLadder(STATE, new Date('2026-12-26T12:00:00Z')) },
      })
    })
    await page.goto('/ladder/')
    await expect(page.getByRole('status')).toBeVisible()
    const before = await page.locator('main').boundingBox()

    answer()
    await expect(page.getByTestId('ladder-us')).toBeVisible()
    const pageWidth = await page.evaluate(() => document.documentElement.clientWidth)
    expect(pageWidth).toBeLessThan(width) // The scroll bar does take up space here
    const after = await page.locator('main').boundingBox()
    expect(after?.x).toBe(before?.x)
  })
}
