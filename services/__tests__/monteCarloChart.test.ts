import { describe, expect, it } from 'vitest'
import { buildBalanceChart, formatProbability, formatShortCurrency } from '../monteCarlo/chart'
import { YearlyBalance } from '../monteCarlo/types'
import { dictionaries } from '../i18n'

const balance = (overrides: Partial<YearlyBalance> = {}): YearlyBalance => ({
  year: 1,
  invested: 120_000,
  p5: 50_000,
  p25: 90_000,
  p50: 150_000,
  p75: 400_000,
  p95: 3_000_000,
  ...overrides,
})

describe('buildBalanceChart', () => {
  it('spans whole powers of ten around the values', () => {
    const chart = buildBalanceChart([balance()])
    expect(chart.domain).toEqual([10_000, 10_000_000])
    expect(chart.ticks).toEqual([10_000, 100_000, 1_000_000, 10_000_000])
    expect(chart.floorIsZero).toBe(false)
    expect(chart.rows[0].outer).toEqual([50_000, 3_000_000])
  })

  it('draws zero balances on a floor one step below the smallest amount', () => {
    const chart = buildBalanceChart([balance({ p5: 0, p25: 0 })])
    expect(chart.floorIsZero).toBe(true)
    expect(chart.domain[0]).toBe(10_000)
    expect(chart.rows[0].inner).toEqual([10_000, 400_000])
    expect(chart.rows[0].source.p25).toBe(0)
  })

  it('still produces a usable axis when nothing is left or nothing was invested', () => {
    const empty = balance({ invested: 0, p5: 0, p25: 0, p50: 0, p75: 0, p95: 0 })
    const { domain, ticks } = buildBalanceChart([empty])
    expect(domain[0]).toBeGreaterThan(0)
    expect(domain[1]).toBeGreaterThan(domain[0])
    expect(ticks.length).toBeGreaterThan(1)
  })
})

describe('Monte Carlo number formats', () => {
  it('shortens currency', () => {
    expect(
      [0, 950, 999_999, 17_460_000, 602_010_000, 6_020_100_000].map(formatShortCurrency),
    ).toEqual(['$0', '$950', '$1M', '$17.5M', '$602M', '$6.02B'])
  })

  it('never rounds a possible outcome to impossible or certain', () => {
    expect([0, 0.0002, 0.223, 0.9998, 1].map(formatProbability)).toEqual([
      '0.0%',
      '<0.1%',
      '22.3%',
      '>99.9%',
      '100.0%',
    ])
  })
})

describe('Monte Carlo translations', () => {
  it('exist in every language', () => {
    const keysOf = (language: keyof typeof dictionaries): string[] =>
      Object.keys(dictionaries[language])
        .filter((key) => key.startsWith('mc_'))
        .sort()
    expect(keysOf('en').length).toBeGreaterThan(0)
    for (const language of ['fr', 'zh-CN', 'zh-TW'] as const) {
      expect(keysOf(language)).toEqual(keysOf('en'))
    }
  })
})
