import { describe, it, expect } from 'vitest'
import {
  DEFAULT_SITE_URL,
  normalizeBasePath,
  normalizeSiteUrl,
  rewriteIndexHtmlSiteUrl,
} from '../siteMeta'

describe('siteMeta helpers', () => {
  describe('normalizeSiteUrl', () => {
    it('falls back to default site URL for empty or invalid values', () => {
      expect(normalizeSiteUrl()).toBe(DEFAULT_SITE_URL)
      expect(normalizeSiteUrl('')).toBe(DEFAULT_SITE_URL)
      expect(normalizeSiteUrl('   ')).toBe(DEFAULT_SITE_URL)
      expect(normalizeSiteUrl('not-a-valid-url')).toBe(DEFAULT_SITE_URL)
      expect(normalizeSiteUrl('javascript:alert(1)')).toBe(DEFAULT_SITE_URL)
      expect(normalizeSiteUrl('ftp://example.com')).toBe(DEFAULT_SITE_URL)
    })

    it('normalizes valid root and subpath URLs without trailing slashes', () => {
      expect(normalizeSiteUrl('https://clec.example.dpdns.org/')).toBe(
        'https://clec.example.dpdns.org',
      )
      expect(normalizeSiteUrl('  https://clec.example.org///  ')).toBe('https://clec.example.org')
      expect(normalizeSiteUrl('https://clec.example.org/clec-strategy-backtest/')).toBe(
        'https://clec.example.org/clec-strategy-backtest',
      )
      expect(normalizeSiteUrl('http://localhost:8080/')).toBe('http://localhost:8080')
    })
  })

  describe('normalizeBasePath', () => {
    it('defaults to root slash for empty or root inputs', () => {
      expect(normalizeBasePath()).toBe('/')
      expect(normalizeBasePath('')).toBe('/')
      expect(normalizeBasePath('   ')).toBe('/')
      expect(normalizeBasePath('/')).toBe('/')
      expect(normalizeBasePath('///')).toBe('/')
    })

    it('preserves relative dot-slash path and normalizes subpaths', () => {
      expect(normalizeBasePath('./')).toBe('./')
      expect(normalizeBasePath('clec-strategy-backtest')).toBe('/clec-strategy-backtest/')
      expect(normalizeBasePath('/clec-strategy-backtest')).toBe('/clec-strategy-backtest/')
      expect(normalizeBasePath('/nested/subpath///')).toBe('/nested/subpath/')
    })
  })

  describe('rewriteIndexHtmlSiteUrl', () => {
    const sampleHtml = [
      `<link rel="canonical" href="${DEFAULT_SITE_URL}/" />`,
      `<meta property="og:url" content="${DEFAULT_SITE_URL}/" />`,
      `<meta property="og:image" content="${DEFAULT_SITE_URL}/og-image.png" />`,
      `<meta name="twitter:image" content="${DEFAULT_SITE_URL}/og-image.png" />`,
    ].join('\n')

    it('returns original HTML when no custom site URL is configured', () => {
      expect(rewriteIndexHtmlSiteUrl(sampleHtml)).toBe(sampleHtml)
      expect(rewriteIndexHtmlSiteUrl(sampleHtml, DEFAULT_SITE_URL)).toBe(sampleHtml)
    })

    it('rewrites canonical and OG/Twitter URLs for custom root and subpath deployments', () => {
      const cfHtml = rewriteIndexHtmlSiteUrl(sampleHtml, 'https://clec.example.dpdns.org/')
      expect(cfHtml).toContain('<link rel="canonical" href="https://clec.example.dpdns.org/" />')
      expect(cfHtml).toContain(
        '<meta property="og:url" content="https://clec.example.dpdns.org/" />',
      )
      expect(cfHtml).toContain(
        '<meta property="og:image" content="https://clec.example.dpdns.org/og-image.png" />',
      )
      expect(cfHtml).toContain(
        '<meta name="twitter:image" content="https://clec.example.dpdns.org/og-image.png" />',
      )
      expect(cfHtml).not.toContain(DEFAULT_SITE_URL)

      const subpathHtml = rewriteIndexHtmlSiteUrl(
        sampleHtml,
        'https://clec.example.org/clec-strategy-backtest/',
      )
      expect(subpathHtml).toContain(
        '<meta property="og:image" content="https://clec.example.org/clec-strategy-backtest/og-image.png" />',
      )
    })
  })
})
