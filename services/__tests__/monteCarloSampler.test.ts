import { describe, expect, it } from 'vitest'
import { MARKET_DATA } from '../../constants'
import { FIELDS_PER_MONTH, buildReturnFactors, createRandom, fillPath } from '../monteCarlo/sampler'

const factors = buildReturnFactors(MARKET_DATA)

const samplePath = (seed: number, path: number, months: number, meanBlock = 12): Float64Array => {
  const prices = new Float64Array(months * FIELDS_PER_MONTH)
  fillPath(factors, createRandom(seed, path), months, meanBlock, prices)
  return prices
}

/** Finds which historical month produced each simulated month, checking all four fields together. */
const traceSources = (prices: Float64Array): number[] => {
  const sources: number[] = []
  for (let month = 1; month < prices.length / FIELDS_PER_MONTH; month++) {
    const now = month * FIELDS_PER_MONTH
    const before = now - FIELDS_PER_MONTH
    let found = -1
    for (let h = 0; h < factors.length / FIELDS_PER_MONTH && found < 0; h++) {
      const f = h * FIELDS_PER_MONTH
      const matches = [0, 1, 2, 3].every((field) => {
        const actual = prices[now + field] / prices[before + (field % 2)]
        return Math.abs(actual / factors[f + field] - 1) < 1e-12
      })
      if (matches) found = h
    }
    sources.push(found)
  }
  return sources
}

describe('buildReturnFactors', () => {
  it('expresses closes and effective lows relative to the previous close', () => {
    const result = buildReturnFactors([
      { date: '2020-01-01', qqqClose: 100, qldClose: 50, qqqLow: 90, qldLow: 40 },
      { date: '2020-02-01', qqqClose: 110, qldClose: 60, qqqLow: 95, qldLow: 65 },
    ])
    // The recorded QLD low (65) is above the close, so the close is used
    expect(Array.from(result)).toEqual([1.1, 1.2, 0.95, 1.2])
  })

  it('returns nothing when there is no month-to-month change', () => {
    expect(buildReturnFactors([])).toHaveLength(0)
    expect(buildReturnFactors(MARKET_DATA.slice(0, 1))).toHaveLength(0)
  })
})

describe('fillPath', () => {
  it('is reproducible, and differs between paths', () => {
    expect(samplePath(1, 0, 120)).toEqual(samplePath(1, 0, 120))
    expect(samplePath(1, 0, 120)).not.toEqual(samplePath(1, 1, 120))
  })

  it('gives a different set of paths, not a reordering, for another seed', () => {
    const endings = (seed: number): Set<number> =>
      new Set(Array.from({ length: 512 }, (_, path) => samplePath(seed, path, 120)[119 * 4]))
    const first = endings(1)
    const shared = [...endings(2)].filter((ending) => first.has(ending))
    expect(shared.length).toBeLessThan(5)
  })

  it('takes QQQ, QLD and both lows from the same historical month', () => {
    expect(traceSources(samplePath(3, 0, 360))).not.toContain(-1)
  })

  it('uses consecutive months in runs averaging the requested length', () => {
    let steps = 0
    let jumps = 0
    for (let path = 0; path < 40; path++) {
      const sources = traceSources(samplePath(5, path, 240))
      for (let i = 1; i < sources.length; i++) {
        steps++
        if (sources[i] !== (sources[i - 1] + 1) % (factors.length / FIELDS_PER_MONTH)) jumps++
      }
    }
    expect(steps / jumps).toBeGreaterThan(10.5)
    expect(steps / jumps).toBeLessThan(13.5)
  })
})
