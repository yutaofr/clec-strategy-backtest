import { track as vercelTrack } from '@vercel/analytics'
import type { StrategyType } from '../types'

export type AnalyticsProvider = 'none' | 'vercel' | 'umami' | 'posthog'

export type AnalyticsPrimitive = string | number | boolean

export type AnalyticsProps = Record<string, AnalyticsPrimitive | null | undefined>

export interface AnalyticsEventMap {
  strategy_changed: {
    fromStrategy: StrategyType
    toStrategy: StrategyType
  }
  leverage_toggled: {
    enabled: boolean
  }
  pdf_export_started: {
    profileCount: number
    hasLeveragedProfile: boolean
  }
  pdf_export_completed: {
    profileCount: number
  }
  pdf_export_failed: {
    profileCount: number
  }
  simulation_run: {
    source: 'initial' | 'manual'
    profileCount: number
    showBenchmarks: boolean
    hasLeveragedProfile: boolean
    startMonth: string
    endMonth: string
  }
  language_changed: {
    fromLanguage: string
    toLanguage: string
  }
  profile_added: {
    profileCount: number
  }
  profile_copied: {
    profileCount: number
  }
  report_modal_opened: {
    isBankrupt: boolean
    isLeveraged: boolean
  }
  math_modal_opened: Record<string, never>
}

export type AnalyticsEventName = keyof AnalyticsEventMap

export interface AnalyticsAdapter {
  readonly provider: AnalyticsProvider
  track: (event: string, props?: Record<string, AnalyticsPrimitive>) => void
}

export interface AnalyticsConfig {
  provider?: string
  umamiScriptUrl?: string
  umamiWebsiteId?: string
}

interface AnalyticsWindow extends Window {
  umami?: {
    track?: (event: string, data?: Record<string, AnalyticsPrimitive>) => void
  }
  posthog?: {
    capture?: (event: string, properties?: Record<string, AnalyticsPrimitive>) => void
  }
}

const VALID_PROVIDERS: readonly AnalyticsProvider[] = ['none', 'vercel', 'umami', 'posthog']

export const resolveAnalyticsProvider = (raw?: string | null): AnalyticsProvider => {
  if (!raw) return 'none'
  const normalized = raw.trim().toLowerCase()
  return (VALID_PROVIDERS as readonly string[]).includes(normalized)
    ? (normalized as AnalyticsProvider)
    : 'none'
}

export const shouldRenderVercelAnalytics = (
  rawProvider?: string | null,
  isVercelDeploy = false,
): boolean => {
  const trimmed = rawProvider?.trim()
  if (trimmed) {
    return resolveAnalyticsProvider(trimmed) === 'vercel'
  }
  return isVercelDeploy
}

export const sanitizeAnalyticsProps = (
  props?: AnalyticsProps,
): Record<string, AnalyticsPrimitive> | undefined => {
  if (!props) return undefined

  const sanitized: Record<string, AnalyticsPrimitive> = {}
  let hasEntries = false

  for (const [key, value] of Object.entries(props)) {
    if (typeof value === 'string' || typeof value === 'boolean') {
      sanitized[key] = value
      hasEntries = true
    } else if (typeof value === 'number' && Number.isFinite(value)) {
      sanitized[key] = value
      hasEntries = true
    }
  }

  return hasEntries ? sanitized : undefined
}

export const createNoopAdapter = (): AnalyticsAdapter => ({
  provider: 'none',
  track: () => undefined,
})

export const createVercelAdapter = (
  trackFn: (event: string, properties?: Record<string, AnalyticsPrimitive>) => void = vercelTrack,
): AnalyticsAdapter => ({
  provider: 'vercel',
  track: (event, props) => {
    trackFn(event, props)
  },
})

export const createUmamiAdapter = (targetWindow?: AnalyticsWindow): AnalyticsAdapter => ({
  provider: 'umami',
  track: (event, props) => {
    const win = targetWindow ?? (typeof window !== 'undefined' ? (window as AnalyticsWindow) : null)
    win?.umami?.track?.(event, props)
  },
})

export const createPostHogAdapter = (targetWindow?: AnalyticsWindow): AnalyticsAdapter => ({
  provider: 'posthog',
  track: (event, props) => {
    const win = targetWindow ?? (typeof window !== 'undefined' ? (window as AnalyticsWindow) : null)
    win?.posthog?.capture?.(event, props)
  },
})

const readEnvValue = (key: string): string | undefined => {
  try {
    const value = (import.meta as unknown as { env?: Record<string, unknown> }).env?.[key]
    return typeof value === 'string' ? value : undefined
  } catch {
    return undefined
  }
}

const injectUmamiScript = (scriptUrl: string, websiteId: string): void => {
  if (typeof document === 'undefined') return
  const existing = document.querySelector(`script[data-website-id="${websiteId}"]`)
  if (existing) return

  const script = document.createElement('script')
  script.defer = true
  script.src = scriptUrl
  script.setAttribute('data-website-id', websiteId)
  document.head.appendChild(script)
}

const buildAdapterFromProvider = (provider: AnalyticsProvider): AnalyticsAdapter => {
  switch (provider) {
    case 'vercel':
      return createVercelAdapter()
    case 'umami':
      return createUmamiAdapter()
    case 'posthog':
      return createPostHogAdapter()
    default:
      return createNoopAdapter()
  }
}

let activeAdapter: AnalyticsAdapter | null = null

export const initAnalytics = (config?: AnalyticsConfig): AnalyticsAdapter => {
  const provider = resolveAnalyticsProvider(
    config?.provider ?? readEnvValue('VITE_ANALYTICS_PROVIDER'),
  )
  const umamiScriptUrl = (config?.umamiScriptUrl ?? readEnvValue('VITE_UMAMI_SCRIPT_URL'))?.trim()
  const umamiWebsiteId = (config?.umamiWebsiteId ?? readEnvValue('VITE_UMAMI_WEBSITE_ID'))?.trim()

  if (provider === 'umami' && umamiScriptUrl && umamiWebsiteId) {
    try {
      injectUmamiScript(umamiScriptUrl, umamiWebsiteId)
    } catch {
      // Never block rendering or throw when analytics initialization fails
    }
  }

  activeAdapter = buildAdapterFromProvider(provider)
  return activeAdapter
}

export const setAnalyticsAdapter = (adapter: AnalyticsAdapter | null): void => {
  activeAdapter = adapter
}

export const getActiveAnalyticsProvider = (): AnalyticsProvider => {
  if (!activeAdapter) {
    activeAdapter = buildAdapterFromProvider(
      resolveAnalyticsProvider(readEnvValue('VITE_ANALYTICS_PROVIDER')),
    )
  }
  return activeAdapter.provider
}

export const trackEvent = <K extends AnalyticsEventName>(
  event: K,
  props?: AnalyticsEventMap[K],
): void => {
  try {
    if (!activeAdapter) {
      activeAdapter = buildAdapterFromProvider(
        resolveAnalyticsProvider(readEnvValue('VITE_ANALYTICS_PROVIDER')),
      )
    }
    const sanitized = sanitizeAnalyticsProps(props as AnalyticsProps | undefined)
    activeAdapter.track(event, sanitized)
  } catch {
    // Analytics must never throw or interrupt core user flows
  }
}
