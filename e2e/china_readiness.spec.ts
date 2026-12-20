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
  })
})
