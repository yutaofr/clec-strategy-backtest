import { describe, it, expect } from 'vitest'
import { MARKET_DATA } from '../../constants'
import { AssetConfig } from '../../types'
import { buildBenchmarkProfiles } from '../benchmarks'
import { calculateVolatility } from '../financeMath'
import { buildRiskReturnAxis, buildRiskReturnSet } from '../riskReturn'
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
  const benchmarks = buildBenchmarkProfiles(config).map((b) => run(b.name, b.config))

  it('gives every surviving configuration one point with the metrics shown elsewhere', () => {
    const plan = run('Plan', config)
    const { points, wipedOut } = buildRiskReturnSet([plan, ...benchmarks])

    expect(wipedOut).toEqual([])
    expect(points.map((p) => p.isBenchmark)).toEqual([false, true, true])
    expect(points[0].returns).toEqual({ twr: plan.metrics.cagr, irr: plan.metrics.irr })
    expect(points[0].risks.volatility).toBe(calculateVolatility(plan.history))
    for (const { risks } of points) {
      expect(risks.downside).toBeGreaterThan(0)
      expect(risks.downside).toBeLessThan(risks.volatility)
    }
  })

  it('places leveraged QLD at about twice the volatility of QQQ', () => {
    const { points } = buildRiskReturnSet(benchmarks)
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

    const { points, wipedOut } = buildRiskReturnSet([ruined, ...benchmarks])
    expect(points).toHaveLength(2)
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
