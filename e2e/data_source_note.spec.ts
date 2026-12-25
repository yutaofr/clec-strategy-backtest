import { test, expect } from '@playwright/test'

const NOTES = [
  {
    language: 'EN',
    text: 'QLD data from March 2000 to June 2006 is a simulated backfill at 2x QQQ.',
  },
  { language: 'FR', text: 'De mars 2000 à juin 2006, les données QLD sont simulées' },
  { language: '简', text: 'QLD 在 2000 年 3 月至 2006 年 6 月的数据为 QQQ 2 倍模拟回填' },
  { language: '繁', text: 'QLD 在 2000 年 3 月至 2006 年 6 月的資料為 QQQ 2 倍模擬回填' },
]

test('results disclose which QLD months are simulated in every language', async ({ page }) => {
  await page.goto('/')
  for (const { language, text } of NOTES) {
    await page.locator(`button:has-text("${language}")`).last().click()
    await expect(page.getByText(text)).toBeVisible()
  }
})
