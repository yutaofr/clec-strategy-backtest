import { describe, it, expect } from 'vitest'
import { getCleanAxisConfig } from '../chartAxis'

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
