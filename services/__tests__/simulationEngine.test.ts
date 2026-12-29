import { describe, it, expect } from 'vitest'
import { runBacktest } from '../simulationEngine'
import {
  AssetConfig,
  MarketDataRow,
  SimulationResult,
  StrategyFunction,
  StrategyType,
} from '../../types'
import { MARKET_DATA } from '../../constants'
import { auditSimulationResult } from '../invariants'
import {
  calculateAnnualReturns,
  calculateMaxDrawdown,
  calculateMaxRecoveryTime,
  calculateSharpeRatio,
  calculateUlcerIndex,
  computeDrawdownSeries,
  MetricBasis,
} from '../financeMath'
import {
  getStrategyByType,
  strategyNoRebalance,
  strategyRebalance,
  strategySmart,
} from '../strategies'

const createBaseConfig = (): AssetConfig => ({
  initialCapital: 10000,
  contributionAmount: 1000,
  contributionIntervalMonths: 1,
  yearlyContributionMonth: 12,
  qqqWeight: 60,
  qldWeight: 40,
  contributionQqqWeight: 60,
  contributionQldWeight: 40,
  cashYieldAnnual: 0, // Set to 0 for simpler math in most tests
  leverage: {
    enabled: false,
    interestRate: 0,
    qqqPledgeRatio: 0.7,
    qldPledgeRatio: 0.0,
    cashPledgeRatio: 0.95,
    maxLtv: 100, // 100%
    withdrawType: 'PERCENT',
    withdrawValue: 0,
    inflationRate: 0,
    interestType: 'CAPITALIZED',
    ltvBasis: 'TOTAL_ASSETS',
  },
})

const generateMarketData = (
  months: number,
  qqqPrice: number = 100,
  qldPrice: number = 100,
): MarketDataRow[] => {
  const data: MarketDataRow[] = []
  for (let i = 0; i < months; i++) {
    const year = 2020 + Math.floor(i / 12)
    const month = (i % 12) + 1
    const dateStr = `${year}-${month.toString().padStart(2, '0')}-01`
    data.push({
      date: dateStr,
      qqqClose: qqqPrice,
      qqqLow: qqqPrice, // Use same price for simplicity in tests
      qldClose: qldPrice,
      qldLow: qldPrice, // Use same price for simplicity in tests
    })
  }
  return data
}

describe('simulationEngine - Comprehensive Matrix', () => {
  describe('DCA Patterns', () => {
    it('should handle positive DCA', () => {
      const config = createBaseConfig()
      config.initialCapital = 1000
      config.contributionAmount = 100
      const data = generateMarketData(3)
      const result = runBacktest(data, strategyNoRebalance, config, 'Test')
      expect(result.history[2].totalValue).toBe(1200)
    })

    it('should handle withdrawals', () => {
      const config = createBaseConfig()
      config.initialCapital = 1000
      config.contributionAmount = 0
      config.withdrawalAmount = 100
      const data = generateMarketData(3)
      const result = runBacktest(data, strategyNoRebalance, config, 'Test')
      expect(result.history[2].totalValue).toBe(800)
    })

    it('should respect spacing', () => {
      const config = createBaseConfig()
      config.initialCapital = 1000
      config.contributionAmount = 100
      config.contributionIntervalMonths = 12 // Yearly
      config.yearlyContributionMonth = 1 // January

      const data = generateMarketData(13)
      const result = runBacktest(data, strategyNoRebalance, config, 'Test')
      // Jan 0: Capital 1000.
      // Index 1..11: No DCA.
      // Index 12 (Jan next year): +100. Total 1100.
      expect(result.history[11].totalValue).toBe(1000)
      expect(result.history[12].totalValue).toBe(1100)
    })
  })

  describe('Leverage & Withdrawal', () => {
    it('should borrow fixed amount with inflation', () => {
      const config = createBaseConfig()
      config.contributionAmount = 0
      config.leverage = {
        enabled: true,
        withdrawType: 'FIXED',
        withdrawValue: 1000,
        interestRate: 0,
        inflationRate: 100,
        qqqPledgeRatio: 0.7,
        qldPledgeRatio: 0,
        cashPledgeRatio: 0.95,
        maxLtv: 100,
        interestType: 'CAPITALIZED',
        ltvBasis: 'TOTAL_ASSETS',
      }

      const data = generateMarketData(24)
      const result = runBacktest(data, strategyNoRebalance, config, 'Test')

      expect(result.history[0].debtBalance).toBe(1000)
      expect(result.history[12].debtBalance).toBe(3000)
    })

    it('should borrow percent of assets', () => {
      const config = createBaseConfig()
      config.initialCapital = 10000
      config.contributionAmount = 0
      config.leverage = {
        enabled: true,
        withdrawType: 'PERCENT',
        withdrawValue: 10,
        interestRate: 0,
        inflationRate: 0,
        qqqPledgeRatio: 0.7,
        qldPledgeRatio: 0,
        cashPledgeRatio: 0.95,
        maxLtv: 100,
        interestType: 'CAPITALIZED',
        ltvBasis: 'TOTAL_ASSETS',
      }

      const data = generateMarketData(1)
      const result = runBacktest(data, strategyNoRebalance, config, 'Test')
      expect(result.history[0].debtBalance).toBe(1000)
    })
  })

  describe('LTV Basis', () => {
    it('should use TOTAL_ASSETS correctly', () => {
      const config = createBaseConfig()
      config.initialCapital = 10000
      config.leverage = {
        enabled: true,
        ltvBasis: 'TOTAL_ASSETS',
        withdrawValue: 2000,
        withdrawType: 'FIXED',
        interestRate: 0,
        inflationRate: 0,
        qqqPledgeRatio: 0.7,
        qldPledgeRatio: 0,
        cashPledgeRatio: 0.95,
        maxLtv: 100,
        interestType: 'CAPITALIZED',
      }
      const data = generateMarketData(1)
      const result = runBacktest(data, strategyNoRebalance, config, 'Test')
      // Assets 10000, Debt 2000 => 20%
      expect(result.history[0].ltv).toBe(20)
    })

    it('should use COLLATERAL correctly', () => {
      const config = createBaseConfig()
      config.initialCapital = 10000
      config.qqqWeight = 100
      config.qldWeight = 0
      config.leverage = {
        enabled: true,
        ltvBasis: 'COLLATERAL',
        withdrawValue: 2000,
        withdrawType: 'FIXED',
        qqqPledgeRatio: 0.5,
        qldPledgeRatio: 0,
        cashPledgeRatio: 0.95,
        interestRate: 0,
        inflationRate: 0,
        maxLtv: 100,
        interestType: 'CAPITALIZED',
      }
      const data = generateMarketData(1)
      const result = runBacktest(data, strategyNoRebalance, config, 'Test')
      // Val QQQ = 10000. Collateral = 5000.
      // Debt = 2000. LTV = 40%
      expect(result.history[0].ltv).toBe(40)
    })

    it('clamps non-finite LTV overflow (subnormal cashPledgeRatio) to 9999 in engine and auditor', () => {
      const config = createBaseConfig()
      config.initialCapital = 10000
      config.contributionAmount = 0
      config.qqqWeight = 0
      config.qldWeight = 0
      config.leverage = {
        enabled: true,
        ltvBasis: 'COLLATERAL',
        withdrawValue: 1000,
        withdrawType: 'FIXED',
        qqqPledgeRatio: 0.7,
        qldPledgeRatio: 0,
        cashPledgeRatio: Number.MIN_VALUE, // 5e-324
        interestRate: 0,
        inflationRate: 0,
        maxLtv: 80,
        interestType: 'CAPITALIZED',
      }
      const data = generateMarketData(3)
      const result = runBacktest(data, strategyNoRebalance, config, 'LtvOverflow')

      expect(Number.isFinite(result.history[0].ltv)).toBe(true)
      expect(result.history[0].ltv).toBe(9999)
      expect(result.isBankrupt).toBe(true)
      expect(result.bankruptcyReason).toBe('LTV_EXCEEDED')
      expect(result.bankruptcyDate).toBe(data[0].date)
      expect(auditSimulationResult(data, config, result)).toEqual([])
    })
  })

  describe('Bankruptcy', () => {
    it('should trigger bankruptcy when LTV > maxLtv', () => {
      const config = createBaseConfig()
      config.initialCapital = 10000
      config.leverage = {
        enabled: true,
        maxLtv: 30, // 30%
        withdrawValue: 4000, // 4000 / 10000 = 40% LTV
        withdrawType: 'FIXED',
        interestRate: 0,
        inflationRate: 0,
        qqqPledgeRatio: 0.7,
        qldPledgeRatio: 0,
        cashPledgeRatio: 0.95,
        interestType: 'CAPITALIZED',
        ltvBasis: 'TOTAL_ASSETS',
      }
      const data = generateMarketData(1)
      const result = runBacktest(data, strategyNoRebalance, config, 'Test')
      expect(result.isBankrupt).toBe(true)
      expect(result.metrics.finalBalance).toBe(0)
    })
  })

  describe('January withdrawal larger than the account, with yearly rebalancing', () => {
    const row = (date: string): MarketDataRow => ({
      date,
      qqqClose: 500,
      qqqLow: 500,
      qldClose: 100,
      qldLow: 100,
    })
    const runWith = (withdrawalAmount: number, qqqWeight = 100, qldWeight = 0) => {
      const config: AssetConfig = {
        ...createBaseConfig(),
        initialCapital: 1000,
        contributionAmount: 0,
        withdrawalAmount,
        withdrawalIntervalMonths: 12,
        qqqWeight,
        qldWeight,
      }
      const data = [row('2020-12-01'), row('2021-01-01')]
      const result = runBacktest(data, strategyRebalance, config, 'Rebalance')
      expect(auditSimulationResult(data, config, result)).toEqual([])
      return result
    }
    const descriptions = (result: SimulationResult) =>
      result.history[1].events?.map((event) => event.description)

    it('sells only what is held and reports the real shortfall', () => {
      const result = runWith(1500)
      expect(result.bankruptcyReason).toBe('ASSETS_DEPLETED')
      expect(descriptions(result)).toEqual([
        'Recurring Withdrawal',
        'Sell 2.00 QQQ @ 500.00',
        '!!! BANKRUPTCY: Assets Depleted (short by 500.00) !!!',
      ])
    })

    it('does not hide a tiny shortfall in negative shares', () => {
      expect(runWith(1000.0004).isBankrupt).toBe(true)
    })

    it('stays solvent when the withdrawal takes exactly everything, or less', () => {
      expect(runWith(1000).isBankrupt).toBe(false)
      const partial = runWith(400, 50, 30).history[1]
      expect(partial.shares.QQQ * 500).toBeCloseTo(300, 8)
      expect(partial.shares.QLD * 100).toBeCloseTo(180, 8)
      expect(partial.cashBalance).toBeCloseTo(120, 8)
    })
  })

  describe('Interest Modes', () => {
    it('labels cash interest with the monthly rate it is paid at', () => {
      const config = { ...createBaseConfig(), qqqWeight: 0, qldWeight: 0, cashYieldAnnual: 12 }
      const result = runBacktest(generateMarketData(2), strategyNoRebalance, config, 'Cash')
      const interest = result.history[1].events?.find((event) => event.type === 'INTEREST_INC')
      expect(interest?.amount).toBeCloseTo(94.89, 2)
      expect(interest?.description).toBe('Cash Interest (+0.95%)')
    })

    it('MATURITY (Simple)', () => {
      const config = createBaseConfig()
      config.contributionAmount = 0
      config.leverage = {
        enabled: true,
        interestRate: 120,
        interestType: 'MATURITY',
        withdrawType: 'FIXED',
        withdrawValue: 1000,
        qqqPledgeRatio: 0.7,
        qldPledgeRatio: 0,
        cashPledgeRatio: 0.95,
        maxLtv: 100,
        inflationRate: 0,
        ltvBasis: 'TOTAL_ASSETS',
      }

      const data = generateMarketData(3)
      const result = runBacktest(data, strategyNoRebalance, config, 'Test')
      expect(result.history[1].accruedInterest).toBeGreaterThan(1)
      expect(result.history[1].debtBalance).toBe(1000)
    })

    it('CAPITALIZED (Compound)', () => {
      const config = createBaseConfig()
      config.contributionAmount = 0
      config.leverage = {
        enabled: true,
        interestRate: 120,
        interestType: 'CAPITALIZED',
        withdrawType: 'FIXED',
        withdrawValue: 1000,
        qqqPledgeRatio: 0.7,
        qldPledgeRatio: 0,
        cashPledgeRatio: 0.95,
        maxLtv: 100,
        inflationRate: 0,
        ltvBasis: 'TOTAL_ASSETS',
      }

      const data = generateMarketData(3)
      const result = runBacktest(data, strategyNoRebalance, config, 'Test')
      expect(result.history[1].debtBalance).toBeGreaterThan(1000)
    })

    it('MONTHLY (Pay from cash)', () => {
      const config = createBaseConfig()
      config.initialCapital = 10000
      config.contributionAmount = 0
      config.qqqWeight = 0
      config.qldWeight = 0
      config.leverage = {
        enabled: true,
        interestRate: 120,
        interestType: 'MONTHLY',
        withdrawType: 'FIXED',
        withdrawValue: 1000,
        qqqPledgeRatio: 0.7,
        qldPledgeRatio: 0,
        cashPledgeRatio: 0.95,
        maxLtv: 100,
        inflationRate: 0,
        ltvBasis: 'TOTAL_ASSETS',
      }

      const data = generateMarketData(3)
      const result = runBacktest(data, strategyNoRebalance, config, 'Test')
      expect(result.history[1].cashBalance).toBeLessThan(10000)
    })
  })

  describe('Strategies', () => {
    it('Yearly Rebalance', () => {
      const config = createBaseConfig()
      const data = generateMarketData(14)
      data[1].qqqClose = 200 // Skew
      const result = runBacktest(data, strategyRebalance, config, 'Test')
      const state = result.history[12]
      const qqqVal = state.shares.QQQ * 100
      const qldVal = state.shares.QLD * 100
      expect(qqqVal / (qqqVal + qldVal)).toBeCloseTo(0.6, 2)
    })

    it('Smart Adjust', () => {
      const config = createBaseConfig()
      config.initialCapital = 10000
      const data = generateMarketData(13)
      data[11].qldClose = 200 // Profit target
      const result = runBacktest(data, strategySmart, config, 'Test')
      expect(result.history[11].strategyMemory.lastAction).toMatch(/Sold Profit/)
    })
  })

  describe('Task 4 Hardening: Explicit Ledger, Dual Valuation & N-1 Horizon', () => {
    it('returns safe empty SimulationResult when marketData is empty', () => {
      const config = createBaseConfig()
      const result = runBacktest([], strategyNoRebalance, config, 'Empty', '#123456')

      expect(result.strategyName).toBe('Empty')
      expect(result.color).toBe('#123456')
      expect(result.isLeveraged).toBe(false)
      expect(result.history).toEqual([])
      expect(result.isBankrupt).toBe(false)
      expect(result.bankruptcyDate).toBeNull()
      expect(result.bankruptcyReason).toBeNull()
      expect(result.metrics).toEqual({
        finalBalance: 0,
        cagr: 0,
        maxDrawdown: 0,
        sharpeRatio: 0,
        irr: 0,
        realFinalBalance: 0,
        worstYearReturn: 0,
        maxRecoveryMonths: 0,
        calmarRatio: 0,
        painIndex: 0,
        inflationRate: 0,
      })
    })

    it('handles single-month backtest (N = 1) with zero CAGR, IRR, Sharpe and no NaN', () => {
      const config = createBaseConfig()
      config.contributionAmount = 0
      const data = generateMarketData(1)
      const result = runBacktest(data, strategyNoRebalance, config, 'Single')

      expect(result.metrics.cagr).toBe(0)
      expect(result.metrics.irr).toBe(0)
      expect(result.metrics.sharpeRatio).toBe(0)
      expect(Number.isNaN(result.metrics.cagr)).toBe(false)
      expect(Number.isNaN(result.metrics.irr)).toBe(false)
      expect(Number.isNaN(result.metrics.sharpeRatio)).toBe(false)
      expect(result.bankruptcyReason).toBeNull()
    })

    it('performs zero borrowing and returns finite metrics for zero-collateral leverage (100% QLD, qldPledgeRatio = 0)', () => {
      const config = createBaseConfig()
      config.initialCapital = 10000
      config.contributionAmount = 0
      config.qqqWeight = 0
      config.qldWeight = 100
      config.leverage = {
        enabled: true,
        interestRate: 5,
        qqqPledgeRatio: 0.7,
        qldPledgeRatio: 0,
        cashPledgeRatio: 0.95,
        maxLtv: 60,
        withdrawType: 'FIXED',
        withdrawValue: 1000,
        inflationRate: 0,
        interestType: 'CAPITALIZED',
        ltvBasis: 'COLLATERAL',
      }
      const data = generateMarketData(12)
      const result = runBacktest(data, strategyNoRebalance, config, 'ZeroCollateral')

      expect(result.isBankrupt).toBe(false)
      expect(result.bankruptcyReason).toBeNull()
      expect(result.history.every((s) => s.debtBalance === 0 && s.ltv === 0)).toBe(true)
      expect(Number.isFinite(result.metrics.cagr)).toBe(true)
      expect(Number.isFinite(result.metrics.irr)).toBe(true)
      expect(Number.isFinite(result.metrics.sharpeRatio)).toBe(true)
      expect(Number.isFinite(result.metrics.maxDrawdown)).toBe(true)
    })

    it('uses N - 1 elapsed-time horizon for CAGR, IRR, and realFinalBalance', () => {
      const config = createBaseConfig()
      config.initialCapital = 1000
      config.contributionAmount = 0
      config.qqqWeight = 100
      config.qldWeight = 0
      config.leverage.inflationRate = 10

      const data: MarketDataRow[] = Array.from({ length: 12 }, (_, i) => {
        const price = 100 * Math.pow(1.01, i)
        return {
          date: `2020-${(i + 1).toString().padStart(2, '0')}-01`,
          qqqClose: price,
          qqqLow: price,
          qldClose: price,
          qldLow: price,
        }
      })

      const result = runBacktest(data, strategyNoRebalance, config, 'Horizon')
      const expectedAnnualized = (Math.pow(1.01, 12) - 1) * 100
      const expectedReal = (1000 * Math.pow(1.01, 11)) / Math.pow(1.1, 11 / 12)

      expect(result.metrics.cagr).toBeCloseTo(expectedAnnualized, 6)
      expect(Math.abs(result.metrics.irr - result.metrics.cagr)).toBeLessThanOrEqual(
        1e-6 * Math.max(1, Math.abs(result.metrics.cagr)),
      )
      expect(result.metrics.realFinalBalance).toBeCloseTo(expectedReal, 6)
    })

    it('merges final-month DCA with terminal equity at t = N - 1 so flat-price IRR is 0', () => {
      const config = createBaseConfig()
      config.initialCapital = 1000
      config.contributionAmount = 100
      config.contributionIntervalMonths = 1
      config.qqqWeight = 0
      config.qldWeight = 0
      config.contributionQqqWeight = 0
      config.contributionQldWeight = 0
      config.cashYieldAnnual = 0

      const data = generateMarketData(12)
      const result = runBacktest(data, strategyNoRebalance, config, 'FinalDCA')

      expect(result.metrics.finalBalance).toBe(2100)
      expect(Math.abs(result.metrics.irr)).toBeLessThanOrEqual(1e-6)
    })

    it('uses min(low, close) for LTV while using close for totalValue, beta, and PERCENT borrow base', () => {
      const config = createBaseConfig()
      config.initialCapital = 10000
      config.contributionAmount = 0
      config.qqqWeight = 100
      config.qldWeight = 0
      config.leverage = {
        enabled: true,
        interestRate: 0,
        qqqPledgeRatio: 0.7,
        qldPledgeRatio: 0,
        cashPledgeRatio: 0.95,
        maxLtv: 100,
        withdrawType: 'PERCENT',
        withdrawValue: 10,
        inflationRate: 0,
        interestType: 'CAPITALIZED',
        ltvBasis: 'TOTAL_ASSETS',
      }

      const data: MarketDataRow[] = [
        { date: '2020-01-01', qqqClose: 100, qqqLow: 80, qldClose: 100, qldLow: 80 },
        { date: '2020-02-01', qqqClose: 100, qqqLow: 120, qldClose: 100, qldLow: 120 },
      ]

      const result = runBacktest(data, strategyNoRebalance, config, 'DualVal')

      // Month 0: PERCENT borrow on Close (10,000 * 10% = 1,000); LTV on Low (1,000 / 8,000 = 12.5%)
      expect(result.history[0].debtBalance).toBeCloseTo(1000, 8)
      expect(result.history[0].ltv).toBeCloseTo(12.5, 8)
      expect(result.history[0].totalValue).toBeCloseTo(9000, 8)
      expect(result.history[0].beta).toBeCloseTo(10000 / 9000, 8)

      // Month 1: corrupted qqqLow (120) > qqqClose (100) clamps to min(low, close) = 100
      expect(result.history[1].ltv).toBeCloseTo(10, 8)
      expect(result.history[1].totalValue).toBeCloseTo(9000, 8)
    })

    it('passes (finalBalance, inflationRate, years) to calculateRealValue', () => {
      const config = createBaseConfig()
      config.initialCapital = 121
      config.contributionAmount = 0
      config.qqqWeight = 0
      config.qldWeight = 0
      config.cashYieldAnnual = 0
      config.leverage.inflationRate = 10

      const data = generateMarketData(25) // 24 elapsed months = 2 years
      const result = runBacktest(data, strategyNoRebalance, config, 'RealVal')

      expect(result.metrics.realFinalBalance).toBeCloseTo(100, 6)
    })

    it('triggers MATURITY bankruptcy when debtBalance + accruedInterest exceeds maxLtv', () => {
      const config = createBaseConfig()
      config.initialCapital = 10000
      config.contributionAmount = 0
      config.qqqWeight = 0
      config.qldWeight = 0
      config.leverage = {
        enabled: true,
        interestRate: 120,
        interestType: 'MATURITY',
        withdrawType: 'FIXED',
        withdrawValue: 4900, // 49% < 50% maxLtv on principal alone
        qqqPledgeRatio: 0.7,
        qldPledgeRatio: 0,
        cashPledgeRatio: 0.95,
        maxLtv: 50,
        inflationRate: 0,
        ltvBasis: 'TOTAL_ASSETS',
      }

      const data = generateMarketData(3)
      const result = runBacktest(data, strategyNoRebalance, config, 'MaturityBreak')

      expect(result.isBankrupt).toBe(true)
      expect(result.bankruptcyReason).toBe('LTV_EXCEEDED')
      expect(result.bankruptcyDate).toBe('2020-02-01')
      expect(result.history[1].debtBalance).toBe(0)
      expect(result.history[1].accruedInterest).toBe(0)
      expect(result.history[1].ltv).toBeGreaterThan(50)
    })

    it('handles Month-0 LTV bankruptcy with zeroed balance sheet and preserved breaching ltv', () => {
      const config = createBaseConfig()
      config.initialCapital = 10000
      config.contributionAmount = 0
      config.qqqWeight = 100
      config.qldWeight = 0
      config.leverage = {
        enabled: true,
        maxLtv: 30,
        withdrawValue: 4000,
        withdrawType: 'FIXED',
        interestRate: 0,
        inflationRate: 0,
        qqqPledgeRatio: 0.7,
        qldPledgeRatio: 0,
        cashPledgeRatio: 0.95,
        interestType: 'CAPITALIZED',
        ltvBasis: 'TOTAL_ASSETS',
      }

      const data = generateMarketData(3)
      const result = runBacktest(data, strategyNoRebalance, config, 'Month0Bankrupt')

      expect(result.isBankrupt).toBe(true)
      expect(result.bankruptcyReason).toBe('LTV_EXCEEDED')
      expect(result.bankruptcyDate).toBe('2020-01-01')
      expect(result.metrics.finalBalance).toBe(0)
      expect(result.metrics.maxDrawdown).toBe(100)
      expect(result.metrics.calmarRatio).toBe(-100)
      expect(result.metrics.cagr).toBe(-100)
      expect(result.metrics.irr).toBe(-100)
      expect(result.metrics.painIndex).toBe(100)
      expect(result.metrics.worstYearReturn).toBe(-100)
      expect(result.metrics.sharpeRatio).toBe(0)
      expect(result.history[0].shares).toEqual({ QQQ: 0, QLD: 0 })
      expect(result.history[0].cashBalance).toBe(0)
      expect(result.history[0].debtBalance).toBe(0)
      expect(result.history[0].accruedInterest).toBe(0)
      expect(result.history[0].totalValue).toBe(0)
      expect(result.history[0].beta).toBe(0)
      expect(result.history[0].ltv).toBeCloseTo(40, 8)
      expect(
        result.history[0].events.some((e) => e.description.includes('MARGIN CALL / LIQUIDATION')),
      ).toBe(true)
      // Absorbed subsequent month resets ltv to 0
      expect(result.history[1].ltv).toBe(0)
      expect(result.history[1].totalValue).toBe(0)
    })

    it('records explicit WITHDRAW events and accrues cash interest below $0.01', () => {
      const config = createBaseConfig()
      config.initialCapital = 100
      config.contributionAmount = 0
      config.withdrawalAmount = 10
      config.contributionIntervalMonths = 1
      config.qqqWeight = 0
      config.qldWeight = 0
      config.contributionQqqWeight = 0
      config.contributionQldWeight = 0
      config.cashYieldAnnual = 0.05 // ~0.00416/mo on $100 (< $0.01)

      const data = generateMarketData(2)
      const result = runBacktest(data, strategyNoRebalance, config, 'SmallInterest')

      const expectedRate = Math.pow(1 + 0.05 / 100, 1 / 12) - 1
      const expectedInterest = 100 * expectedRate
      expect(expectedInterest).toBeLessThan(0.01)
      expect(result.history[1].cashBalance).toBeCloseTo(100 + expectedInterest - 10, 10)
      expect(result.history[1].events.some((e) => e.type === 'INTEREST_INC')).toBe(true)
      expect(result.history[1].events.some((e) => e.type === 'WITHDRAW' && e.amount === -10)).toBe(
        true,
      )
    })

    it('includes leverage borrowing withdrawals as positive inflows in investor cash-flow IRR', () => {
      const config = createBaseConfig()
      config.initialCapital = 10000
      config.contributionAmount = 0
      config.qqqWeight = 0
      config.qldWeight = 0
      config.cashYieldAnnual = 0
      config.leverage = {
        enabled: true,
        interestRate: 0,
        qqqPledgeRatio: 0.7,
        qldPledgeRatio: 0,
        cashPledgeRatio: 0.95,
        maxLtv: 100,
        withdrawType: 'FIXED',
        withdrawValue: 1000,
        inflationRate: 0,
        interestType: 'CAPITALIZED',
        ltvBasis: 'TOTAL_ASSETS',
      }

      // 13 snapshots: Jan 2020 borrows 1000, Jan 2021 borrows 1000 -> total debt 2000, equity 8000
      // Cash flows: t=0: -10000 + 1000 = -9000, t=12: +1000 + 8000 = +9000 => IRR = 0
      const data = generateMarketData(13)
      const result = runBacktest(data, strategyNoRebalance, config, 'BorrowIRR')

      expect(Math.abs(result.metrics.irr)).toBeLessThanOrEqual(1e-6)
    })

    it('honors yearlyContributionMonth on non-January start for investor cash-flow IRR', () => {
      const config = createBaseConfig()
      config.initialCapital = 10000
      config.contributionAmount = 1000
      config.contributionIntervalMonths = 12
      config.yearlyContributionMonth = 12
      config.qqqWeight = 0
      config.qldWeight = 0
      config.contributionQqqWeight = 0
      config.contributionQldWeight = 0
      config.cashYieldAnnual = 12

      // Start July 2020 through July 2021 (13 snapshots); yearly deposit occurs at index 5 (Dec 2020)
      const data: MarketDataRow[] = Array.from({ length: 13 }, (_, i) => {
        const year = 2020 + Math.floor((6 + i) / 12)
        const month = ((6 + i) % 12) + 1
        return {
          date: `${year}-${month.toString().padStart(2, '0')}-01`,
          qqqClose: 100,
          qqqLow: 100,
          qldClose: 100,
          qldLow: 100,
        }
      })

      const result = runBacktest(data, strategyNoRebalance, config, 'NonJanYearly')
      expect(result.metrics.irr).toBeCloseTo(12, 5)
    })

    it('produces finite metrics when initialCapital is 0 with positive monthly DCA', () => {
      const config = createBaseConfig()
      config.initialCapital = 0
      config.contributionAmount = 500
      config.contributionIntervalMonths = 1
      config.qqqWeight = 100
      config.qldWeight = 0
      config.contributionQqqWeight = 100
      config.contributionQldWeight = 0

      const data: MarketDataRow[] = Array.from({ length: 12 }, (_, i) => {
        const price = 100 * Math.pow(1.01, i)
        return {
          date: `2020-${(i + 1).toString().padStart(2, '0')}-01`,
          qqqClose: price,
          qqqLow: price,
          qldClose: price,
          qldLow: price,
        }
      })

      const result = runBacktest(data, strategyNoRebalance, config, 'ZeroInit')
      expect(Number.isFinite(result.metrics.irr)).toBe(true)
      expect(Number.isFinite(result.metrics.sharpeRatio)).toBe(true)
      expect(Number.isFinite(result.metrics.maxDrawdown)).toBe(true)
      expect(Number.isFinite(result.metrics.cagr)).toBe(true)
      // First deposit lands at index 1 (QQQ +1%/mo afterwards), so TWR CAGR is the pure price CAGR
      expect(result.metrics.cagr).toBeCloseTo((Math.pow(1.01, 12) - 1) * 100, 8)
      expect(result.metrics.maxDrawdown).toBe(0)
      expect(result.metrics.irr).toBeGreaterThan(0)
    })

    it('leaves events empty in fast mode while matching full mode bit-for-bit on numeric outputs', () => {
      const config = createBaseConfig()
      config.initialCapital = 10000
      config.contributionAmount = 200
      config.leverage = {
        enabled: true,
        interestRate: 5,
        qqqPledgeRatio: 0.7,
        qldPledgeRatio: 0,
        cashPledgeRatio: 0.95,
        maxLtv: 80,
        withdrawType: 'FIXED',
        withdrawValue: 300,
        inflationRate: 2,
        interestType: 'MONTHLY',
        ltvBasis: 'TOTAL_ASSETS',
      }

      const data = generateMarketData(18)
      const full = runBacktest(data, strategyRebalance, config, 'Mode', '#000000', {
        recordEvents: true,
      })
      const fast = runBacktest(data, strategyRebalance, config, 'Mode', '#000000', {
        recordEvents: false,
      })

      expect(full.history.some((s) => s.events.length > 0)).toBe(true)
      expect(fast.history.every((s) => s.events.length === 0)).toBe(true)
      expect(fast.isBankrupt).toBe(full.isBankrupt)
      expect(fast.bankruptcyDate).toBe(full.bankruptcyDate)
      expect(fast.bankruptcyReason).toBe(full.bankruptcyReason)
      expect(fast.metrics).toEqual(full.metrics)
      expect(fast.history.map((s) => ({ ...s, events: [] }))).toEqual(
        full.history.map((s) => ({ ...s, events: [] })),
      )
    })
  })

  describe('Unit NAV (TWR) accounting', () => {
    const createCashConfig = (): AssetConfig => ({
      ...createBaseConfig(),
      contributionAmount: 0,
      qqqWeight: 0,
      qldWeight: 0,
      contributionQqqWeight: 0,
      contributionQldWeight: 0,
    })

    const createQqqConfig = (): AssetConfig => ({
      ...createBaseConfig(),
      contributionAmount: 0,
      qqqWeight: 100,
      qldWeight: 0,
      contributionQqqWeight: 100,
      contributionQldWeight: 0,
    })

    const enableLeverage = (
      config: AssetConfig,
      overrides: Partial<AssetConfig['leverage']>,
    ): AssetConfig => ({
      ...config,
      leverage: {
        ...config.leverage,
        enabled: true,
        withdrawType: 'FIXED',
        maxLtv: 150,
        ...overrides,
      },
    })

    // One row per price; dates advance monthly from the given start
    const marketFromPrices = (
      prices: number[],
      startYear = 2020,
      startMonth = 1,
    ): MarketDataRow[] =>
      prices.map((price, i) => {
        const monthOffset = startMonth - 1 + i
        const year = startYear + Math.floor(monthOffset / 12)
        const month = (monthOffset % 12) + 1
        return {
          date: `${year}-${month.toString().padStart(2, '0')}-01`,
          qqqClose: price,
          qqqLow: price,
          qldClose: price,
          qldLow: price,
        }
      })

    const navOf = (result: SimulationResult): number[] => result.history.map((s) => s.unitNav)
    const unitsOf = (result: SimulationResult): number[] => result.history.map((s) => s.units)

    const expectClose = (actual: number, expected: number, relTol = 1e-9) => {
      expect(Math.abs(actual - expected)).toBeLessThanOrEqual(
        relTol * Math.max(1, Math.abs(expected)),
      )
    }

    it('keeps every TWR metric at exactly 0 for 0% cash with monthly withdrawals', () => {
      const config = createCashConfig()
      config.initialCapital = 1000000
      config.withdrawalAmount = 2000
      const data = generateMarketData(36)
      const result = runBacktest(data, strategyNoRebalance, config, 'CashWithdraw')

      expect(result.isBankrupt).toBe(false)
      for (const state of result.history) {
        expect(state.unitNav).toBe(1)
        expect(state.units).toBe(state.totalValue)
      }
      expect(result.metrics).toMatchObject({
        cagr: 0,
        maxDrawdown: 0,
        painIndex: 0,
        worstYearReturn: 0,
        maxRecoveryMonths: 0,
        sharpeRatio: 0,
        calmarRatio: 0,
      })
      expect(Math.abs(result.metrics.irr)).toBeLessThanOrEqual(1e-6) // iterative solver tolerance
      expect(result.metrics.finalBalance).toBe(1000000 - 2000 * 35)
      expect(auditSimulationResult(data, config, result)).toEqual([])
    })

    it.each([0, 2000, -2000])(
      'reports 4%% CAGR and zero Sharpe for 4%% cash with a monthly flow of %d',
      (flow) => {
        const config = createCashConfig()
        config.initialCapital = 1000000
        config.contributionAmount = Math.max(0, flow)
        config.withdrawalAmount = Math.max(0, -flow)
        config.cashYieldAnnual = 4
        const data = generateMarketData(121)
        const result = runBacktest(data, strategyNoRebalance, config, 'CashYield')

        expect(result.isBankrupt).toBe(false)
        expect(result.metrics.sharpeRatio).toBe(0)
        expect(result.metrics.maxDrawdown).toBe(0)
        expect(result.metrics.painIndex).toBe(0)
        expect(result.metrics.maxRecoveryMonths).toBe(0)
        expect(Math.abs(result.metrics.cagr - 4)).toBeLessThanOrEqual(1e-6)
        expect(Math.abs(result.metrics.irr - 4)).toBeLessThanOrEqual(1e-6)
      },
    )

    const allStrategies: StrategyType[] = [
      'NO_REBALANCE',
      'REBALANCE',
      'SMART',
      'FLEXIBLE_1',
      'FLEXIBLE_2',
    ]

    it.each(allStrategies)(
      'matches account equity on every metric without external flows (%s)',
      (strategyType) => {
        const config = createBaseConfig()
        config.initialCapital = 250000
        config.contributionAmount = 0
        config.qqqWeight = 40
        config.qldWeight = 40
        config.cashYieldAnnual = 2
        config.annualExpenseAmount = 5000
        config.cashCoverageYears = 5
        const data = MARKET_DATA.slice(0, 144)
        const result = runBacktest(data, getStrategyByType(strategyType), config, strategyType)

        expect(result.isBankrupt).toBe(false)
        for (const state of result.history) {
          expectClose(state.unitNav, state.totalValue / config.initialCapital)
        }

        const both = (fn: (basis: MetricBasis) => number): void => {
          expectClose(fn('unitNav'), fn('totalValue'))
        }
        both((basis) => calculateMaxDrawdown(result.history, basis))
        both((basis) => calculateSharpeRatio(result.history, config.cashYieldAnnual, basis))
        both((basis) => calculateUlcerIndex(result.history, basis))
        expect(calculateMaxRecoveryTime(result.history, 'unitNav')).toBe(
          calculateMaxRecoveryTime(result.history, 'totalValue'),
        )
        const navYears = calculateAnnualReturns(result.history, 'unitNav')
        const equityYears = calculateAnnualReturns(result.history, 'totalValue')
        expect(navYears.map((y) => y.year)).toEqual(equityYears.map((y) => y.year))
        navYears.forEach((y, i) => expectClose(y.return, equityYears[i].return))

        expectClose(result.metrics.cagr, result.metrics.irr, 1e-6)
        expect(result.metrics.maxDrawdown).toBe(calculateMaxDrawdown(result.history, 'unitNav'))
      },
    )

    it('freezes NAV before the first yearly deposit and compounds afterwards', () => {
      const config = createQqqConfig()
      config.initialCapital = 0
      config.contributionAmount = 1000
      config.contributionIntervalMonths = 12
      config.yearlyContributionMonth = 12
      const data = marketFromPrices(Array.from({ length: 36 }, (_, i) => 100 * Math.pow(1.01, i)))
      const result = runBacktest(data, strategyNoRebalance, config, 'YearlyDca')

      expect(navOf(result).slice(0, 12)).toEqual(new Array(12).fill(1))
      expect(result.history[11].units).toBeCloseTo(1000, 8)
      expect(result.history[12].unitNav).toBeCloseTo(1.01, 12)
      expect(result.metrics.cagr).toBeCloseTo((Math.pow(1.01, 12) - 1) * 100, 8)
      expect(result.metrics.maxDrawdown).toBe(0)
      // Constant returns: idle months must not add fake 0% samples that create volatility
      expect(result.metrics.sharpeRatio).toBe(0)
    })

    it('returns zero metrics when the first deposit lands in the last month or never', () => {
      const config = createQqqConfig()
      config.initialCapital = 0
      config.contributionIntervalMonths = 2
      const data = marketFromPrices([100, 110, 120])

      for (const amount of [1000, 0]) {
        config.contributionAmount = amount
        const result = runBacktest(data, strategyNoRebalance, config, 'LateFunding')
        expect(result.history[2].totalValue).toBeCloseTo(amount, 8)
        expect(navOf(result)).toEqual([1, 1, 1])
        expect(result.metrics).toMatchObject({
          cagr: 0,
          sharpeRatio: 0,
          maxDrawdown: 0,
          painIndex: 0,
          maxRecoveryMonths: 0,
          calmarRatio: 0,
        })
      }
    })

    it.each(['MONTHLY', 'MATURITY', 'CAPITALIZED'] as const)(
      'treats borrowing as a redemption and loan interest as a loss (%s)',
      (interestType) => {
        // Flat prices, 0% interest: borrowing at month 0 and in January must not move NAV
        const flatConfig = enableLeverage(createQqqConfig(), {
          withdrawValue: 2000,
          interestRate: 0,
          interestType,
        })
        const flat = runBacktest(
          marketFromPrices([100, 100, 100, 100], 2020, 11),
          strategyNoRebalance,
          flatConfig,
          'FlatBorrow',
        )
        expect(navOf(flat)).toEqual([1, 1, 1, 1])
        expect(unitsOf(flat)).toEqual([8000, 8000, 6000, 6000])

        // 12% loan interest on 2,000 debt over 8,000 equity (50% QQQ / 50% cash, 0% yield)
        const ratedConfig = enableLeverage(
          { ...createQqqConfig(), qqqWeight: 50 },
          { withdrawValue: 2000, interestRate: 12, interestType },
        )
        const rated = runBacktest(
          marketFromPrices([100, 100, 110]),
          strategyNoRebalance,
          ratedConfig,
          'RatedBorrow',
        )
        const interest = 2000 * (Math.pow(1.12, 1 / 12) - 1)
        expect(rated.history[1].unitNav).toBeCloseTo((8000 - interest) / 8000, 12)

        // Next month: +10% on 5,000 QQQ, amplified by assets / equity, less that month's interest
        const prev = rated.history[1]
        const nextInterest = prev.debtBalance * (Math.pow(1.12, 1 / 12) - 1)
        expect(rated.history[2].unitNav / prev.unitNav).toBeCloseTo(
          1 + (500 - nextInterest) / prev.totalValue,
          12,
        )
      },
    )

    it('zeroes NAV, units and all metrics on Month-0 bankruptcy', () => {
      const data = generateMarketData(6)
      const ltvConfig = enableLeverage(createQqqConfig(), { withdrawValue: 9000, maxLtv: 80 })
      const drainCash: StrategyFunction = (state, row) => ({
        ...state,
        date: row.date,
        cashBalance: -100,
      })

      const runs = [
        runBacktest(data, strategyNoRebalance, ltvConfig, 'Month0Ltv'),
        runBacktest(data, drainCash, createCashConfig(), 'Month0Cash'),
      ]
      expect(runs.map((r) => r.bankruptcyReason)).toEqual(['LTV_EXCEEDED', 'ASSETS_DEPLETED'])
      for (const result of runs) {
        expect(result.bankruptcyDate).toBe(data[0].date)
        expect(navOf(result)).toEqual(new Array(6).fill(0))
        expect(unitsOf(result)).toEqual(new Array(6).fill(0))
        expect(result.metrics).toMatchObject({
          cagr: -100,
          maxDrawdown: 100,
          painIndex: 100,
          worstYearReturn: -100,
          calmarRatio: -100,
          maxRecoveryMonths: 5,
          sharpeRatio: 0,
        })
        expect(computeDrawdownSeries(result.history)).toEqual(new Array(6).fill(-100))
        expect(calculateAnnualReturns(result.history)[0].return).toBe(-100)
      }
    })

    it('zeroes NAV and units from the month of a mid-run bankruptcy whatever the reason', () => {
      const cashConfig = { ...createCashConfig(), initialCapital: 1000, withdrawalAmount: 400 }
      const sharesConfig = { ...createQqqConfig(), initialCapital: 1000, withdrawalAmount: 400 }
      const ltvConfig = enableLeverage(createQqqConfig(), { withdrawValue: 5000, maxLtv: 80 })
      const flat = generateMarketData(6)
      const crash = marketFromPrices([100, 100, 100, 50, 60, 70])

      const runs = [
        runBacktest(flat, strategyNoRebalance, cashConfig, 'NegativeCash'),
        runBacktest(flat, strategyNoRebalance, sharesConfig, 'NegativeShares'),
        runBacktest(crash, strategyNoRebalance, ltvConfig, 'LtvExceeded'),
      ]
      expect(runs.map((r) => r.bankruptcyReason)).toEqual([
        'ASSETS_DEPLETED',
        'ASSETS_DEPLETED',
        'LTV_EXCEEDED',
      ])
      for (const result of runs) {
        expect(navOf(result)).toEqual([1, 1, 1, 0, 0, 0])
        expect(unitsOf(result).slice(3)).toEqual([0, 0, 0])
        // Samples are [0, 0, -1]; the 0 -> 0 months after bankruptcy are skipped
        const expectedSharpe = (-1 / 3) * 12 * (1 / (Math.sqrt(2 / 9) * Math.sqrt(12)))
        expect(result.metrics.sharpeRatio).toBeCloseTo(expectedSharpe, 10)
        expect(result.metrics.calmarRatio).toBe(-100)
        expect(result.metrics.worstYearReturn).toBe(-100)
      }
    })

    it('freezes NAV while a debt-free account is empty and resumes after refunding', () => {
      // Test-only strategy: withdraw everything at month 2, stay empty, re-deposit 500 at month 5.
      // External flows here differ from the config calendar, so this run is not audited.
      const emptyThenRefund: StrategyFunction = (state, row, _config, index) => {
        const next = { ...state, date: row.date }
        if (index === 0) next.cashBalance = 1000
        if (index === 2) next.cashBalance = 0
        if (index === 5) next.cashBalance = 500
        return next
      }
      const config = createCashConfig()
      config.initialCapital = 1000
      config.cashYieldAnnual = 12
      const result = runBacktest(generateMarketData(8), emptyThenRefund, config, 'Refund')

      const growth = Math.pow(1.12, 1 / 12)
      const nav = navOf(result)
      expect(nav[2]).toBeCloseTo(growth ** 2, 12)
      expect(nav.slice(3, 6)).toEqual([nav[2], nav[2], nav[2]])
      expect(unitsOf(result).slice(2, 5)).toEqual([0, 0, 0])
      expect(result.history[5].units).toBeCloseTo(500 / nav[2], 10)
      expect(nav[7]).toBeCloseTo(growth ** 4, 12)
      expect(result.metrics.maxDrawdown).toBe(0)
      // Every active month earns the same rate, so counting an idle month would add volatility
      expect(result.metrics.sharpeRatio).toBe(0)
    })

    describe('surviving wipeout (maxLtv = 150)', () => {
      const expectWipedFrom = (result: SimulationResult, month: number): void => {
        expect(result.isBankrupt).toBe(false)
        result.history.forEach((state, i) => {
          if (i < month) {
            expect(state.unitNav).toBeGreaterThan(0)
          } else {
            expect(state.unitNav).toBe(0)
            expect(state.units).toBe(0)
          }
        })
        expect(result.metrics.maxDrawdown).toBe(100)
        expect(result.metrics.cagr).toBe(-100)
        expect(result.metrics.calmarRatio).toBe(-1)
        expect(result.metrics.worstYearReturn).toBe(-100)
      }

      it('wipes out in month 0 and stays at 0 after equity turns positive', () => {
        const config = enableLeverage(createQqqConfig(), { withdrawValue: 12000 })
        const data = marketFromPrices([100, 150, 160])
        const result = runBacktest(data, strategyNoRebalance, config, 'Month0Wipeout')

        expect(result.history[1].totalValue).toBeGreaterThan(0)
        expectWipedFrom(result, 0)
        expect(result.metrics.painIndex).toBe(100)
        expect(result.metrics.maxRecoveryMonths).toBe(2)
      })

      it('wipes out in the same month as a mid-run borrow', () => {
        // Borrows 6,000 in Nov and again in Jan (index 2): 10,000 assets vs 12,000 debt
        const config = enableLeverage(createQqqConfig(), { withdrawValue: 6000 })
        const data = marketFromPrices([100, 100, 100, 150, 160], 2020, 11)
        const result = runBacktest(data, strategyNoRebalance, config, 'MidRunWipeout')

        expect(result.history[2].totalValue).toBe(0)
        expect(result.history[3].totalValue).toBeGreaterThan(0)
        expectWipedFrom(result, 2)
      })

      it('wipes out when only the last month reaches zero equity', () => {
        const config = enableLeverage(createQqqConfig(), { withdrawValue: 6000 })
        const data = marketFromPrices([100, 100, 100], 2020, 11)
        const result = runBacktest(data, strategyNoRebalance, config, 'LastMonthWipeout')

        expectWipedFrom(result, 2)
      })

      it('wipes out on a market crash that leaves equity below zero', () => {
        const config = enableLeverage(createQqqConfig(), { withdrawValue: 5000 })
        const data = marketFromPrices([100, 100, 40, 90, 100])
        const result = runBacktest(data, strategyNoRebalance, config, 'CrashWipeout')

        expect(result.history[3].totalValue).toBeGreaterThan(0)
        expectWipedFrom(result, 2)
      })

      it('wipes out NAV when a same-month deposit rescues the account', () => {
        const config = enableLeverage(createQqqConfig(), { withdrawValue: 5000, maxLtv: 80 })
        config.contributionAmount = 20000
        config.contributionIntervalMonths = 2
        const data = marketFromPrices([100, 100, 40, 50, 60])
        const result = runBacktest(data, strategyNoRebalance, config, 'RescueDeposit')

        expect(result.history[2].totalValue).toBeCloseTo(19000, 6)
        expect(result.metrics.finalBalance).toBeGreaterThan(0)
        expectWipedFrom(result, 2)
        expect(Number.isFinite(result.metrics.irr)).toBe(true)
        expect(result.metrics.irr).toBeGreaterThan(-100)
      })
    })

    it('produces bit-identical unitNav, units and metrics in fast mode', () => {
      const config = enableLeverage(createBaseConfig(), {
        withdrawValue: 300,
        interestRate: 5,
        inflationRate: 2,
        interestType: 'MONTHLY',
      })
      const data = MARKET_DATA.slice(0, 60)
      const [full, fast] = [true, false].map((recordEvents) =>
        runBacktest(data, strategySmart, config, 'Mode', '#000000', { recordEvents }),
      )
      full.history.forEach((state, i) => {
        expect(Object.is(state.unitNav, fast.history[i].unitNav)).toBe(true)
        expect(Object.is(state.units, fast.history[i].units)).toBe(true)
      })
      expect(new Set(navOf(full)).size).toBeGreaterThan(10)
      for (const key of Object.keys(full.metrics) as (keyof typeof full.metrics)[]) {
        expect(Object.is(full.metrics[key], fast.metrics[key])).toBe(true)
      }
    })
  })
})
