import { test, expect } from '@playwright/test'

test.describe('Self-Hosted Assets & China Network Readiness', () => {
  test('loads strictly from same-origin assets with zero external CDN requests', async ({
    page,
  }) => {
    const externalRequests: string[] = []
    const failedRequests: string[] = []
    const loadedSelfHostedFonts: string[] = []
    const pageErrors: string[] = []

    page.on('pageerror', (err) => pageErrors.push(err.message))
    page.on('request', (req) => {
      const url = new URL(req.url())
      if (url.protocol === 'http:' || url.protocol === 'https:') {
        if (url.hostname !== 'localhost' && url.hostname !== '127.0.0.1') {
          externalRequests.push(req.url())
        }
      }
    })
    page.on('requestfailed', (req) => {
      failedRequests.push(`${req.url()} (${req.failure()?.errorText || 'unknown'})`)
    })
    page.on('response', (res) => {
      if (res.status() === 200 && res.url().endsWith('.woff2')) {
        loadedSelfHostedFonts.push(res.url())
      }
    })

    await page.goto('/')
    await expect(page.locator('.recharts-surface').first()).toBeVisible({ timeout: 15000 })

    // Wait for fonts to finish loading so self-hosted woff2 responses are captured
    await page.evaluate(() => document.fonts.ready)

    const html = await page.content()
    expect(html).not.toContain('fonts.googleapis.com')
    expect(html).not.toContain('fonts.gstatic.com')
    expect(html).not.toContain('esm.sh')

    expect(externalRequests).toEqual([])
    expect(failedRequests).toEqual([])
    expect(pageErrors).toEqual([])
    expect(loadedSelfHostedFonts.length).toBeGreaterThan(0)
    // Each weight must be fetched once: the latin-ext files carry no unicode-range,
    // so importing them makes every visitor download both subsets
    expect(loadedSelfHostedFonts.filter((url) => url.includes('latin-ext'))).toEqual([])
  })

  test('serves real icon files instead of the single-page fallback', async ({ page, request }) => {
    await page.goto('/')
    const hrefs = await page
      .locator('link[rel="icon"], link[rel="apple-touch-icon"]')
      .evaluateAll((links) => links.map((link) => (link as HTMLLinkElement).href))
    expect(hrefs).toHaveLength(3)

    for (const url of [...hrefs, '/favicon.ico', '/apple-touch-icon.png']) {
      const response = await request.get(url)
      expect(response.status()).toBe(200)
      expect(response.headers()['content-type']).toMatch(/^image\//)
    }
  })

  test('serves robots.txt and a not-found page that leads home', async ({ page, request }) => {
    const robots = await request.get('/robots.txt')
    expect(robots.headers()['content-type']).toMatch(/^text\/plain/)
    expect(await robots.text()).toContain('User-agent: *')

    await page.goto('/404.html')
    await page.getByRole('link').click()
    await expect(page.locator('table').first()).toBeVisible()
  })
})
