import { describe, expect, it } from 'vitest'
import {
  buildBalanceChart,
  buildRuinChart,
  formatDrawdown,
  formatLimit,
  formatProbability,
  formatShortCurrency,
} from '../monteCarlo/chart'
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

describe('buildRuinChart', () => {
  const chartFor = (cumulativeByYear: number[]) =>
    buildRuinChart({ count: 1, years: { p25: 1, p50: 1, p75: 1 }, cumulativeByYear, reasons: [] })

  it('covers the highest share without passing 100%', () => {
    const { rows, domain, ticks } = chartFor([0, 0.25, 0.46])
    expect(rows[1]).toEqual({ year: 2, ruined: 25 })
    expect(domain[1]).toBeGreaterThanOrEqual(46)
    expect(ticks).toContain(domain[1])
    expect(chartFor([0.5, 1]).domain).toEqual([0, 100])
  })

  it('has a readable axis when ruin is rare', () => {
    const { domain, ticks } = chartFor([0, 0.0002])
    expect(domain[1]).toBeGreaterThan(0.02)
    expect(ticks.length).toBeGreaterThan(1)
  })
})

describe('Monte Carlo number formats', () => {
  it('keeps a near-total drop apart from a total one', () => {
    expect([0, 82.34, 99.97, 100].map(formatDrawdown)).toEqual(['0%', '-82%', '-99%', '-100%'])
  })

  it('shortens currency', () => {
    expect(
      [0, 950, 999_999, 17_460_000, 602_010_000, 6_020_100_000].map((value) =>
        formatShortCurrency(value),
      ),
    ).toEqual(['$0', '$950', '$1M', '$17.5M', '$602M', '$6.02B'])
    expect([17_460_000, 995_000, 2_540_000].map((v) => formatShortCurrency(v, 2))).toEqual([
      '$17M',
      '$1M',
      '$2.5M',
    ])
  })

  it('writes limits in full', () => {
    expect(formatLimit('MONTHLY_WITHDRAWAL', 1250)).toBe('$1,250')
    expect(formatLimit('YEARLY_LOAN', 7500)).toBe('$7,500')
    expect(formatLimit('YEARLY_LOAN_PERCENT', 0.35)).toBe('0.35%')
  })

  it('never rounds a possible outcome to impossible or certain', () => {
    expect([0, 0.0002, 0.0584, 0.0996, 0.223, 0.9998, 1].map(formatProbability)).toEqual([
      '0%',
      '<0.1%',
      '5.8%',
      '10%',
      '22%',
      '>99%',
      '100%',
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
