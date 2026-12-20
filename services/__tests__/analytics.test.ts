import { describe, it, expect, vi, afterEach } from 'vitest'
import {
  DEFAULT_CLOUDFLARE_BEACON_URL,
  resolveAnalyticsProvider,
  resolveCloudflareBeaconUrl,
  shouldRenderVercelAnalytics,
  sanitizeAnalyticsProps,
  createVercelAdapter,
  createUmamiAdapter,
  createPostHogAdapter,
  initAnalytics,
  setAnalyticsAdapter,
  getActiveAnalyticsProvider,
  trackEvent,
} from '../analytics'

describe('analytics abstraction', () => {
  afterEach(() => {
    setAnalyticsAdapter(null)
  })

  it('resolves supported providers and defaults unknown values to none', () => {
    expect(resolveAnalyticsProvider(undefined)).toBe('none')
    expect(resolveAnalyticsProvider('')).toBe('none')
    expect(resolveAnalyticsProvider('unknown')).toBe('none')
    expect(resolveAnalyticsProvider('none')).toBe('none')
    expect(resolveAnalyticsProvider('vercel')).toBe('vercel')
    expect(resolveAnalyticsProvider('  CloudFlare ')).toBe('cloudflare')
    expect(resolveAnalyticsProvider('  UMAMI ')).toBe('umami')
    expect(resolveAnalyticsProvider('PostHog')).toBe('posthog')
  })

  it('sanitizes props to finite primitives and drops null/undefined', () => {
    expect(sanitizeAnalyticsProps(undefined)).toBeUndefined()
    expect(
      sanitizeAnalyticsProps({
        a: 'SMART',
        b: true,
        c: 42,
        d: null,
        e: undefined,
        f: Number.NaN,
        g: Number.POSITIVE_INFINITY,
      }),
    ).toEqual({
      a: 'SMART',
      b: true,
      c: 42,
    })
    expect(sanitizeAnalyticsProps({ onlyNull: null, missing: undefined })).toBeUndefined()
  })

  it('defaults to noop adapter and never throws', () => {
    initAnalytics({ provider: 'none' })
    expect(getActiveAnalyticsProvider()).toBe('none')
    expect(() => trackEvent('leverage_toggled', { enabled: true })).not.toThrow()
  })

  it('forwards events to injected vercel track function', () => {
    const trackFn = vi.fn()
    setAnalyticsAdapter(createVercelAdapter(trackFn))
    expect(getActiveAnalyticsProvider()).toBe('vercel')

    trackEvent('strategy_changed', {
      fromStrategy: 'NO_REBALANCE',
      toStrategy: 'SMART',
    })

    expect(trackFn).toHaveBeenCalledTimes(1)
    expect(trackFn).toHaveBeenCalledWith('strategy_changed', {
      fromStrategy: 'NO_REBALANCE',
      toStrategy: 'SMART',
    })
  })

  it('forwards events to window.umami.track safely', () => {
    const umamiTrack = vi.fn()
    const mockWindow = { umami: { track: umamiTrack } } as unknown as Window
    setAnalyticsAdapter(createUmamiAdapter(mockWindow))

    trackEvent('pdf_export_completed', { profileCount: 3 })
    expect(umamiTrack).toHaveBeenCalledWith('pdf_export_completed', { profileCount: 3 })

    // Missing global should be a safe noop
    setAnalyticsAdapter(createUmamiAdapter({} as unknown as Window))
    expect(() => trackEvent('pdf_export_failed', { profileCount: 2 })).not.toThrow()
  })

  it('forwards events to window.posthog.capture safely', () => {
    const capture = vi.fn()
    const mockWindow = { posthog: { capture } } as unknown as Window
    setAnalyticsAdapter(createPostHogAdapter(mockWindow))

    trackEvent('leverage_toggled', { enabled: false })
    expect(capture).toHaveBeenCalledWith('leverage_toggled', { enabled: false })

    setAnalyticsAdapter(createPostHogAdapter({} as unknown as Window))
    expect(() => trackEvent('math_modal_opened')).not.toThrow()
  })

  it('renders Vercel Analytics component only on Vercel deploys or explicit vercel provider', () => {
    expect(shouldRenderVercelAnalytics(undefined, false)).toBe(false)
    expect(shouldRenderVercelAnalytics('', false)).toBe(false)
    expect(shouldRenderVercelAnalytics(undefined, true)).toBe(true)
    expect(shouldRenderVercelAnalytics('none', true)).toBe(false)
    expect(shouldRenderVercelAnalytics('cloudflare', true)).toBe(false)
    expect(shouldRenderVercelAnalytics('umami', true)).toBe(false)
    expect(shouldRenderVercelAnalytics('vercel', false)).toBe(true)
    expect(shouldRenderVercelAnalytics('  VERCEL ', false)).toBe(true)
  })

  it('validates Cloudflare beacon URLs and safely falls back on unsafe schemes', () => {
    expect(resolveCloudflareBeaconUrl()).toBe(DEFAULT_CLOUDFLARE_BEACON_URL)
    expect(resolveCloudflareBeaconUrl('')).toBe(DEFAULT_CLOUDFLARE_BEACON_URL)
    expect(resolveCloudflareBeaconUrl('/cdn-cgi/beacon.min.js')).toBe('/cdn-cgi/beacon.min.js')
    expect(resolveCloudflareBeaconUrl('https://analytics.clec-backtest.org/beacon.min.js')).toBe(
      'https://analytics.clec-backtest.org/beacon.min.js',
    )
    expect(resolveCloudflareBeaconUrl('javascript:alert(1)')).toBe(DEFAULT_CLOUDFLARE_BEACON_URL)
  })

  it('injects Cloudflare Web Analytics beacon once with defer/async and never throws', () => {
    const appended: Array<{
      defer: boolean
      async: boolean
      src: string
      attrs: Record<string, string>
    }> = []
    const originalDocument = (globalThis as { document?: unknown }).document
    const mockDocument = {
      querySelector: vi.fn(() => (appended.length > 0 ? appended[0] : null)),
      createElement: vi.fn(() => {
        const node = {
          defer: false,
          async: false,
          src: '',
          attrs: {} as Record<string, string>,
          setAttribute(key: string, value: string) {
            node.attrs[key] = value
          },
        }
        return node
      }),
      body: {
        appendChild: vi.fn((node) => {
          appended.push(node)
        }),
      },
    }

    ;(globalThis as { document?: unknown }).document = mockDocument
    try {
      const adapter = initAnalytics({
        provider: 'cloudflare',
        cloudflareToken: 'cf-token-abc123',
      })
      expect(adapter.provider).toBe('cloudflare')
      expect(getActiveAnalyticsProvider()).toBe('cloudflare')
      expect(appended).toHaveLength(1)
      expect(appended[0].defer).toBe(true)
      expect(appended[0].async).toBe(true)
      expect(appended[0].src).toBe(DEFAULT_CLOUDFLARE_BEACON_URL)
      expect(appended[0].attrs['data-cf-beacon']).toBe('{"token":"cf-token-abc123"}')

      // Calling initAnalytics again must deduplicate and never inject twice
      initAnalytics({
        provider: 'cloudflare',
        cloudflareToken: 'cf-token-abc123',
      })
      expect(appended).toHaveLength(1)

      // Track calls remain safe no-ops under Cloudflare Web Analytics
      expect(() => trackEvent('math_modal_opened')).not.toThrow()
    } finally {
      ;(globalThis as { document?: unknown }).document = originalDocument
    }
  })

  it('swallows adapter errors so analytics never breaks user flows', () => {
    setAnalyticsAdapter({
      provider: 'vercel',
      track: () => {
        throw new Error('blocked by extension')
      },
    })

    expect(() =>
      trackEvent('simulation_run', {
        source: 'manual',
        profileCount: 2,
        showBenchmarks: false,
        hasLeveragedProfile: true,
        startMonth: '2006-01',
        endMonth: '2026-11',
      }),
    ).not.toThrow()
  })
})
