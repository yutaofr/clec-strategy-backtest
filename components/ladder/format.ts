import type { Language } from '../../services/i18n'
import type { MarketId } from '../../services/ladder/calendar'
import type { LevelHit } from '../../services/ladder/ladder'

export type LevelState = 'close' | 'intraday' | 'next' | 'open'

export const levelState = (percent: number, hit: LevelHit, next: number | null): LevelState =>
  hit ?? (percent === next ? 'next' : 'open')

export const formatDate = (date: string, language: Language, withYear = false): string =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString(language, {
    timeZone: 'UTC',
    month: 'long',
    day: 'numeric',
    ...(withYear ? { year: 'numeric' } : {}),
  })

/** 0.1031 becomes "-10.3%". */
export const formatDrawdown = (drawdown: number): string => {
  const percent = (drawdown * 100).toFixed(1)
  return percent === '0.0' ? '0%' : `-${percent}%`
}

export const formatPrice = (market: MarketId, price: number): string =>
  price.toFixed(market === 'cn' ? 3 : 2)

/** Fills {name} placeholders in a translation. */
export const fill = (text: string, values: Record<string, string | number>): string =>
  text.replace(/\{(\w+)\}/g, (match, name: string) => String(values[name] ?? match))
