import { test, expect } from '@playwright/test'

test('the settings panel never covers the results on a first phone visit', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.addInitScript(() => {
    const seen: number[] = []
    Object.assign(window, { panelPositions: seen })
    const record = (): void => {
      const panel = document.querySelector('aside')
      if (panel) seen.push(panel.getBoundingClientRect().right)
      requestAnimationFrame(record)
    }
    requestAnimationFrame(record)
  })
  await page.goto('/')
  await expect(page.locator('table').first()).toBeVisible()

  const positions = await page.evaluate(
    () => (window as unknown as { panelPositions: number[] }).panelPositions,
  )
  expect(positions.length).toBeGreaterThan(0)
  expect(Math.max(...positions)).toBeLessThanOrEqual(0)
})

test('moving an allocation slider does not redraw the results', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('svg.recharts-surface').first()).toBeVisible()
  await page.locator('aside button:has(svg.lucide-pen)').first().click()
  const slider = page.locator('input[type="range"]').first()
  const before = Number(await slider.inputValue())

  await page.evaluate(() => {
    const counter = { changes: 0 }
    Object.assign(window, { redraws: counter })
    const dashboard = document.querySelector('#drawdown-chart')?.parentElement
    if (!dashboard) throw new Error('No results on the page')
    new MutationObserver((list) => (counter.changes += list.length)).observe(dashboard, {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true,
    })
  })
  await slider.focus()
  await page.keyboard.press('ArrowRight')

  await expect(slider).toHaveValue(String(before + 1))
  expect(
    await page.evaluate(() => (window as unknown as { redraws: { changes: number } }).redraws),
  ).toEqual({ changes: 0 })
})
