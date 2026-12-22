import { describe, it, expect } from 'vitest'
import { runBacktest } from '../simulationEngine'
import { AssetConfig, MarketDataRow } from '../../types'
import { auditSimulationResult } from '../invariants'
import { strategyNoRebalance, strategyRebalance, strategySmart } from '../strategies'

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

    it('should handle negative DCA', () => {
      const config = createBaseConfig()
      config.initialCapital = 1000
      config.contributionAmount = -100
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

  describe('Interest Modes', () => {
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

    it('records explicit negative-DCA WITHDRAW events and accrues cash interest below $0.01', () => {
      const config = createBaseConfig()
      config.initialCapital = 100
      config.contributionAmount = -10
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
      expect(result.metrics.cagr).toBe(0)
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
})
