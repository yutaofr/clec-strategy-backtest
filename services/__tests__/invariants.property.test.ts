import { describe, it, expect } from 'vitest'
import * as fc from 'fast-check'
import { MARKET_DATA } from '../../constants'
import { AssetConfig, MarketDataRow, StrategyType } from '../../types'
import { runBacktest } from '../simulationEngine'
import { getStrategyByType } from '../strategies'
import {
  calculateAnnualReturns,
  calculateMaxDrawdown,
  calculateMaxRecoveryTime,
  calculateSharpeRatio,
  calculateUlcerIndex,
  MetricBasis,
} from '../financeMath'
import {
  assertBitIdenticalFastMode,
  auditSimulationResult,
  INVARIANT_ABS_TOL,
  INVARIANT_REL_TOL,
} from '../invariants'

const ALL_STRATEGIES: StrategyType[] = [
  'NO_REBALANCE',
  'REBALANCE',
  'SMART',
  'FLEXIBLE_1',
  'FLEXIBLE_2',
]

const INTEREST_TYPES: AssetConfig['leverage']['interestType'][] = [
  'MONTHLY',
  'MATURITY',
  'CAPITALIZED',
]

const LTV_BASES: AssetConfig['leverage']['ltvBasis'][] = ['TOTAL_ASSETS', 'COLLATERAL']

const buildDates = (startYear: number, startMonth: number, length: number): string[] =>
  Array.from({ length }, (_, i) => {
    const totalMonths = startYear * 12 + (startMonth - 1) + i
    const year = Math.floor(totalMonths / 12)
    const month = (totalMonths % 12) + 1
    return `${year}-${month.toString().padStart(2, '0')}-01`
  })

const arbMarketData = (minLen = 1, maxLen = 36): fc.Arbitrary<MarketDataRow[]> =>
  fc
    .record({
      startYear: fc.integer({ min: 2000, max: 2024 }),
      startMonth: fc.integer({ min: 1, max: 12 }),
      qqqStart: fc.double({ min: 10, max: 500, noNaN: true, noDefaultInfinity: true }),
      qldStart: fc.double({ min: 5, max: 500, noNaN: true, noDefaultInfinity: true }),
      steps: fc.array(
        fc.record({
          qqqFactor: fc.double({ min: 0.7, max: 1.35, noNaN: true, noDefaultInfinity: true }),
          qldFactor: fc.double({ min: 0.5, max: 1.6, noNaN: true, noDefaultInfinity: true }),
          qqqLowRatio: fc.double({ min: 0.5, max: 1.15, noNaN: true, noDefaultInfinity: true }),
          qldLowRatio: fc.double({ min: 0.4, max: 1.15, noNaN: true, noDefaultInfinity: true }),
        }),
        { minLength: minLen, maxLength: maxLen },
      ),
    })
    .map(({ startYear, startMonth, qqqStart, qldStart, steps }) => {
      const dates = buildDates(startYear, startMonth, steps.length)
      let qqq = qqqStart
      let qld = qldStart
      return steps.map((step, i) => {
        if (i > 0) {
          qqq = Math.max(0.1, qqq * step.qqqFactor)
          qld = Math.max(0.1, qld * step.qldFactor)
        }
        return {
          date: dates[i],
          qqqClose: qqq,
          qqqLow: Math.max(0.01, qqq * step.qqqLowRatio),
          qldClose: qld,
          qldLow: Math.max(0.01, qld * step.qldLowRatio),
        }
      })
    })

const arbConfig = (): fc.Arbitrary<AssetConfig> =>
  fc.record({
    initialCapital: fc.oneof(
      { weight: 1, arbitrary: fc.constant(0) },
      {
        weight: 6,
        arbitrary: fc.double({ min: 100, max: 200000, noNaN: true, noDefaultInfinity: true }),
      },
    ),
    contributionAmount: fc.oneof(
      fc.constant(0),
      fc.double({ min: 0, max: 5000, noNaN: true, noDefaultInfinity: true }),
    ),
    withdrawalAmount: fc.oneof(
      fc.constant(0),
      fc.double({ min: 0, max: 5000, noNaN: true, noDefaultInfinity: true }),
    ),
    withdrawalIntervalMonths: fc.constantFrom(1, 12),
    contributionIntervalMonths: fc.constantFrom(1, 3, 12),
    yearlyContributionMonth: fc.integer({ min: 1, max: 12 }),
    qqqWeight: fc.integer({ min: 0, max: 100 }),
    qldWeight: fc.integer({ min: 0, max: 100 }),
    contributionQqqWeight: fc.integer({ min: 0, max: 100 }),
    contributionQldWeight: fc.integer({ min: 0, max: 100 }),
    cashYieldAnnual: fc.double({ min: 0, max: 12, noNaN: true, noDefaultInfinity: true }),
    annualExpenseAmount: fc.double({ min: 0, max: 10000, noNaN: true, noDefaultInfinity: true }),
    cashCoverageYears: fc.integer({ min: 0, max: 30 }),
    leverage: fc.record({
      enabled: fc.boolean(),
      interestRate: fc.double({ min: 0, max: 25, noNaN: true, noDefaultInfinity: true }),
      qqqPledgeRatio: fc.double({ min: 0, max: 1, noNaN: true, noDefaultInfinity: true }),
      qldPledgeRatio: fc.double({ min: 0, max: 1, noNaN: true, noDefaultInfinity: true }),
      cashPledgeRatio: fc.double({ min: 0, max: 1, noNaN: true, noDefaultInfinity: true }),
      maxLtv: fc.double({ min: 10, max: 150, noNaN: true, noDefaultInfinity: true }),
      withdrawType: fc.constantFrom<'PERCENT' | 'FIXED'>('PERCENT', 'FIXED'),
      withdrawValue: fc.double({ min: 0, max: 5000, noNaN: true, noDefaultInfinity: true }),
      inflationRate: fc.double({ min: 0, max: 10, noNaN: true, noDefaultInfinity: true }),
      interestType: fc.constantFrom(...INTEREST_TYPES),
      ltvBasis: fc.constantFrom(...LTV_BASES),
    }),
  })

const isIndepContributionMonth = (
  date: string,
  monthIndex: number,
  config: AssetConfig,
): boolean => {
  if (monthIndex <= 0 || config.contributionIntervalMonths <= 0) return false
  if (config.contributionIntervalMonths === 12) {
    return parseInt(date.substring(5, 7), 10) === (config.yearlyContributionMonth || 12)
  }
  return monthIndex % config.contributionIntervalMonths === 0
}

const buildIndependentCashFlows = (
  marketData: MarketDataRow[],
  config: AssetConfig,
  history: {
    shares: { QQQ: number; QLD: number }
    cashBalance: number
    totalValue: number
  }[],
): number[] => {
  const flows = new Array<number>(marketData.length).fill(0)
  for (let i = 0; i < marketData.length; i++) {
    const row = marketData[i]
    const contribution = isIndepContributionMonth(row.date, i, config)
      ? config.contributionAmount
      : 0
    const isWithdrawing =
      i > 0 && (config.withdrawalIntervalMonths === 1 || row.date.substring(5, 7) === '01')
    const withdrawal = isWithdrawing ? (config.withdrawalAmount ?? 0) : 0
    flows[i] -= i === 0 ? config.initialCapital : contribution - withdrawal

    if (config.leverage.enabled && (i === 0 || parseInt(row.date.substring(5, 7), 10) - 1 === 0)) {
      const qqqVal = history[i].shares.QQQ * row.qqqClose
      const qldVal = history[i].shares.QLD * row.qldClose
      const cashVal = history[i].cashBalance
      const collateral =
        qqqVal * config.leverage.qqqPledgeRatio +
        qldVal * config.leverage.qldPledgeRatio +
        cashVal * config.leverage.cashPledgeRatio
      if (collateral > 0) {
        const borrow =
          config.leverage.withdrawType === 'PERCENT'
            ? Math.max(0, qqqVal + qldVal + cashVal) * (config.leverage.withdrawValue / 100)
            : config.leverage.withdrawValue *
              Math.pow(1 + config.leverage.inflationRate / 100, Math.floor(i / 12))
        flows[i] += Math.max(0, borrow)
      }
    }
  }
  flows[marketData.length - 1] += history[history.length - 1].totalValue
  return flows
}

const evalNpvAndScale = (cashFlows: number[], rate: number): { npv: number; scale: number } => {
  const base = 1 + rate
  if (!Number.isFinite(base) || base <= 0) {
    return { npv: Number.NaN, scale: Number.NaN }
  }
  let npv = 0
  let scale = 0
  for (let t = 0; t < cashFlows.length; t++) {
    const cf = cashFlows[t]
    if (cf === 0) continue
    const disc = t === 0 ? 1 : Math.pow(base, t)
    if (!Number.isFinite(disc) || disc === 0) {
      return { npv: Number.NaN, scale: Number.NaN }
    }
    const pv = cf / disc
    if (!Number.isFinite(pv)) {
      return { npv: Number.NaN, scale: Number.NaN }
    }
    npv += pv
    scale += Math.abs(pv)
  }
  return { npv, scale }
}

const buildIrrScanGrid = (): number[] => {
  const grid: number[] = []
  for (let i = 0; i < 80; i++) {
    grid.push(-1 + Math.pow(10, -4 + (i / 80) * 3.69))
  }
  for (let i = 0; i <= 140; i++) {
    grid.push(-0.5 + i * 0.005)
  }
  for (let i = 1; i <= 120; i++) {
    grid.push(0.2 * Math.pow(1000 / 0.2, i / 120))
  }
  return grid
}

const IRR_SCAN_GRID = buildIrrScanGrid()

const normalizeWeights = (qqqWeight: number, qldWeight: number) => {
  const qqq = Math.max(0, qqqWeight)
  const qld = Math.max(0, qldWeight)
  const sum = qqq + qld
  if (sum > 100) {
    return { qqq: qqq / sum, qld: qld / sum, cash: 0 }
  }
  return { qqq: qqq / 100, qld: qld / 100, cash: (100 - sum) / 100 }
}

describe('invariants property-based tests (fast-check)', () => {
  it('satisfies all 8 invariants, input immutability, and fast-mode bit-identical parity across arbitrary configs', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...ALL_STRATEGIES),
        arbMarketData(1, 36),
        arbConfig(),
        (strategyType, marketData, rawConfig) => {
          const config: AssetConfig = {
            ...rawConfig,
            leverage: {
              ...rawConfig.leverage,
              // Keep PERCENT withdraw value realistic so property exercises both surviving and bankrupt runs
              withdrawValue:
                rawConfig.leverage.withdrawType === 'PERCENT'
                  ? rawConfig.leverage.withdrawValue % 30
                  : rawConfig.leverage.withdrawValue,
            },
          }

          const marketSnapshot = structuredClone(marketData)
          const configSnapshot = structuredClone(config)
          const strategy = getStrategyByType(strategyType)

          const full = runBacktest(marketData, strategy, config, strategyType, '#123456', {
            recordEvents: true,
          })
          const fast = runBacktest(marketData, strategy, config, strategyType, '#123456', {
            recordEvents: false,
          })

          // Input immutability
          expect(marketData).toEqual(marketSnapshot)
          expect(config).toEqual(configSnapshot)

          // All invariants
          expect(auditSimulationResult(marketData, config, full)).toEqual([])
          expect(auditSimulationResult(marketData, config, fast)).toEqual([])

          // Fast-mode bit-identical parity
          expect(assertBitIdenticalFastMode(full, fast)).toEqual([])
        },
      ),
      { numRuns: 200 },
    )
  })

  it('satisfies low-price stress monotonicity across all strategies', () => {
    let nonZeroLtvRuns = 0
    fc.assert(
      fc.property(
        fc.constantFrom(...ALL_STRATEGIES),
        arbMarketData(2, 24),
        arbConfig(),
        fc.double({ min: 1000, max: 200000, noNaN: true, noDefaultInfinity: true }),
        fc.double({ min: 0.2, max: 1.0, noNaN: true, noDefaultInfinity: true }),
        (strategyType, marketData, baseConfig, positiveInitialCapital, stressMultiplier) => {
          const config: AssetConfig = {
            ...baseConfig,
            initialCapital: positiveInitialCapital,
            withdrawalAmount: 0,
            leverage: {
              ...baseConfig.leverage,
              enabled: true,
              withdrawValue:
                baseConfig.leverage.withdrawType === 'PERCENT'
                  ? baseConfig.leverage.withdrawValue % 25
                  : baseConfig.leverage.withdrawValue,
            },
          }
          const stressedData = marketData.map((row) => ({
            ...row,
            qqqLow: Math.min(row.qqqLow, row.qqqClose) * stressMultiplier,
            qldLow: Math.min(row.qldLow, row.qldClose) * stressMultiplier,
          }))
          const strategy = getStrategyByType(strategyType)

          const normal = runBacktest(marketData, strategy, config, 'Normal', '#000', {
            recordEvents: false,
          })
          const stressed = runBacktest(stressedData, strategy, config, 'Stressed', '#000', {
            recordEvents: false,
          })

          // Lowering lows must never turn bankruptcy into survival
          if (normal.isBankrupt) {
            expect(stressed.isBankrupt).toBe(true)
          }

          // When stressed run survives, normal run also survives and stressed LTV >= normal LTV
          if (!stressed.isBankrupt) {
            expect(normal.isBankrupt).toBe(false)
            if (stressed.history.some((s) => s.ltv > 0)) {
              nonZeroLtvRuns++
            }
            for (let t = 0; t < normal.history.length; t++) {
              expect(stressed.history[t].ltv).toBeGreaterThanOrEqual(
                normal.history[t].ltv - INVARIANT_ABS_TOL,
              )
            }
          }
        },
      ),
      { numRuns: 100 },
    )
    expect(nonZeroLtvRuns).toBeGreaterThan(0)
  })

  it('satisfies interest-rate monotonicity under FIXED withdrawals for CAPITALIZED and MATURITY modes', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...ALL_STRATEGIES),
        fc.constantFrom<'CAPITALIZED' | 'MATURITY'>('CAPITALIZED', 'MATURITY'),
        arbMarketData(2, 24),
        fc.double({ min: 1000, max: 100000, noNaN: true, noDefaultInfinity: true }),
        fc.double({ min: 0, max: 2000, noNaN: true, noDefaultInfinity: true }),
        fc.double({ min: 0, max: 15, noNaN: true, noDefaultInfinity: true }),
        fc.double({ min: 0, max: 15, noNaN: true, noDefaultInfinity: true }),
        (strategyType, interestType, marketData, initialCapital, withdrawValue, r1, deltaR) => {
          const lowRate = r1
          const highRate = r1 + deltaR
          const makeConfig = (interestRate: number): AssetConfig => ({
            initialCapital,
            contributionAmount: 0,
            contributionIntervalMonths: 1,
            yearlyContributionMonth: 12,
            qqqWeight: 50,
            qldWeight: 30,
            contributionQqqWeight: 50,
            contributionQldWeight: 30,
            cashYieldAnnual: 2,
            leverage: {
              enabled: true,
              interestRate,
              qqqPledgeRatio: 0.7,
              qldPledgeRatio: 0.2,
              cashPledgeRatio: 0.95,
              maxLtv: 90,
              withdrawType: 'FIXED',
              withdrawValue,
              inflationRate: 2,
              interestType,
              ltvBasis: 'TOTAL_ASSETS',
            },
          })
          const strategy = getStrategyByType(strategyType)

          const lowRes = runBacktest(marketData, strategy, makeConfig(lowRate), 'LowR', '#000', {
            recordEvents: false,
          })
          const highRes = runBacktest(marketData, strategy, makeConfig(highRate), 'HighR', '#000', {
            recordEvents: false,
          })

          // Higher rate must never turn bankruptcy into survival
          if (lowRes.isBankrupt) {
            expect(highRes.isBankrupt).toBe(true)
          }

          if (!highRes.isBankrupt) {
            expect(lowRes.isBankrupt).toBe(false)
            for (let t = 0; t < lowRes.history.length; t++) {
              const lowLiab = lowRes.history[t].debtBalance + lowRes.history[t].accruedInterest
              const highLiab = highRes.history[t].debtBalance + highRes.history[t].accruedInterest
              const tol = INVARIANT_REL_TOL * Math.max(1, Math.abs(lowLiab)) + INVARIANT_ABS_TOL
              expect(highLiab).toBeGreaterThanOrEqual(lowLiab - tol)
            }
          }
        },
      ),
      { numRuns: 100 },
    )
  })

  it('matches closed-form NO_REBALANCE analytical formula with zero yield/DCA/leverage', () => {
    fc.assert(
      fc.property(
        arbMarketData(1, 36),
        fc.double({ min: 100, max: 500000, noNaN: true, noDefaultInfinity: true }),
        fc.integer({ min: 0, max: 100 }),
        fc.integer({ min: 0, max: 100 }),
        (marketData, initialCapital, qqqWeight, qldWeight) => {
          const config: AssetConfig = {
            initialCapital,
            contributionAmount: 0,
            contributionIntervalMonths: 1,
            yearlyContributionMonth: 12,
            qqqWeight,
            qldWeight,
            contributionQqqWeight: qqqWeight,
            contributionQldWeight: qldWeight,
            cashYieldAnnual: 0,
            leverage: {
              enabled: false,
              interestRate: 0,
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

          const result = runBacktest(
            marketData,
            getStrategyByType('NO_REBALANCE'),
            config,
            'ClosedForm',
          )
          const w = normalizeWeights(qqqWeight, qldWeight)
          const first = marketData[0]
          const last = marketData[marketData.length - 1]
          const expected =
            initialCapital *
            (w.qqq * (last.qqqClose / first.qqqClose) +
              w.qld * (last.qldClose / first.qldClose) +
              w.cash)
          const tol = 1e-9 * Math.max(1, expected) + 1e-9
          expect(Math.abs(result.metrics.finalBalance - expected)).toBeLessThanOrEqual(tol)
        },
      ),
      { numRuns: 100 },
    )
  })

  it('matches IRR analytical checks: zero interim cashflows vs CAGR, and mixed-sign NPV residual / -100', () => {
    // 1. Zero interim cashflows (N >= 2, surviving)
    fc.assert(
      fc.property(
        arbMarketData(2, 36),
        fc.double({ min: 100, max: 200000, noNaN: true, noDefaultInfinity: true }),
        fc.integer({ min: 0, max: 100 }),
        fc.integer({ min: 0, max: 100 }),
        fc.double({ min: 0, max: 10, noNaN: true, noDefaultInfinity: true }),
        (marketData, initialCapital, qqqWeight, qldWeight, cashYieldAnnual) => {
          const config: AssetConfig = {
            initialCapital,
            contributionAmount: 0,
            contributionIntervalMonths: 1,
            yearlyContributionMonth: 12,
            qqqWeight,
            qldWeight,
            contributionQqqWeight: qqqWeight,
            contributionQldWeight: qldWeight,
            cashYieldAnnual,
            leverage: {
              enabled: false,
              interestRate: 0,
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
          const res = runBacktest(marketData, getStrategyByType('NO_REBALANCE'), config, 'IrrCagr')
          expect(res.isBankrupt).toBe(false)
          const { irr, cagr } = res.metrics
          expect(Math.abs(irr - cagr)).toBeLessThanOrEqual(1e-6 * Math.max(1, Math.abs(cagr)))
        },
      ),
      { numRuns: 80 },
    )

    // 2. Mixed-sign surviving investor cashflows (both PERCENT and FIXED withdrawals)
    let rootFoundHits = 0
    fc.assert(
      fc.property(
        fc.constantFrom(...ALL_STRATEGIES),
        arbMarketData(2, 24),
        fc.double({ min: 1000, max: 100000, noNaN: true, noDefaultInfinity: true }),
        fc.double({ min: -2000, max: 2000, noNaN: true, noDefaultInfinity: true }),
        fc.constantFrom(1, 3, 12),
        fc.integer({ min: 1, max: 12 }),
        fc.boolean(),
        fc.constantFrom<'PERCENT' | 'FIXED'>('PERCENT', 'FIXED'),
        fc.double({ min: 0, max: 2000, noNaN: true, noDefaultInfinity: true }),
        (
          strategyType,
          marketData,
          initialCapital,
          investorFlow,
          contributionIntervalMonths,
          yearlyContributionMonth,
          leverageEnabled,
          withdrawType,
          rawWithdrawValue,
        ) => {
          const withdrawValue =
            withdrawType === 'PERCENT' ? rawWithdrawValue % 15 : rawWithdrawValue
          const config: AssetConfig = {
            initialCapital,
            contributionAmount: Math.max(0, investorFlow),
            withdrawalAmount: Math.max(0, -investorFlow),
            withdrawalIntervalMonths: 1,
            contributionIntervalMonths,
            yearlyContributionMonth,
            qqqWeight: 50,
            qldWeight: 30,
            contributionQqqWeight: 50,
            contributionQldWeight: 30,
            cashYieldAnnual: 3,
            leverage: {
              enabled: leverageEnabled,
              interestRate: 5,
              qqqPledgeRatio: 0.7,
              qldPledgeRatio: 0.2,
              cashPledgeRatio: 0.95,
              maxLtv: 120,
              withdrawType,
              withdrawValue,
              inflationRate: 2,
              interestType: 'CAPITALIZED',
              ltvBasis: 'TOTAL_ASSETS',
            },
          }
          const res = runBacktest(marketData, getStrategyByType(strategyType), config, 'MixedCF')
          if (res.isBankrupt) return

          const cashFlows = buildIndependentCashFlows(marketData, config, res.history)
          const hasPos = cashFlows.some((cf) => cf > 0)
          const hasNeg = cashFlows.some((cf) => cf < 0)
          if (!hasPos || !hasNeg) return

          let sawFinite = false
          let allFiniteNeg = true
          let hasRootOnGrid = false
          let prevSign = 0

          for (const candidate of IRR_SCAN_GRID) {
            const { npv, scale } = evalNpvAndScale(cashFlows, candidate)
            if (!Number.isFinite(npv) || !Number.isFinite(scale) || scale <= 0) continue
            sawFinite = true
            if (npv >= 0) allFiniteNeg = false
            if (Math.abs(npv) <= 1e-10 * scale) {
              hasRootOnGrid = true
            }
            const sign = Math.sign(npv)
            if (prevSign !== 0 && sign !== 0 && sign !== prevSign) {
              hasRootOnGrid = true
            }
            prevSign = sign
          }

          if (!hasRootOnGrid && sawFinite && allFiniteNeg) {
            expect(res.metrics.irr).toBe(-100)
          } else if (hasRootOnGrid) {
            rootFoundHits++
            const monthlyRate = Math.pow(1 + res.metrics.irr / 100, 1 / 12) - 1
            const { npv, scale } = evalNpvAndScale(cashFlows, monthlyRate)
            expect(Number.isFinite(npv)).toBe(true)
            expect(Number.isFinite(scale)).toBe(true)
            expect(scale).toBeGreaterThan(0)
            expect(Math.abs(npv)).toBeLessThanOrEqual(1e-9 * scale)
          }
        },
      ),
      { numRuns: 150 },
    )
    expect(rootFoundHits).toBeGreaterThan(0)

    // 3. Dedicated all-negative finite NPV branch (mixed-sign surviving cash flows => irr === -100)
    // Schedule: Dec (t=0, -initialCapital + FIXED borrow < 0), Jan (t=1, +FIXED borrow > 0),
    // Feb (t=2, finalEquity - large yearly DCA = crashedAssets - totalDebt < 0), with cf_1^2 < 4*cf_0*cf_2
    let allFiniteNegHits = 0
    fc.assert(
      fc.property(
        fc.constantFrom(...ALL_STRATEGIES),
        fc.double({ min: 5000, max: 30000, noNaN: true, noDefaultInfinity: true }),
        fc.double({ min: 0.55, max: 0.8, noNaN: true, noDefaultInfinity: true }),
        fc.double({ min: 0.25, max: 0.45, noNaN: true, noDefaultInfinity: true }),
        fc.double({ min: 0.2, max: 0.45, noNaN: true, noDefaultInfinity: true }),
        (strategyType, initialCapital, borrowFrac, qqqCrash, qldCrash) => {
          const marketData: MarketDataRow[] = [
            { date: '2020-12-01', qqqClose: 100, qqqLow: 95, qldClose: 100, qldLow: 95 },
            {
              date: '2021-01-01',
              qqqClose: 100 * qqqCrash,
              qqqLow: 95 * qqqCrash,
              qldClose: 100 * qldCrash,
              qldLow: 95 * qldCrash,
            },
            {
              date: '2021-02-01',
              qqqClose: 100 * qqqCrash * 0.9,
              qqqLow: 95 * qqqCrash * 0.9,
              qldClose: 100 * qldCrash * 0.9,
              qldLow: 95 * qldCrash * 0.9,
            },
          ]
          const config: AssetConfig = {
            initialCapital,
            contributionAmount: initialCapital * 2,
            contributionIntervalMonths: 12,
            yearlyContributionMonth: 2,
            qqqWeight: 60,
            qldWeight: 40,
            contributionQqqWeight: 60,
            contributionQldWeight: 40,
            cashYieldAnnual: 0,
            leverage: {
              enabled: true,
              interestRate: 6,
              qqqPledgeRatio: 0.7,
              qldPledgeRatio: 0.2,
              cashPledgeRatio: 0.95,
              maxLtv: 500,
              withdrawType: 'FIXED',
              withdrawValue: initialCapital * borrowFrac,
              inflationRate: 0,
              interestType: 'CAPITALIZED',
              ltvBasis: 'TOTAL_ASSETS',
            },
          }
          const res = runBacktest(
            marketData,
            getStrategyByType(strategyType),
            config,
            'AllFiniteNegIRR',
          )
          if (res.isBankrupt) return
          expect(auditSimulationResult(marketData, config, res)).toEqual([])

          const cashFlows = buildIndependentCashFlows(marketData, config, res.history)
          expect(cashFlows.some((cf) => cf > 0)).toBe(true)
          expect(cashFlows.some((cf) => cf < 0)).toBe(true)

          let sawFinite = false
          let allFiniteNeg = true
          let hasRootOnGrid = false
          let prevSign = 0
          for (const candidate of IRR_SCAN_GRID) {
            const { npv, scale } = evalNpvAndScale(cashFlows, candidate)
            if (!Number.isFinite(npv) || !Number.isFinite(scale) || scale <= 0) continue
            sawFinite = true
            if (npv >= 0) allFiniteNeg = false
            if (Math.abs(npv) <= 1e-10 * scale) hasRootOnGrid = true
            const sign = Math.sign(npv)
            if (prevSign !== 0 && sign !== 0 && sign !== prevSign) hasRootOnGrid = true
            prevSign = sign
          }

          if (!hasRootOnGrid && sawFinite && allFiniteNeg) {
            allFiniteNegHits++
            expect(res.metrics.irr).toBe(-100)
          } else if (hasRootOnGrid) {
            const monthlyRate = Math.pow(1 + res.metrics.irr / 100, 1 / 12) - 1
            const { npv, scale } = evalNpvAndScale(cashFlows, monthlyRate)
            expect(Number.isFinite(npv)).toBe(true)
            expect(Number.isFinite(scale)).toBe(true)
            expect(scale).toBeGreaterThan(0)
            expect(Math.abs(npv)).toBeLessThanOrEqual(1e-9 * scale)
          }
        },
      ),
      { numRuns: 50 },
    )
    expect(allFiniteNegHits).toBeGreaterThan(0)
  })

  it('audits the full real historical MARKET_DATA across all 5 strategies (leveraged and unleveraged)', () => {
    expect(MARKET_DATA.length).toBeGreaterThan(100)

    for (const strategyType of ALL_STRATEGIES) {
      for (const enabled of [false, true]) {
        const config: AssetConfig = {
          initialCapital: 100000,
          contributionAmount: 1000,
          contributionIntervalMonths: 1,
          yearlyContributionMonth: 12,
          qqqWeight: 60,
          qldWeight: 25,
          contributionQqqWeight: 60,
          contributionQldWeight: 25,
          cashYieldAnnual: 3,
          annualExpenseAmount: 3000,
          cashCoverageYears: 10,
          leverage: {
            enabled,
            interestRate: 5,
            qqqPledgeRatio: 0.7,
            qldPledgeRatio: 0.1,
            cashPledgeRatio: 0.95,
            maxLtv: 75,
            withdrawType: 'PERCENT',
            withdrawValue: 2,
            inflationRate: 2.5,
            interestType: 'CAPITALIZED',
            ltvBasis: 'TOTAL_ASSETS',
          },
        }
        const strategy = getStrategyByType(strategyType)
        const full = runBacktest(
          MARKET_DATA,
          strategy,
          config,
          `${strategyType}-${enabled}`,
          '#000',
          {
            recordEvents: true,
          },
        )
        const fast = runBacktest(
          MARKET_DATA,
          strategy,
          config,
          `${strategyType}-${enabled}`,
          '#000',
          {
            recordEvents: false,
          },
        )

        expect(auditSimulationResult(MARKET_DATA, config, full)).toEqual([])
        expect(assertBitIdenticalFastMode(full, fast)).toEqual([])
      }
    }
  })

  it('gives identical Unit NAV and account-equity metrics when there are no external flows', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...ALL_STRATEGIES),
        arbMarketData(2, 36),
        arbConfig(),
        fc.double({ min: 1000, max: 200000, noNaN: true, noDefaultInfinity: true }),
        (strategyType, marketData, rawConfig, initialCapital) => {
          const config: AssetConfig = {
            ...rawConfig,
            initialCapital,
            contributionAmount: 0,
            withdrawalAmount: 0,
            leverage: { ...rawConfig.leverage, enabled: false },
          }
          const { history, isBankrupt } = runBacktest(
            marketData,
            getStrategyByType(strategyType),
            config,
            strategyType,
          )
          expect(isBankrupt).toBe(false)

          const expectSame = (nav: number, equity: number): void => {
            expect(Math.abs(nav - equity)).toBeLessThanOrEqual(
              INVARIANT_REL_TOL * Math.max(1, Math.abs(equity)),
            )
          }
          const metricsFor = (basis: MetricBasis): number[] => [
            calculateMaxDrawdown(history, basis),
            calculateSharpeRatio(history, config.cashYieldAnnual, basis),
            calculateUlcerIndex(history, basis),
            ...calculateAnnualReturns(history, basis).map((y) => y.return),
          ]
          const equityMetrics = metricsFor('totalValue')
          metricsFor('unitNav').forEach((value, i) => expectSame(value, equityMetrics[i]))
          expect(calculateMaxRecoveryTime(history, 'unitNav')).toBe(
            calculateMaxRecoveryTime(history, 'totalValue'),
          )
        },
      ),
      { numRuns: 100 },
    )
  })
})
