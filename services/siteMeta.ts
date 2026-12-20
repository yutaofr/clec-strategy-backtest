export const DEFAULT_SITE_URL = 'https://clec-strategy-backtest.vercel.app'

export const normalizeSiteUrl = (raw?: string | null): string => {
  const trimmed = raw?.trim()
  if (!trimmed) return DEFAULT_SITE_URL

  const withoutTrailingSlashes = trimmed.replace(/\/+$/, '')
  try {
    const parsed = new URL(withoutTrailingSlashes)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return DEFAULT_SITE_URL
    }
    return withoutTrailingSlashes
  } catch {
    return DEFAULT_SITE_URL
  }
}

export const normalizeBasePath = (raw?: string | null): string => {
  const trimmed = raw?.trim()
  if (!trimmed || trimmed === '/') return '/'
  if (trimmed === './') return './'

  const stripped = trimmed.replace(/^\/+|\/+$/g, '')
  if (!stripped) return '/'
  return `/${stripped}/`
}

export const rewriteIndexHtmlSiteUrl = (html: string, rawSiteUrl?: string | null): string => {
  const targetSiteUrl = normalizeSiteUrl(rawSiteUrl)
  if (targetSiteUrl === DEFAULT_SITE_URL) return html
  return html.split(DEFAULT_SITE_URL).join(targetSiteUrl)
}
