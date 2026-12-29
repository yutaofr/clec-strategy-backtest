import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'

const { version } = JSON.parse(readFileSync('package.json', 'utf8'))

test('withdrawals have their own amount and yearly ones happen in January', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('app_language', 'en'))
  await page.goto('/')
  await page.locator('aside button:has(svg.lucide-pen)').first().click()

  await page.locator('#withdrawal-amount-input').fill('24000')
  await page.locator('#withdrawal-frequency-select').selectOption('12')
  await expect(page.getByText('Yearly withdrawals happen every January.')).toBeVisible()

  const saved = await page.evaluate(
    () => JSON.parse(localStorage.getItem('app_profiles') ?? '[]')[0].config,
  )
  expect(saved).toMatchObject({
    contributionAmount: 5000,
    withdrawalAmount: 24000,
    withdrawalIntervalMonths: 12,
  })
})

test('amounts and rates cannot be negative, typed or imported', async ({ page }) => {
  await page.goto('/')
  await page.locator('aside button:has(svg.lucide-pen)').first().click()
  const readConfig = () =>
    page.evaluate(() => JSON.parse(localStorage.getItem('app_profiles') ?? '[]')[0].config)

  await page.locator('#initial-capital-input').fill('-5000')
  await page.locator('#cash-yield-input').fill('-3')
  await expect.poll(readConfig).toMatchObject({ initialCapital: 0, cashYieldAnnual: 0 })

  // Ordinary amounts, typed key by key, still work
  await page.locator('#initial-capital-input').fill('')
  await page.locator('#initial-capital-input').pressSequentially('250000')
  await page.locator('#cash-yield-input').fill('')
  await page.locator('#cash-yield-input').pressSequentially('1.5')
  await expect.poll(readConfig).toMatchObject({ initialCapital: 250000, cashYieldAnnual: 1.5 })

  const [profile] = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('app_profiles') ?? '[]'),
  )
  const imported = [{ ...profile, config: { ...profile.config, initialCapital: -1 } }]
  await page.reload()
  await page.locator('input[type="file"]').setInputFiles({
    name: 'profiles.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(imported)),
  })
  await expect.poll(readConfig).toMatchObject({ initialCapital: 0, cashYieldAnnual: 1.5 })
})

test('converts a negative contribution, saved or imported, into a withdrawal', async ({ page }) => {
  await page.goto('/')
  const old = await page.evaluate(() => {
    const [profile] = JSON.parse(localStorage.getItem('app_profiles') ?? '[]')
    const { withdrawalAmount, withdrawalIntervalMonths, ...config } = profile.config
    void [withdrawalAmount, withdrawalIntervalMonths]
    const text = JSON.stringify([
      { ...profile, name: 'Old plan', config: { ...config, contributionAmount: -2000 } },
    ])
    localStorage.setItem('app_profiles', text)
    return text
  })
  const readAmounts = () =>
    page.evaluate(() => {
      const [{ config }] = JSON.parse(localStorage.getItem('app_profiles') ?? '[]')
      return [config.contributionAmount, config.withdrawalAmount]
    })

  await page.reload()
  await expect(page.getByText('Old plan').first()).toBeVisible()
  await expect.poll(readAmounts).toEqual([0, 2000])
  expect(await page.evaluate(() => localStorage.getItem('app_profiles_before_1.7'))).toBe(old)

  await page.locator('input[type="file"]').setInputFiles({
    name: 'profiles.json',
    mimeType: 'application/json',
    buffer: Buffer.from(old.replace('-2000', '-3000')),
  })
  await expect.poll(readAmounts).toEqual([0, 3000])
})

for (const [device, width] of [
  ['desktop', 1280],
  ['phone', 390],
] as const) {
  test(`the version number opens the release notes on a ${device}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 })
    await page.addInitScript(() => localStorage.setItem('app_language', 'zh-CN'))
    await page.goto('/')
    const dialog = page.getByRole('dialog', { name: '更新内容' })
    await expect(dialog).toHaveCount(0)

    if (device === 'phone') await page.locator('header button').first().click()
    const versionButton = page.getByRole('button', { name: `v${version}` })
    await versionButton.click()
    await expect(dialog.getByRole('heading', { name: version })).toBeVisible()
    await expect(dialog).toContainText('提款统一先用现金')

    await expect(dialog).toBeFocused()
    for (const key of ['Shift+Tab', 'Tab', 'Tab', 'Tab', 'Tab']) {
      await page.keyboard.press(key)
      await expect(dialog.locator(':focus')).toHaveCount(1)
    }

    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect(versionButton).toBeFocused()
  })
}
