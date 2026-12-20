import { test, expect } from '@playwright/test'

test.describe('Browser Locale Auto-Detection', () => {
  const localeCases = [
    { locale: 'zh-TW', expectedTitle: 'QQQ 回測工具' },
    { locale: 'zh-HK', expectedTitle: 'QQQ 回測工具' },
    { locale: 'zh-Hant-TW', expectedTitle: 'QQQ 回測工具' },
    { locale: 'zh-CN', expectedTitle: 'QQQ 回测工具' },
    { locale: 'zh-SG', expectedTitle: 'QQQ 回测工具' },
    { locale: 'fr-FR', expectedTitle: 'Backtesteur QQQ' },
    { locale: 'ja-JP', expectedTitle: 'QQQ Backtester' },
  ]

  for (const { locale, expectedTitle } of localeCases) {
    test(`defaults to matching language for browser locale ${locale}`, async ({ browser }) => {
      const context = await browser.newContext({ locale })
      const page = await context.newPage()
      await page.goto('/')
      await expect(page.locator('h1').last()).toContainText(expectedTitle)
      await expect(page.locator('html')).toHaveAttribute(
        'lang',
        locale.startsWith('zh-TW') || locale.startsWith('zh-HK') || locale.startsWith('zh-Hant')
          ? 'zh-TW'
          : locale.startsWith('zh-CN') || locale.startsWith('zh-SG')
            ? 'zh-CN'
            : locale.startsWith('fr')
              ? 'fr'
              : 'en',
      )
      await context.close()
    })
  }

  test('prioritizes saved localStorage app_language over browser locale', async ({ browser }) => {
    const context = await browser.newContext({ locale: 'zh-TW' })
    const page = await context.newPage()
    await page.addInitScript(() => {
      window.localStorage.setItem('app_language', 'fr')
    })
    await page.goto('/')
    await expect(page.locator('h1').last()).toContainText('Backtesteur QQQ')
    await context.close()
  })
})

test.describe('iOS Mobile Safari (390px) & zh-TW Ergonomics', () => {
  test('renders zh-TW at 390px with zero overflow, >=16px inputs, and scroll lock', async ({
    browser,
  }) => {
    const context = await browser.newContext({
      locale: 'zh-TW',
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    })
    const page = await context.newPage()
    await page.goto('/')

    await expect(page.locator('h1').last()).toContainText('QQQ 回測工具')
    await expect(page.getByTestId('solvency-banner')).toBeVisible({ timeout: 15000 })
    await expect(page.locator('.recharts-surface').first()).toBeVisible({ timeout: 15000 })

    // Verify no horizontal overflow on main dashboard
    const dashboardLayout = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
      headerHeight: document.querySelector('header')?.getBoundingClientRect().height || 0,
      bodyPosition: document.body.style.position,
    }))
    expect(dashboardLayout.scrollWidth).toBeLessThanOrEqual(dashboardLayout.clientWidth)
    expect(dashboardLayout.headerHeight).toBeLessThanOrEqual(64)
    expect(dashboardLayout.bodyPosition).toBe('')

    await page.screenshot({ path: 'playwright-report/mobile-zh-tw-dashboard.png' })

    // Open mobile drawer and wait for slide-in transition to settle at x=0
    await page.locator('header button').first().click()
    await expect(page.getByRole('button', { name: '執行對比' })).toBeVisible()
    await expect
      .poll(async () => {
        const box = await page.locator('aside').boundingBox()
        return box ? Math.abs(box.x) : 999
      })
      .toBeLessThan(1)

    const drawerAudit = await page.evaluate(() => {
      const inputs = Array.from(document.querySelectorAll('aside input, aside select')).filter(
        (el) => {
          const input = el as HTMLInputElement
          const style = window.getComputedStyle(el)
          const rect = el.getBoundingClientRect()
          if (style.display === 'none' || style.visibility === 'hidden' || rect.width === 0) {
            return false
          }
          if (el.tagName === 'INPUT') {
            return !['checkbox', 'radio', 'range', 'file', 'hidden'].includes(input.type)
          }
          return true
        },
      )

      return {
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
        bodyPosition: document.body.style.position,
        bodyOverflow: document.body.style.overflow,
        controls: inputs.map((el) => ({
          tag: el.tagName,
          type: (el as HTMLInputElement).type || '',
          fontSize: parseFloat(window.getComputedStyle(el).fontSize),
          rightOverflow: el.getBoundingClientRect().right > window.innerWidth + 1,
        })),
      }
    })

    expect(drawerAudit.scrollWidth).toBeLessThanOrEqual(drawerAudit.clientWidth)
    expect(drawerAudit.bodyPosition).toBe('fixed')
    expect(drawerAudit.bodyOverflow).toBe('hidden')
    expect(drawerAudit.controls.length).toBeGreaterThanOrEqual(2)
    for (const control of drawerAudit.controls) {
      expect(control.fontSize).toBeGreaterThanOrEqual(16)
      expect(control.rightOverflow).toBe(false)
    }

    await page.screenshot({ path: 'playwright-report/mobile-zh-tw-drawer.png' })

    // Verify nested scroll lock: open Financial Report Modal from inside mobile drawer
    await page.getByTitle('查看明細').first().click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await expect(page.getByText('詳細財務報告')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).not.toBeVisible()
    // Drawer is still open, so body scroll lock must remain active
    expect(await page.evaluate(() => document.body.style.position)).toBe('fixed')

    // Open Profile Editor and expand Asset Pledge (leverage) to audit every form control
    await page.getByTestId('profile-card').first().click()
    await expect(page.getByText('編輯方案')).toBeVisible()
    const leverageCheck = page.locator('aside input[type="checkbox"]').first()
    if (!(await leverageCheck.isChecked())) {
      await leverageCheck.check({ force: true })
    }
    await expect(page.getByText('清算線 LTV %')).toBeVisible()

    const editorAudit = await page.evaluate(() => {
      const inputs = Array.from(document.querySelectorAll('aside input, aside select')).filter(
        (el) => {
          const input = el as HTMLInputElement
          const style = window.getComputedStyle(el)
          const rect = el.getBoundingClientRect()
          if (style.display === 'none' || style.visibility === 'hidden' || rect.width === 0) {
            return false
          }
          if (el.tagName === 'INPUT') {
            return !['checkbox', 'radio', 'range', 'file', 'hidden'].includes(input.type)
          }
          return true
        },
      )

      return {
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
        controls: inputs.map((el) => ({
          tag: el.tagName,
          type: (el as HTMLInputElement).type || '',
          fontSize: parseFloat(window.getComputedStyle(el).fontSize),
          rightOverflow: el.getBoundingClientRect().right > window.innerWidth + 1,
        })),
      }
    })

    expect(editorAudit.scrollWidth).toBeLessThanOrEqual(editorAudit.clientWidth)
    expect(editorAudit.controls.length).toBeGreaterThanOrEqual(10)
    for (const control of editorAudit.controls) {
      expect(control.fontSize).toBeGreaterThanOrEqual(16)
      expect(control.rightOverflow).toBe(false)
    }

    // Scroll to bottom of leverage section to visually inspect cash-out select + warning text
    await page.getByText('年度提取現金').scrollIntoViewIfNeeded()
    await page.screenshot({ path: 'playwright-report/mobile-zh-tw-editor-leverage.png' })

    // Saving modified profile runs simulation and auto-closes mobile drawer, releasing scroll lock
    await page.getByRole('button', { name: '完成' }).click()
    await expect(page.getByText('正在計算中...')).not.toBeVisible({ timeout: 15000 })
    await expect.poll(async () => page.evaluate(() => document.body.style.position)).toBe('')

    // Re-open drawer and close manually with the close button, verifying scroll lock toggles cleanly
    await page.locator('header button').first().click()
    await expect
      .poll(async () => {
        const box = await page.locator('aside').boundingBox()
        return box ? Math.abs(box.x) : 999
      })
      .toBeLessThan(1)
    expect(await page.evaluate(() => document.body.style.position)).toBe('fixed')
    await page.locator('aside button[aria-label="關閉"]').click()
    await expect.poll(async () => page.evaluate(() => document.body.style.position)).toBe('')

    // Open Math Models modal and verify zero overflow + scroll lock
    await page.getByRole('button', { name: '績效指標數學模型' }).first().click()
    await expect(page.getByRole('dialog')).toBeVisible()
    const modalAudit = await page.evaluate(() => ({
      bodyPosition: document.body.style.position,
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }))
    expect(modalAudit.bodyPosition).toBe('fixed')
    expect(modalAudit.scrollWidth).toBeLessThanOrEqual(modalAudit.clientWidth)
    await page.screenshot({ path: 'playwright-report/mobile-zh-tw-math-modal.png' })
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).not.toBeVisible()
    expect(await page.evaluate(() => document.body.style.position)).toBe('')

    await context.close()
  })
})

test.describe('Social Sharing Metadata (Open Graph / Twitter Card)', () => {
  test('exposes complete OG and Twitter metadata and serves og-image.png', async ({
    page,
    request,
  }) => {
    await page.goto('/')

    const meta = await page.evaluate(() => {
      const read = (selector: string) =>
        document.querySelector(selector)?.getAttribute('content') || ''
      return {
        ogType: read('meta[property="og:type"]'),
        ogSiteName: read('meta[property="og:site_name"]'),
        ogTitle: read('meta[property="og:title"]'),
        ogDescription: read('meta[property="og:description"]'),
        ogUrl: read('meta[property="og:url"]'),
        ogImage: read('meta[property="og:image"]'),
        twitterCard: read('meta[name="twitter:card"]'),
        twitterTitle: read('meta[name="twitter:title"]'),
        twitterDescription: read('meta[name="twitter:description"]'),
        twitterImage: read('meta[name="twitter:image"]'),
      }
    })

    expect(meta.ogType).toBe('website')
    expect(meta.ogSiteName).toBe('CLEC Strategy Backtest')
    expect(meta.ogTitle.length).toBeGreaterThan(5)
    expect(meta.ogDescription.length).toBeGreaterThan(20)
    expect(meta.ogUrl).toContain('https://clec-strategy-backtest.vercel.app')
    expect(meta.ogImage).toBe('https://clec-strategy-backtest.vercel.app/og-image.png')
    expect(meta.twitterCard).toBe('summary_large_image')
    expect(meta.twitterTitle).toBe(meta.ogTitle)
    expect(meta.twitterDescription).toBe(meta.ogDescription)
    expect(meta.twitterImage).toBe(meta.ogImage)

    const imgResponse = await request.get('/og-image.png')
    expect(imgResponse.status()).toBe(200)
    expect(imgResponse.headers()['content-type']).toContain('image/png')
  })
})

test.describe('Returning User Persistence & Legacy Profile Compatibility', () => {
  test('preserves existing localStorage profiles, custom window, and preferences across reloads', async ({
    browser,
  }) => {
    const legacyProfiles = [
      {
        id: 'legacy-dca-1',
        name: 'Legacy DCA Plan',
        color: '#059669',
        strategyType: 'DCA',
        config: {
          initialCapital: 250000,
          contributionAmount: 2000,
          contributionIntervalMonths: 1,
          qqqWeight: 60,
          qldWeight: 20,
          contributionQqqWeight: 70,
          contributionQldWeight: 30,
          cashYieldAnnual: 3.5,
          leverage: {
            enabled: false,
            interestRate: 4.5,
            qqqPledgeRatio: 0.7,
            qldPledgeRatio: 0,
            cashPledgeRatio: 0.95,
            maxLtv: 60,
            withdrawType: 'PERCENT',
            withdrawValue: 0,
            inflationRate: 0,
          },
        },
      },
      {
        id: 'custom-pledge-2',
        name: 'My Taiwan Pledge Strategy',
        color: '#7c3aed',
        strategyType: 'FLEXIBLE_1',
        config: {
          initialCapital: 1200000,
          contributionAmount: 3000,
          contributionIntervalMonths: 3,
          yearlyContributionMonth: 12,
          qqqWeight: 40,
          qldWeight: 40,
          contributionQqqWeight: 50,
          contributionQldWeight: 50,
          cashYieldAnnual: 2.5,
          leverage: {
            enabled: true,
            interestRate: 5.2,
            qqqPledgeRatio: 0.7,
            qldPledgeRatio: 0.0,
            cashPledgeRatio: 0.95,
            maxLtv: 65,
            withdrawType: 'PERCENT',
            withdrawValue: 2.5,
            inflationRate: 2.0,
            interestType: 'CAPITALIZED',
            ltvBasis: 'TOTAL_ASSETS',
          },
          annualExpenseAmount: 36000,
          cashCoverageYears: 12,
        },
      },
    ]

    const context = await browser.newContext({ locale: 'zh-TW' })
    const page = await context.newPage()
    const pageErrors: string[] = []
    page.on('pageerror', (err) => pageErrors.push(err.message))

    // Seed pre-existing v1.4.2 user localStorage state on first visit only
    await page.goto('/')
    await page.evaluate((profiles) => {
      window.localStorage.setItem('app_profiles', JSON.stringify(profiles))
      window.localStorage.setItem('app_show_benchmark', 'true')
      window.localStorage.setItem('app_backtest_start_month', '2015-01')
      window.localStorage.setItem('app_backtest_end_month', '2024-12')
      window.localStorage.setItem('app_backtest_window_custom', 'true')
      window.localStorage.setItem('app_language', 'zh-CN')
      window.localStorage.setItem('app_version', '1.4.2')
    }, legacyProfiles)

    // Reload to simulate returning user arriving on the updated app
    await page.reload()

    // Saved language (zh-CN) must take priority over browser locale (zh-TW)
    await expect(page.locator('h1').last()).toContainText('QQQ 回测工具')
    await expect(page.getByTestId('solvency-banner')).toBeVisible({ timeout: 15000 })
    await expect(page.locator('.recharts-surface').first()).toBeVisible({ timeout: 15000 })

    // Verify both returning profiles rendered and were not replaced by defaults
    await expect(page.getByText('Legacy DCA Plan').first()).toBeVisible()
    await expect(page.getByText('My Taiwan Pledge Strategy').first()).toBeVisible()
    await expect(page.getByText('2015-01 - 2024-12').first()).toBeVisible()

    // Reload a second time and audit raw localStorage integrity
    await page.reload()
    await expect(page.getByTestId('solvency-banner')).toBeVisible({ timeout: 15000 })

    const persisted = await page.evaluate(() => ({
      profiles: JSON.parse(window.localStorage.getItem('app_profiles') || '[]'),
      showBenchmark: window.localStorage.getItem('app_show_benchmark'),
      startMonth: window.localStorage.getItem('app_backtest_start_month'),
      endMonth: window.localStorage.getItem('app_backtest_end_month'),
      isCustom: window.localStorage.getItem('app_backtest_window_custom'),
      language: window.localStorage.getItem('app_language'),
    }))

    expect(persisted.profiles).toEqual(legacyProfiles)
    expect(persisted.showBenchmark).toBe('true')
    expect(persisted.startMonth).toBe('2015-01')
    expect(persisted.endMonth).toBe('2024-12')
    expect(persisted.isCustom).toBe('true')
    expect(persisted.language).toBe('zh-CN')
    expect(pageErrors).toEqual([])

    await context.close()
  })
})
