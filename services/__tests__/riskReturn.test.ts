import { describe, it, expect } from 'vitest'
import { MARKET_DATA } from '../../constants'
import { AssetConfig } from '../../types'
import { buildBenchmarkProfile } from '../benchmarks'
import { calculateVolatility } from '../financeMath'
import { buildRiskReturnAxis, buildRiskReturnSet, getUnitRiskSegment } from '../riskReturn'
import { findOverlaps, findPointsNear, placeLabels, PixelPoint } from '../riskReturnLayout'
import { runBacktest } from '../simulationEngine'
import { getStrategyByType } from '../strategies'

const config: AssetConfig = {
  initialCapital: 100000,
  contributionAmount: 1000,
  contributionIntervalMonths: 1,
  yearlyContributionMonth: 12,
  qqqWeight: 50,
  qldWeight: 40,
  contributionQqqWeight: 50,
  contributionQldWeight: 40,
  cashYieldAnnual: 2,
  leverage: {
    enabled: false,
    interestRate: 5,
    qqqPledgeRatio: 0.7,
    qldPledgeRatio: 0,
    cashPledgeRatio: 0.95,
    maxLtv: 100,
    withdrawType: 'FIXED',
    withdrawValue: 0,
    inflationRate: 0,
    interestType: 'CAPITALIZED',
    ltvBasis: 'TOTAL_ASSETS',
  },
}

const run = (name: string, planConfig: AssetConfig) =>
  runBacktest(MARKET_DATA, getStrategyByType('NO_REBALANCE'), planConfig, name, '#2563eb')

describe('buildRiskReturnSet', () => {
  const { name, config: benchmarkConfig } = buildBenchmarkProfile(config)
  const benchmark = run(name, benchmarkConfig)

  it('gives every surviving configuration one point with the metrics shown elsewhere', () => {
    const plan = run('Plan', config)
    const { points, wipedOut } = buildRiskReturnSet([plan, benchmark])

    expect(wipedOut).toEqual([])
    expect(points.map((p) => p.isBenchmark)).toEqual([false, true])
    expect(points[0].returns).toEqual({ twr: plan.metrics.cagr, irr: plan.metrics.irr })
    expect(points[0].risks.volatility).toBe(calculateVolatility(plan.history))
    for (const { risks } of points) {
      expect(risks.downside).toBeGreaterThan(0)
      expect(risks.downside).toBeLessThan(risks.volatility)
    }
  })

  it('places leveraged QLD at about twice the volatility of QQQ', () => {
    const qld = run('QLD', {
      ...benchmarkConfig,
      qqqWeight: 0,
      qldWeight: 100,
      contributionQqqWeight: 0,
      contributionQldWeight: 100,
    })
    const { points } = buildRiskReturnSet([benchmark, qld])
    const ratio = points[1].risks.volatility / points[0].risks.volatility
    expect(ratio).toBeGreaterThan(1.8)
    expect(ratio).toBeLessThan(2.2)
  })

  it('lists wiped-out configurations separately', () => {
    const ruined = run('Ruined', {
      ...config,
      leverage: { ...config.leverage, enabled: true, withdrawValue: 50000, maxLtv: 50 },
    })
    expect(ruined.isBankrupt).toBe(true)

    const { points, wipedOut } = buildRiskReturnSet([ruined, benchmark])
    expect(points).toHaveLength(1)
    expect(wipedOut.map((r) => r.strategyName)).toEqual(['Ruined'])
  })
})

describe('buildRiskReturnAxis', () => {
  it('starts at zero and covers all positive values with round ticks', () => {
    const { domain, ticks } = buildRiskReturnAxis([12.3, 24.8])
    expect(domain[0]).toBe(0)
    expect(domain[1]).toBeGreaterThanOrEqual(24.8)
    expect(ticks[ticks.length - 1]).toBe(domain[1])
  })

  it('extends below zero for negative returns and keeps a zero tick', () => {
    const { domain, ticks } = buildRiskReturnAxis([-7.5, 14])
    expect(domain[0]).toBeLessThanOrEqual(-7.5)
    expect(domain[1]).toBeGreaterThanOrEqual(14)
    expect(ticks).toContain(0)
  })

  it('stays drawable with no spread or no values', () => {
    for (const values of [[], [0], [-3]]) {
      const { domain, ticks } = buildRiskReturnAxis(values)
      expect(domain[1]).toBeGreaterThan(domain[0])
      expect(ticks).toContain(0)
    }
  })
})

describe('getUnitRiskSegment', () => {
  it('is clipped to the shorter axis so it never stretches the chart', () => {
    expect(getUnitRiskSegment([0, 50], [0, 20])).toEqual([0, 20])
    expect(getUnitRiskSegment([0, 20], [-10, 40])).toEqual([0, 20])
  })

  it('is missing when every return is negative', () => {
    expect(getUnitRiskSegment([0, 20], [-10, 0])).toBeNull()
  })
})

describe('findPointsNear', () => {
  const points: PixelPoint[] = [
    { id: 'a', x: 100, y: 100 },
    { id: 'b', x: 103, y: 100 },
    { id: 'c', x: 120, y: 100 },
  ]

  it('returns every point that overlaps the nearest one', () => {
    expect(findPointsNear(points, 98, 100, 12).sort()).toEqual(['a', 'b'])
    expect(findPointsNear(points, 121, 100, 12)).toEqual(['c'])
  })

  it('groups overlapping points once', () => {
    expect(findOverlaps(points)).toEqual([{ x: 100, y: 100, ids: ['a', 'b'] }])
  })

  it('returns nothing outside the hit radius', () => {
    expect(findPointsNear(points, 100, 150, 12)).toEqual([])
  })
})

describe('placeLabels', () => {
  const bounds = { left: 0, top: 0, right: 400, bottom: 300 }

  it('keeps labels inside the plot, off each other and off every point', () => {
    const points = [
      { id: 'a', x: 390, y: 10, text: 'Aggressive' },
      { id: 'b', x: 380, y: 30, text: 'Balanced' },
      { id: 'c', x: 5, y: 295, text: '现金为主' },
    ]
    const labels = placeLabels(points, points, bounds)
    expect(labels).toHaveLength(3)
    for (const { box } of labels) {
      expect(box.left).toBeGreaterThanOrEqual(bounds.left)
      expect(box.right).toBeLessThanOrEqual(bounds.right)
      expect(box.top).toBeGreaterThanOrEqual(bounds.top)
      expect(box.bottom).toBeLessThanOrEqual(bounds.bottom)
      for (const { x, y } of points) {
        const inside = x > box.left && x < box.right && y > box.top && y < box.bottom
        expect(inside).toBe(false)
      }
    }
    for (let i = 0; i < labels.length; i++) {
      for (let j = i + 1; j < labels.length; j++) {
        const [a, b] = [labels[i].box, labels[j].box]
        const apart =
          a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top
        expect(apart).toBe(true)
      }
    }
  })

  it('drops a label that has no free spot instead of overlapping', () => {
    const crowd = Array.from({ length: 30 }, (_, i) => ({
      id: String(i),
      x: 200 + (i % 6) * 4,
      y: 150 + Math.floor(i / 6) * 4,
      text: `Configuration ${i}`,
    }))
    expect(placeLabels(crowd, crowd, bounds).length).toBeLessThan(crowd.length)
  })
})
