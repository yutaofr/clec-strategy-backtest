import { latestSession, type MarketId } from './calendar.js'

/** Drops of the index from its peak. 35% is about the deepest since 2010 (36% in October 2022). */
export const LEVELS = [5, 10, 15, 20, 25, 30, 35]
const PEAK_WINDOW_YEARS = 3

/** A market without its latest close this long after closing shows no prices. */
export const GRACE_MINUTES = 60

export interface FundInfo {
  code: string
  market: MarketId
  leverage: 1 | 2
}

export const FUNDS: FundInfo[] = [
  { code: 'QQQ', market: 'us', leverage: 1 },
  { code: 'QLD', market: 'us', leverage: 2 },
  { code: '513100', market: 'cn', leverage: 1 },
  { code: '159941', market: 'cn', leverage: 1 },
  { code: '513300', market: 'cn', leverage: 1 },
  { code: '159632', market: 'cn', leverage: 1 },
  { code: '159501', market: 'cn', leverage: 1 },
  { code: '513110', market: 'cn', leverage: 1 },
  { code: '513390', market: 'cn', leverage: 1 },
  { code: '159659', market: 'cn', leverage: 1 },
  { code: '159660', market: 'cn', leverage: 1 },
  { code: '159513', market: 'cn', leverage: 1 },
  { code: '159696', market: 'cn', leverage: 1 },
  { code: '513870', market: 'cn', leverage: 1 },
  { code: '00662', market: 'tw', leverage: 1 },
  { code: '009800', market: 'tw', leverage: 1 },
  { code: '00670L', market: 'tw', leverage: 2 },
]

export interface IndexDay {
  date: string
  close: number
  low: number
}

/** Closing prices of one market's funds, all from the same trading day. */
export interface MarketCloses {
  date: string
  closes: Partial<Record<string, number>>
}

export interface IndexSummary {
  date: string
  peak: number
  peakDate: string
  lowestClose: number
  lowestLow: number
  lowestLowDate: string
  recent: Pick<IndexDay, 'date' | 'close'>[] // Oldest first
}

/** Kept on the server only: it holds market prices. */
export interface LadderState {
  index?: IndexSummary
  us?: MarketCloses
  cn?: MarketCloses
  tw?: MarketCloses
}

export type LevelHit = 'close' | 'intraday' | null

export interface LadderFund {
  code: string
  prices: number[] // One per level; empty while the fund's close is unconfirmed
  belowLimit?: boolean[] // True where the next session's price limit rules the price out
}

export interface LadderMarket {
  date: string
  fresh: boolean
  funds: LadderFund[]
}

/** What visitors receive: the index's peak and our own reference figures, but no market prices. */
export interface LadderResult {
  date: string
  peak: number // Highest close in 36 months, in index points
  peakDate: string
  drawdown: number
  deepestClose: number
  deepestIntraday: number
  deepestIntradayDate: string
  levels: { percent: number; hit: LevelHit }[]
  next: number | null
  markets: Record<MarketId, LadderMarket>
}

export const summarizeIndex = (days: IndexDay[]): IndexSummary => {
  const last = days[days.length - 1]
  if (!last) throw new Error('No index history')
  const start = `${Number(last.date.slice(0, 4)) - PEAK_WINDOW_YEARS}${last.date.slice(4)}`
  if (days[0].date > start) throw new Error('Index history is shorter than 36 months')

  const window = days.filter((day) => day.date >= start)
  let peakIndex = 0
  window.forEach((day, i) => {
    if (day.close > window[peakIndex].close) peakIndex = i
  })
  const peak = window[peakIndex]
  const since = window.slice(peakIndex + 1)
  const lowest = since.reduce((low, day) => (day.low < low.low ? day : low), {
    ...peak,
    low: peak.close,
  })

  return {
    date: last.date,
    peak: peak.close,
    peakDate: peak.date,
    lowestClose: Math.min(peak.close, ...since.map((day) => day.close)),
    lowestLow: lowest.low,
    lowestLowDate: lowest.date,
    recent: window.slice(-40).map(({ date, close }) => ({ date, close })),
  }
}

const roundTo = (value: number, tick: number): number =>
  Number((Math.round(value / tick) * tick).toFixed(3))

export const roundToTick = (market: MarketId, price: number): number => {
  if (market === 'cn') return roundTo(price, 0.001)
  if (market === 'tw' && price >= 50) return roundTo(price, 0.05)
  return roundTo(price, 0.01)
}

/**
 * Asian markets close before the US opens, so their price on a day follows the US close before it.
 */
const indexCloseBehind = (index: IndexSummary, market: MarketId, date: string): number | null => {
  const days = index.recent.filter((day) => (market === 'us' ? day.date <= date : day.date < date))
  return days.length > 0 ? days[days.length - 1].close : null
}

const buildMarket = (
  market: MarketId,
  index: IndexSummary,
  quotes: MarketCloses | undefined,
  now: Date,
): LadderMarket => {
  const base = quotes ? indexCloseBehind(index, market, quotes.date) : null
  const fresh =
    quotes !== undefined &&
    base !== null &&
    quotes.date >= latestSession(market, now, GRACE_MINUTES) &&
    index.date >= latestSession('us', now, GRACE_MINUTES)
  if (!fresh) return { date: quotes?.date ?? '', fresh: false, funds: [] }

  const funds = FUNDS.filter((fund) => fund.market === market).map((fund): LadderFund => {
    const close = quotes.closes[fund.code]
    if (close === undefined) return { code: fund.code, prices: [] }
    const prices = LEVELS.map((percent) => {
      const change = (index.peak * (1 - percent / 100)) / base - 1
      return roundToTick(market, close * (1 + fund.leverage * change))
    })
    if (market !== 'cn') return { code: fund.code, prices }
    const limit = roundToTick('cn', close * 0.9)
    return { code: fund.code, prices, belowLimit: prices.map((price) => price < limit) }
  })
  return { date: quotes.date, fresh: true, funds }
}

/** Null until the index history has been read once, or when it is out of date. */
export const buildLadder = (state: LadderState, now: Date): LadderResult | null => {
  const { index } = state
  if (!index || index.date < latestSession('us', now, GRACE_MINUTES)) return null

  const close = index.recent[index.recent.length - 1].close
  const drawdown = (price: number): number => Number((1 - price / index.peak).toFixed(4))
  const levels = LEVELS.map((percent) => {
    const price = index.peak * (1 - percent / 100)
    const hit: LevelHit =
      index.lowestClose <= price ? 'close' : index.lowestLow <= price ? 'intraday' : null
    return { percent, hit }
  })

  return {
    date: index.date,
    peak: Number(index.peak.toFixed(2)),
    peakDate: index.peakDate,
    drawdown: drawdown(close),
    deepestClose: drawdown(index.lowestClose),
    deepestIntraday: drawdown(index.lowestLow),
    deepestIntradayDate: index.lowestLowDate,
    levels,
    next: levels.find((level) => level.hit === null)?.percent ?? null,
    markets: {
      us: buildMarket('us', index, state.us, now),
      cn: buildMarket('cn', index, state.cn, now),
      tw: buildMarket('tw', index, state.tw, now),
    },
  }
}
