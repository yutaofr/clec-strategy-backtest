import { MarketDataRow } from '../../types'
import { getEffectiveLowPrices } from '../accounting'

/** Values per month, in both factors and prices: QQQ close, QLD close, QQQ low, QLD low. */
export const FIELDS_PER_MONTH = 4

const START_PRICE = 100
const WARMUP_DRAWS = 15

/** Each historical month's closes and effective lows, relative to the previous month's close. */
export const buildReturnFactors = (marketData: MarketDataRow[]): Float64Array => {
  const months = Math.max(0, marketData.length - 1)
  const factors = new Float64Array(months * FIELDS_PER_MONTH)

  for (let i = 0; i < months; i++) {
    const prev = marketData[i]
    const row = marketData[i + 1]
    const { qqqLow, qldLow } = getEffectiveLowPrices(row)
    const offset = i * FIELDS_PER_MONTH
    factors[offset] = row.qqqClose / prev.qqqClose
    factors[offset + 1] = row.qldClose / prev.qldClose
    factors[offset + 2] = qqqLow / prev.qqqClose
    factors[offset + 3] = qldLow / prev.qldClose
  }
  return factors
}

/**
 * sfc32 generator. Seed and stream fill separate state words: combining them first
 * (seed ^ stream) would make a new seed merely reorder the same set of streams.
 */
export const createRandom = (seed: number, stream: number): (() => number) => {
  let a = seed | 0
  let b = stream | 0
  let c = 0x9e3779b9 | 0
  let counter = 1

  const next = (): number => {
    const t = (((a + b) | 0) + counter) | 0
    counter = (counter + 1) | 0
    a = b ^ (b >>> 9)
    b = (c + (c << 3)) | 0
    c = (c << 21) | (c >>> 11)
    c = (c + t) | 0
    return (t >>> 0) / 4294967296
  }

  for (let i = 0; i < WARMUP_DRAWS; i++) next()
  return next
}

/**
 * Fills `prices` with one path resampled from history (stationary block bootstrap).
 * Runs of consecutive months average `meanBlockMonths`, wrapping at the end of history.
 */
export const fillPath = (
  factors: Float64Array,
  random: () => number,
  months: number,
  meanBlockMonths: number,
  prices: Float64Array,
): void => {
  const historyMonths = factors.length / FIELDS_PER_MONTH
  const jumpProbability = 1 / meanBlockMonths
  let source = Math.floor(random() * historyMonths)
  let qqq = START_PRICE
  let qld = START_PRICE

  prices.fill(START_PRICE, 0, FIELDS_PER_MONTH)

  for (let month = 1; month < months; month++) {
    source =
      random() < jumpProbability
        ? Math.floor(random() * historyMonths)
        : (source + 1) % historyMonths
    const from = source * FIELDS_PER_MONTH
    const to = month * FIELDS_PER_MONTH
    prices[to + 2] = qqq * factors[from + 2]
    prices[to + 3] = qld * factors[from + 3]
    qqq *= factors[from]
    qld *= factors[from + 1]
    prices[to] = qqq
    prices[to + 1] = qld
  }
}
