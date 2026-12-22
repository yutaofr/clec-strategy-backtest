import { describe, it, expect } from 'vitest'
import { formatUnitNavTick, getCleanAxisConfig, getStepDecimalPlaces } from '../chartAxis'

describe('getCleanAxisConfig', () => {
  it('computes tight 5M step and 35M maxBound for peak 29,811,599.40', () => {
    const config = getCleanAxisConfig(0, 29811599.4, 6)
    expect(config.step).toBe(5_000_000)
    expect(config.minBound).toBe(0)
    expect(config.maxBound).toBe(35_000_000)
    expect(config.maxBound).toBeGreaterThanOrEqual(29811599.4)
    expect(config.maxBound).toBeLessThan(29811599.4 * 1.3)
    expect(config.ticks).toEqual([
      0, 5_000_000, 10_000_000, 15_000_000, 20_000_000, 25_000_000, 30_000_000, 35_000_000,
    ])
  })

  it('keeps maxBound tight and tick count reasonable across magnitudes', () => {
    const maxValues = [
      10, 55, 100, 1_234, 100_000, 2_981_159, 29_811_599, 40_000_000, 100_000_000, 1_000_000_000,
    ]

    for (const maxVal of maxValues) {
      const config = getCleanAxisConfig(0, maxVal, 6)
      expect(config.maxBound).toBeGreaterThanOrEqual(maxVal)
      expect(config.maxBound).toBeLessThan(maxVal * 1.3)
      expect(config.ticks.length).toBeGreaterThanOrEqual(4)
      expect(config.ticks.length).toBeLessThanOrEqual(12)
      expect(config.ticks[0]).toBe(config.minBound)
      expect(config.ticks[config.ticks.length - 1]).toBe(config.maxBound)
    }
  })

  it('handles zoomed range with minVal > 0', () => {
    const config = getCleanAxisConfig(1_000_000, 2_500_000, 6)
    expect(config.minBound).toBeLessThanOrEqual(1_000_000)
    expect(config.maxBound).toBeGreaterThanOrEqual(2_500_000)
    expect(config.maxBound).toBeLessThan(2_500_000 * 1.3)
    expect(config.ticks.length).toBeGreaterThanOrEqual(4)
    expect(config.ticks.length).toBeLessThanOrEqual(12)
  })

  it('handles percentage axis (targetTicks = 5, maxVal = 100)', () => {
    const config = getCleanAxisConfig(0, 100, 5)
    expect(config.minBound).toBe(0)
    expect(config.maxBound).toBeGreaterThanOrEqual(100)
    expect(config.maxBound).toBeLessThan(100 * 1.3)
    expect(config.ticks.length).toBeGreaterThanOrEqual(4)
    expect(config.ticks.length).toBeLessThanOrEqual(12)
  })
})

describe('Unit NAV axis ticks', () => {
  it('derives decimal places from the tick step', () => {
    const cases: [number, number][] = [
      [0.025, 3],
      [0.25, 2],
      [0.2, 1],
      [2.5, 1],
      [5, 0],
      [250, 0],
      [0.00025, 5],
    ]
    for (const [step, places] of cases) {
      expect(getStepDecimalPlaces(step), `step ${step}`).toBe(places)
    }
    // Float noise such as 0.1 * 2.5 must not inflate the precision
    expect(getStepDecimalPlaces(2.5 * Math.pow(10, -2))).toBe(3)
    expect(getStepDecimalPlaces(0.1 + 0.2)).toBe(1)
  })

  it('formats ticks to step precision without a currency symbol', () => {
    expect([1, 1.025, 1.05, 1.075].map((v) => formatUnitNavTick(v, 0.025))).toEqual([
      '1.000',
      '1.025',
      '1.050',
      '1.075',
    ])
    expect([0, 0.25, 0.5].map((v) => formatUnitNavTick(v, 0.25))).toEqual(['0', '0.25', '0.50'])
    expect([0, 5, 10].map((v) => formatUnitNavTick(v, 5))).toEqual(['0', '5', '10'])
    expect(formatUnitNavTick(2.5, 2.5)).toBe('2.5')
    expect(formatUnitNavTick(1234.5, 0.5)).not.toContain('$')
  })

  it('keeps zoomed ticks at full step precision so labels stay unique', () => {
    const config = getCleanAxisConfig(1, 1.13)
    expect(config.step).toBeCloseTo(0.025, 12)
    expect(config.ticks).toContain(1.025)
    const labels = config.ticks.map((v) => formatUnitNavTick(v, config.step))
    expect(new Set(labels).size).toBe(labels.length)
  })
})
