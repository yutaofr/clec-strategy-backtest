import { describe, it, expect } from 'vitest'
import { runBacktest } from '../simulationEngine'
import { AssetConfig, MarketDataRow } from '../../types'
import { strategyNoRebalance, strategyRebalance } from '../strategies'

const createBaseConfig = (): AssetConfig => ({
  initialCapital: 10000,
  contributionAmount: 0,
  contributionIntervalMonths: 1,
  yearlyContributionMonth: 12,
  qqqWeight: 0,
  qldWeight: 0,
  contributionQqqWeight: 0,
  contributionQldWeight: 0,
  cashYieldAnnual: 0,
  leverage: {
    enabled: false,
    interestRate: 0,
    qqqPledgeRatio: 0.7,
    qldPledgeRatio: 0.0,
    cashPledgeRatio: 0.95,
    maxLtv: 1,
    withdrawType: 'PERCENT',
    withdrawValue: 0,
    inflationRate: 0,
    interestType: 'CAPITALIZED',
    ltvBasis: 'TOTAL_ASSETS',
  },
})

const generateMarketData = (months: number): MarketDataRow[] => {
  const data: MarketDataRow[] = []
  for (let i = 0; i < months; i++) {
    data.push({
      date: `2020-${(i + 1).toString().padStart(2, '0')}-01`,
      qqqClose: 100,
      qqqLow: 100,
      qldClose: 100,
      qldLow: 100,
    })
  }
  return data
}

describe('Negative Cash Bankruptcy', () => {
  it('should trigger bankruptcy when cash balance becomes negative', () => {
    const config = createBaseConfig()
    config.initialCapital = 1000
    config.contributionAmount = -2000 // Withdraw more than available cash
    config.contributionIntervalMonths = 1

    const data = generateMarketData(2)
    const result = runBacktest(data, strategyNoRebalance, config, 'Test')

    expect(result.isBankrupt).toBe(true)
    expect(result.bankruptcyDate).toBe('2020-02-01')
    expect(result.metrics.finalBalance).toBe(0)
    expect(
      result.history[1].events.some((e) =>
        e.description.includes('BANKRUPTCY: Negative Cash Balance'),
      ),
    ).toBe(true)
  })

  it('should NOT trigger bankruptcy when cash balance is exactly zero', () => {
    const config = createBaseConfig()
    config.initialCapital = 1000
    config.contributionAmount = -1000 // Withdraw exactly available cash
    config.contributionIntervalMonths = 1

    const data = generateMarketData(2)
    const result = runBacktest(data, strategyNoRebalance, config, 'Test')

    expect(result.isBankrupt).toBe(false)
    expect(result.history[1].cashBalance).toBe(0)
  })

  it('should survive same-month negative DCA that dips cash negative before January rebalance restores cash >= 0', () => {
    const config = createBaseConfig()
    config.initialCapital = 1000
    config.qqqWeight = 50
    config.qldWeight = 0
    config.contributionAmount = -600
    config.contributionIntervalMonths = 1
    config.contributionQqqWeight = 0
    config.contributionQldWeight = 0

    const data: MarketDataRow[] = [
      { date: '2020-12-01', qqqClose: 100, qqqLow: 100, qldClose: 100, qldLow: 100 },
      { date: '2021-01-01', qqqClose: 100, qqqLow: 100, qldClose: 100, qldLow: 100 },
    ]
    const result = runBacktest(data, strategyRebalance, config, 'RebalanceRescue')

    expect(result.isBankrupt).toBe(false)
    expect(result.bankruptcyReason).toBeNull()
    expect(result.history[1].cashBalance).toBeCloseTo(200, 8)
  })

  it('should report NEGATIVE_CASH with maxDrawdown = 100 and calmarRatio = -100', () => {
    const config = createBaseConfig()
    config.initialCapital = 1000
    config.contributionAmount = -2000
    config.contributionIntervalMonths = 1

    const data = generateMarketData(2)
    const result = runBacktest(data, strategyNoRebalance, config, 'NegCash')

    expect(result.isBankrupt).toBe(true)
    expect(result.bankruptcyReason).toBe('NEGATIVE_CASH')
    expect(result.metrics.maxDrawdown).toBe(100)
    expect(result.metrics.calmarRatio).toBe(-100)
    expect(result.metrics.cagr).toBe(-100)
    expect(result.metrics.irr).toBe(-100)
    expect(result.history[1].cashBalance).toBe(0)
    expect(result.history[1].shares).toEqual({ QQQ: 0, QLD: 0 })
  })

  it('should report NEGATIVE_SHARES when stock-weighted negative DCA pushes shares below -1e-6', () => {
    const config = createBaseConfig()
    config.initialCapital = 1000
    config.qqqWeight = 100
    config.qldWeight = 0
    config.contributionAmount = -1500
    config.contributionIntervalMonths = 1
    config.contributionQqqWeight = 100
    config.contributionQldWeight = 0

    const data = generateMarketData(2)
    const result = runBacktest(data, strategyNoRebalance, config, 'NegShares')

    expect(result.isBankrupt).toBe(true)
    expect(result.bankruptcyReason).toBe('NEGATIVE_SHARES')
    expect(result.metrics.maxDrawdown).toBe(100)
    expect(result.metrics.calmarRatio).toBe(-100)
    expect(result.metrics.cagr).toBe(-100)
    expect(result.metrics.irr).toBe(-100)
    expect(result.history[1].shares).toEqual({ QQQ: 0, QLD: 0 })
    expect(result.history[1].cashBalance).toBe(0)
  })

  it('should skip leverage borrowing and reset ltv to 0 when leveraged January negative DCA triggers NEGATIVE_CASH', () => {
    const config = createBaseConfig()
    config.initialCapital = 4000
    config.contributionAmount = -5000
    config.contributionIntervalMonths = 1
    config.qqqWeight = 0
    config.qldWeight = 0
    config.contributionQqqWeight = 0
    config.contributionQldWeight = 0
    config.leverage = {
      ...config.leverage,
      enabled: true,
      withdrawType: 'FIXED',
      withdrawValue: 1000,
      maxLtv: 80,
    }

    const data: MarketDataRow[] = [
      { date: '2020-12-01', qqqClose: 100, qqqLow: 100, qldClose: 100, qldLow: 100 },
      { date: '2021-01-01', qqqClose: 100, qqqLow: 100, qldClose: 100, qldLow: 100 },
    ]
    const result = runBacktest(data, strategyNoRebalance, config, 'LevNegCash')

    expect(result.isBankrupt).toBe(true)
    expect(result.bankruptcyReason).toBe('NEGATIVE_CASH')
    expect(result.bankruptcyDate).toBe('2021-01-01')
    expect(result.history[0].ltv).toBeGreaterThan(0)
    expect(result.history[1].ltv).toBe(0)
    expect(
      result.history[1].events.every(
        (e) =>
          e.type !== 'DEBT_INC' &&
          !e.description.includes('Loan') &&
          !e.description.includes('Living Expense Withdrawal'),
      ),
    ).toBe(true)
  })

  it('should skip leverage borrowing and reset ltv to 0 when leveraged January negative DCA triggers NEGATIVE_SHARES', () => {
    const config = createBaseConfig()
    config.initialCapital = 4000
    config.contributionAmount = -5000
    config.contributionIntervalMonths = 1
    config.qqqWeight = 100
    config.qldWeight = 0
    config.contributionQqqWeight = 100
    config.contributionQldWeight = 0
    config.leverage = {
      ...config.leverage,
      enabled: true,
      withdrawType: 'FIXED',
      withdrawValue: 1000,
      maxLtv: 80,
    }

    const data: MarketDataRow[] = [
      { date: '2020-12-01', qqqClose: 100, qqqLow: 100, qldClose: 100, qldLow: 100 },
      { date: '2021-01-01', qqqClose: 100, qqqLow: 100, qldClose: 100, qldLow: 100 },
    ]
    const result = runBacktest(data, strategyNoRebalance, config, 'LevNegShares')

    expect(result.isBankrupt).toBe(true)
    expect(result.bankruptcyReason).toBe('NEGATIVE_SHARES')
    expect(result.bankruptcyDate).toBe('2021-01-01')
    expect(result.history[0].ltv).toBeGreaterThan(0)
    expect(result.history[1].ltv).toBe(0)
    expect(
      result.history[1].events.every(
        (e) =>
          e.type !== 'DEBT_INC' &&
          !e.description.includes('Loan') &&
          !e.description.includes('Living Expense Withdrawal'),
      ),
    ).toBe(true)
  })
})
