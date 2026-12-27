import { describe, expect, it } from 'vitest'
import { MARKET_DATA } from '../../constants'
import { AssetConfig, LeverageConfig } from '../../types'
import { getCashExposure } from '../cashExposure'
import { runBacktest } from '../simulationEngine'
import { getStrategyByType } from '../strategies'

const leverage: LeverageConfig = {
  enabled: true,
  interestRate: 5,
  qqqPledgeRatio: 0.7,
  qldPledgeRatio: 0,
  cashPledgeRatio: 0.95,
  maxLtv: 100,
  withdrawType: 'FIXED',
  withdrawValue: 20000,
  inflationRate: 0,
  interestType: 'CAPITALIZED',
  ltvBasis: 'TOTAL_ASSETS',
}

const config: AssetConfig = {
  initialCapital: 1_000_000,
  contributionAmount: 0,
  contributionIntervalMonths: 1,
  yearlyContributionMonth: 12,
  qqqWeight: 40,
  qldWeight: 30,
  contributionQqqWeight: 100,
  contributionQldWeight: 0,
  cashYieldAnnual: 1.5,
  leverage,
}

const run = (overrides: Partial<LeverageConfig> = {}) =>
  runBacktest(
    MARKET_DATA,
    getStrategyByType('SMART'),
    { ...config, leverage: { ...leverage, ...overrides } },
    '433',
  )

describe('getCashExposure', () => {
  it('keeps stocks between 0% and 100% while the debt exceeds them', () => {
    const points = getCashExposure(run().history)
    const low = points.find(({ date }) => date === '2009-02-01')

    // $124k of stocks and $323k of cash against $252k of debt
    expect(low?.equityPct).toBeCloseTo(27.8, 1)
    expect(low?.debtAmount).toBeCloseTo(252330, -1)
    for (const { equityPct, cashPct } of points) {
      expect(equityPct).toBeGreaterThanOrEqual(0)
      expect(equityPct + cashPct).toBeCloseTo(100, 8)
    }
  })

  it('counts unpaid simple interest as debt', () => {
    const { history } = run({ interestType: 'MATURITY' })
    const last = history[history.length - 1]
    expect(last.accruedInterest).toBeGreaterThan(0)
    expect(getCashExposure([last])[0].debtAmount).toBe(last.debtBalance + last.accruedInterest)
  })

  it('matches the share of net worth when there is no debt', () => {
    const { history } = run({ enabled: false })
    getCashExposure(history).forEach(({ cashPct, debtAmount }, index) => {
      const { cashBalance, totalValue } = history[index]
      expect(cashPct).toBeCloseTo((cashBalance / totalValue) * 100, 8)
      expect(debtAmount).toBe(0)
    })
  })

  it('shows nothing once the account is empty', () => {
    const result = run({ maxLtv: 30 })
    expect(result.isBankrupt).toBe(true)
    const points = getCashExposure(result.history)
    expect(points[points.length - 1]).toMatchObject({ equityPct: 0, cashPct: 0, debtAmount: 0 })
  })
})
