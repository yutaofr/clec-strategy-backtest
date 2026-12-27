import { describe, it, expect } from 'vitest'
import { runBacktest } from '../simulationEngine'
import { AssetConfig, MarketDataRow } from '../../types'
import { strategyNoRebalance, strategyRebalance, strategySmart } from '../strategies'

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
    config.withdrawalAmount = 2000 // Withdraw more than available cash
    config.contributionIntervalMonths = 1

    const data = generateMarketData(2)
    const result = runBacktest(data, strategyNoRebalance, config, 'Test')

    expect(result.isBankrupt).toBe(true)
    expect(result.bankruptcyDate).toBe('2020-02-01')
    expect(result.metrics.finalBalance).toBe(0)
    expect(
      result.history[1].events.some((e) => e.description.includes('BANKRUPTCY: Assets Depleted')),
    ).toBe(true)
  })

  it('should NOT trigger bankruptcy when cash balance is exactly zero', () => {
    const config = createBaseConfig()
    config.initialCapital = 1000
    config.withdrawalAmount = 1000 // Withdraw exactly available cash
    config.contributionIntervalMonths = 1

    const data = generateMarketData(2)
    const result = runBacktest(data, strategyNoRebalance, config, 'Test')

    expect(result.isBankrupt).toBe(false)
    expect(result.history[1].cashBalance).toBe(0)
  })

  it('should survive same-month withdrawal that dips cash negative before January rebalance restores cash >= 0', () => {
    const config = createBaseConfig()
    config.initialCapital = 1000
    config.qqqWeight = 50
    config.qldWeight = 0
    config.withdrawalAmount = 600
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

  it('should report ASSETS_DEPLETED with maxDrawdown = 100 and calmarRatio = -100', () => {
    const config = createBaseConfig()
    config.initialCapital = 1000
    config.withdrawalAmount = 2000
    config.contributionIntervalMonths = 1

    const data = generateMarketData(2)
    const result = runBacktest(data, strategyNoRebalance, config, 'NegCash')

    expect(result.isBankrupt).toBe(true)
    expect(result.bankruptcyReason).toBe('ASSETS_DEPLETED')
    expect(result.metrics.maxDrawdown).toBe(100)
    expect(result.metrics.calmarRatio).toBe(-100)
    expect(result.metrics.cagr).toBe(-100)
    expect(result.metrics.irr).toBe(-100)
    expect(result.history[1].cashBalance).toBe(0)
    expect(result.history[1].shares).toEqual({ QQQ: 0, QLD: 0 })
  })

  it('should report ASSETS_DEPLETED when a withdrawal from stocks exceeds everything held', () => {
    const config = createBaseConfig()
    config.initialCapital = 1000
    config.qqqWeight = 100
    config.qldWeight = 0
    config.withdrawalAmount = 1500
    config.contributionIntervalMonths = 1
    config.contributionQqqWeight = 100
    config.contributionQldWeight = 0

    const data = generateMarketData(2)
    const result = runBacktest(data, strategyNoRebalance, config, 'NegShares')

    expect(result.isBankrupt).toBe(true)
    expect(result.bankruptcyReason).toBe('ASSETS_DEPLETED')
    expect(result.metrics.maxDrawdown).toBe(100)
    expect(result.metrics.calmarRatio).toBe(-100)
    expect(result.metrics.cagr).toBe(-100)
    expect(result.metrics.irr).toBe(-100)
    expect(result.history[1].shares).toEqual({ QQQ: 0, QLD: 0 })
    expect(result.history[1].cashBalance).toBe(0)
  })

  it('should skip leverage borrowing and reset ltv to 0 when leveraged January cash withdrawal exceeds everything held', () => {
    const config = createBaseConfig()
    config.initialCapital = 4000
    config.withdrawalAmount = 5000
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
    expect(result.bankruptcyReason).toBe('ASSETS_DEPLETED')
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

  it('should skip leverage borrowing and reset ltv to 0 when leveraged January stock withdrawal exceeds everything held', () => {
    const config = createBaseConfig()
    config.initialCapital = 4000
    config.withdrawalAmount = 5000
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
    expect(result.bankruptcyReason).toBe('ASSETS_DEPLETED')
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

describe('Withdrawals once an asset runs out', () => {
  /** 1,000 split 30% QQQ, 40% QLD and 30% cash, with every price at 100 */
  const createMixedConfig = (monthlyWithdrawal: number): AssetConfig => ({
    ...createBaseConfig(),
    initialCapital: 1000,
    qqqWeight: 30,
    qldWeight: 40,
    withdrawalAmount: monthlyWithdrawal,
  })
  const runMixed = (config: AssetConfig, months: number) =>
    runBacktest(generateMarketData(months), strategyNoRebalance, config, 'Mixed')

  it('uses cash first, then QQQ, then QLD, and is bankrupt only when all are gone', () => {
    const result = runMixed(createMixedConfig(200), 7)
    const holdings = result.history.map(({ cashBalance, shares }) => [
      cashBalance,
      shares.QQQ * 100,
      shares.QLD * 100,
    ])
    const expected = [
      [300, 300, 400],
      [100, 300, 400],
      [0, 200, 400],
      [0, 0, 400],
      [0, 0, 200],
      [0, 0, 0],
      [0, 0, 0],
    ]
    expected.forEach((row, month) =>
      row.forEach((value, asset) => expect(holdings[month][asset]).toBeCloseTo(value, 9)),
    )
    expect(result.bankruptcyDate).toBe('2020-07-01')
    expect(result.bankruptcyReason).toBe('ASSETS_DEPLETED')
  })

  it('records the forced sale and keeps it out of the return', () => {
    const result = runMixed(createMixedConfig(200), 3)
    expect(result.history[2].events.map((event) => event.description)).toContain(
      'Sell 1.00 QQQ @ 100.00',
    )
    expect(result.history[2].unitNav).toBeCloseTo(1, 12)
  })

  it('spreads a withdrawal that spans all three assets', () => {
    const { history } = runMixed(createMixedConfig(750), 2)
    expect(history[1].cashBalance).toBe(0)
    expect(history[1].shares.QQQ).toBe(0)
    expect(history[1].shares.QLD).toBeCloseTo(2.5, 12)
  })

  it('ignores the contribution allocation', () => {
    const plain = runMixed(createMixedConfig(200), 7)
    const weighted = { contributionQqqWeight: 20, contributionQldWeight: 80 }
    expect(runMixed({ ...createMixedConfig(200), ...weighted }, 7)).toEqual(plain)
  })

  it('withdraws yearly amounts in January, but not in the first month', () => {
    const config = { ...createMixedConfig(100), withdrawalIntervalMonths: 12 }
    const january = generateMarketData(12)
    const data = [...january, { ...january[0], date: '2021-01-01' }]
    const { history } = runBacktest(data, strategyNoRebalance, config, 'Yearly')
    expect(history[0].totalValue).toBeCloseTo(1000, 9)
    expect(history[11].totalValue).toBeCloseTo(1000, 9)
    expect(history[12].cashBalance).toBeCloseTo(200, 9)
  })

  it('records a contribution and a withdrawal of the same month separately', () => {
    const config = { ...createMixedConfig(50), contributionAmount: 80, contributionQqqWeight: 100 }
    const { history } = runMixed(config, 2)
    expect(history[1].cashBalance).toBeCloseTo(250, 9)
    expect(history[1].shares.QQQ).toBeCloseTo(3.8, 12)
    expect(history[1].unitNav).toBeCloseTo(1, 12)
    const flows = history[1].events.filter(({ type }) => type === 'DEPOSIT' || type === 'WITHDRAW')
    expect(flows.map(({ type, amount }) => [type, amount])).toEqual([
      ['DEPOSIT', 80],
      ['WITHDRAW', -50],
    ])
  })

  it('does not mistake a forced QLD sale for a QLD loss', () => {
    // The plan holds only QLD, which gains 20%. Smart Adjust must then take a third of that profit.
    const config = { ...createBaseConfig(), initialCapital: 1000, qldWeight: 100 }
    config.withdrawalAmount = 100
    const price = (date: string, qld: number): MarketDataRow => ({
      date,
      qqqClose: 100,
      qqqLow: 100,
      qldClose: qld,
      qldLow: qld,
    })
    const data = [price('2020-10-01', 100), price('2020-11-01', 100), price('2020-12-01', 120)]
    const result = runBacktest(data, strategySmart, config, 'Smart')
    // 9 shares at 120 less 100 sold leave 980: a profit of 180, although the value has dropped
    expect(result.history[2].cashBalance).toBeCloseTo(180 / 3, 9)
  })
})
