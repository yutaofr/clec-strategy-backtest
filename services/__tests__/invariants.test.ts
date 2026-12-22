import { describe, it, expect } from 'vitest'
import { runBacktest } from '../simulationEngine'
import { strategyNoRebalance, strategyRebalance } from '../strategies'
import { AssetConfig, MarketDataRow, SimulationResult } from '../../types'
import { assertBitIdenticalFastMode, auditSimulationResult } from '../invariants'

const createBaseConfig = (): AssetConfig => ({
  initialCapital: 10000,
  contributionAmount: 0,
  contributionIntervalMonths: 1,
  yearlyContributionMonth: 12,
  qqqWeight: 60,
  qldWeight: 40,
  contributionQqqWeight: 60,
  contributionQldWeight: 40,
  cashYieldAnnual: 2,
  leverage: {
    enabled: false,
    interestRate: 6,
    qqqPledgeRatio: 0.7,
    qldPledgeRatio: 0.2,
    cashPledgeRatio: 0.95,
    maxLtv: 80,
    withdrawType: 'FIXED',
    withdrawValue: 1000,
    inflationRate: 2,
    interestType: 'CAPITALIZED',
    ltvBasis: 'TOTAL_ASSETS',
  },
})

const generateMarketData = (months: number): MarketDataRow[] =>
  Array.from({ length: months }, (_, i) => {
    const year = 2020 + Math.floor(i / 12)
    const month = (i % 12) + 1
    const qqqClose = 100 + i * 3
    const qldClose = 100 + i * 5
    return {
      date: `${year}-${month.toString().padStart(2, '0')}-01`,
      qqqClose,
      qqqLow: qqqClose * 0.95,
      qldClose,
      qldLow: qldClose * 0.9,
    }
  })

const cloneResult = (result: SimulationResult): SimulationResult => ({
  ...result,
  history: result.history.map((s) => ({
    ...s,
    shares: { ...s.shares },
    strategyMemory: { ...s.strategyMemory },
    events: s.events.map((e) => ({ ...e })),
  })),
  metrics: { ...result.metrics },
})

const hasCode = (violations: { code: string }[], code: string): boolean =>
  violations.some((v) => v.code === code)

describe('invariants auditor - negative & tampering tests', () => {
  it('passes valid surviving and bankrupt simulation results with zero violations', () => {
    const data = generateMarketData(14)
    const config = createBaseConfig()
    config.leverage.enabled = true
    config.leverage.interestType = 'MATURITY'
    const result = runBacktest(data, strategyRebalance, config, 'ValidMaturity')
    expect(result.isBankrupt).toBe(false)
    expect(auditSimulationResult(data, config, result)).toEqual([])

    const bankruptConfig = createBaseConfig()
    bankruptConfig.leverage.enabled = true
    bankruptConfig.leverage.maxLtv = 20
    bankruptConfig.leverage.withdrawValue = 4000
    const bankruptResult = runBacktest(data, strategyNoRebalance, bankruptConfig, 'ValidBankrupt')
    expect(bankruptResult.isBankrupt).toBe(true)
    expect(auditSimulationResult(data, bankruptConfig, bankruptResult)).toEqual([])
  })

  it('catches consistent +$5 tamper on Month-0 totalValue and cashBalance as NET_WORTH_BRIDGE', () => {
    const data = generateMarketData(6)
    const config = createBaseConfig()
    const result = cloneResult(runBacktest(data, strategyNoRebalance, config, 'Month0Tamper'))

    result.history[0].cashBalance += 5
    result.history[0].totalValue += 5

    const violations = auditSimulationResult(data, config, result)
    expect(hasCode(violations, 'NET_WORTH_BRIDGE')).toBe(true)
  })

  it('catches +$1 cashBalance tamper on t >= 1 as BALANCE_SHEET_IDENTITY and NET_WORTH_BRIDGE', () => {
    const data = generateMarketData(6)
    const config = createBaseConfig()
    const result = cloneResult(runBacktest(data, strategyNoRebalance, config, 'CashTamper'))

    result.history[2].cashBalance += 1

    const violations = auditSimulationResult(data, config, result)
    expect(hasCode(violations, 'BALANCE_SHEET_IDENTITY')).toBe(true)
    expect(hasCode(violations, 'NET_WORTH_BRIDGE')).toBe(true)

    const consistentResult = cloneResult(
      runBacktest(data, strategyNoRebalance, config, 'CashConsistentTamper'),
    )
    consistentResult.history[2].cashBalance += 1
    consistentResult.history[2].totalValue += 1

    const consistentViolations = auditSimulationResult(data, config, consistentResult)
    expect(hasCode(consistentViolations, 'NET_WORTH_BRIDGE')).toBe(true)
  })

  it('catches MATURITY accruedInterest tamper (+$5 with matching totalValue) as NET_WORTH_BRIDGE and LTV_SOLVENCY', () => {
    const data = generateMarketData(6)
    const config = createBaseConfig()
    config.leverage.enabled = true
    config.leverage.interestType = 'MATURITY'
    const result = cloneResult(runBacktest(data, strategyNoRebalance, config, 'AccruedTamper'))

    result.history[3].accruedInterest += 5
    result.history[3].totalValue -= 5

    const violations = auditSimulationResult(data, config, result)
    expect(hasCode(violations, 'NET_WORTH_BRIDGE')).toBe(true)
    expect(hasCode(violations, 'LTV_SOLVENCY')).toBe(true)
  })

  it('catches +$10 debtBalance tamper as BALANCE_SHEET_IDENTITY, NET_WORTH_BRIDGE, and LTV_SOLVENCY', () => {
    const data = generateMarketData(6)
    const config = createBaseConfig()
    config.leverage.enabled = true
    config.leverage.interestType = 'CAPITALIZED'
    const result = cloneResult(runBacktest(data, strategyNoRebalance, config, 'DebtTamper'))

    result.history[2].debtBalance += 10

    const violations = auditSimulationResult(data, config, result)
    expect(hasCode(violations, 'BALANCE_SHEET_IDENTITY')).toBe(true)
    expect(hasCode(violations, 'NET_WORTH_BRIDGE')).toBe(true)
    expect(hasCode(violations, 'LTV_SOLVENCY')).toBe(true)
  })

  it('catches sliced history.length as LENGTH_MISMATCH', () => {
    const data = generateMarketData(6)
    const config = createBaseConfig()
    const result = cloneResult(runBacktest(data, strategyNoRebalance, config, 'LenTamper'))

    result.history = result.history.slice(0, -1)

    const violations = auditSimulationResult(data, config, result)
    expect(hasCode(violations, 'LENGTH_MISMATCH')).toBe(true)
  })

  it('catches NaN injected into state.totalValue or metrics.sharpeRatio as NON_FINITE', () => {
    const data = generateMarketData(6)
    const config = createBaseConfig()

    const stateNan = cloneResult(runBacktest(data, strategyNoRebalance, config, 'StateNaN'))
    stateNan.history[1].totalValue = Number.NaN
    expect(hasCode(auditSimulationResult(data, config, stateNan), 'NON_FINITE')).toBe(true)

    const metricNan = cloneResult(runBacktest(data, strategyNoRebalance, config, 'MetricNaN'))
    metricNan.metrics.sharpeRatio = Number.NaN
    expect(hasCode(auditSimulationResult(data, config, metricNan), 'NON_FINITE')).toBe(true)
  })

  it('catches negative shares.QQQ and negative cashBalance as NEGATIVE_BALANCE', () => {
    const data = generateMarketData(6)
    const config = createBaseConfig()

    const negShare = cloneResult(runBacktest(data, strategyNoRebalance, config, 'NegShare'))
    negShare.history[1].shares.QQQ = -0.01
    expect(hasCode(auditSimulationResult(data, config, negShare), 'NEGATIVE_BALANCE')).toBe(true)

    const negCash = cloneResult(runBacktest(data, strategyNoRebalance, config, 'NegCash'))
    negCash.history[1].cashBalance = -0.01
    expect(hasCode(auditSimulationResult(data, config, negCash), 'NEGATIVE_BALANCE')).toBe(true)
  })

  it('catches bankruptcy absorption, calmarRatio, LTV_EXCEEDED/NEGATIVE_CASH ltv, and Month-0 metric tampering', () => {
    const data = generateMarketData(6)

    // Month-0 LTV_EXCEEDED bankruptcy
    const ltvConfig = createBaseConfig()
    ltvConfig.leverage.enabled = true
    ltvConfig.leverage.maxLtv = 25
    ltvConfig.leverage.withdrawValue = 4000
    const baseLtvBankrupt = runBacktest(data, strategyNoRebalance, ltvConfig, 'LtvBankrupt')
    expect(baseLtvBankrupt.isBankrupt).toBe(true)
    expect(baseLtvBankrupt.bankruptcyReason).toBe('LTV_EXCEEDED')
    expect(baseLtvBankrupt.bankruptcyDate).toBe(data[0].date)

    const postCash = cloneResult(baseLtvBankrupt)
    postCash.history[2].cashBalance = 10
    expect(hasCode(auditSimulationResult(data, ltvConfig, postCash), 'BANKRUPTCY_ABSORPTION')).toBe(
      true,
    )

    const badCalmar = cloneResult(baseLtvBankrupt)
    badCalmar.metrics.calmarRatio = 0
    expect(
      hasCode(auditSimulationResult(data, ltvConfig, badCalmar), 'BANKRUPTCY_ABSORPTION'),
    ).toBe(true)

    const loweredLtv = cloneResult(baseLtvBankrupt)
    loweredLtv.history[0].ltv = ltvConfig.leverage.maxLtv
    expect(hasCode(auditSimulationResult(data, ltvConfig, loweredLtv), 'LTV_SOLVENCY')).toBe(true)

    const badPain = cloneResult(baseLtvBankrupt)
    badPain.metrics.painIndex = 0
    expect(hasCode(auditSimulationResult(data, ltvConfig, badPain), 'BANKRUPTCY_ABSORPTION')).toBe(
      true,
    )

    const badWorstYear = cloneResult(baseLtvBankrupt)
    badWorstYear.metrics.worstYearReturn = 0
    expect(
      hasCode(auditSimulationResult(data, ltvConfig, badWorstYear), 'BANKRUPTCY_ABSORPTION'),
    ).toBe(true)

    // NEGATIVE_CASH bankruptcy
    const negCashConfig = createBaseConfig()
    negCashConfig.initialCapital = 1000
    negCashConfig.contributionAmount = -2000
    negCashConfig.contributionIntervalMonths = 1
    negCashConfig.qqqWeight = 0
    negCashConfig.qldWeight = 0
    negCashConfig.contributionQqqWeight = 0
    negCashConfig.contributionQldWeight = 0
    const baseNegCashBankrupt = runBacktest(
      data,
      strategyNoRebalance,
      negCashConfig,
      'NegCashBankrupt',
    )
    expect(baseNegCashBankrupt.isBankrupt).toBe(true)
    expect(baseNegCashBankrupt.bankruptcyReason).toBe('NEGATIVE_CASH')
    expect(auditSimulationResult(data, negCashConfig, baseNegCashBankrupt)).toEqual([])

    const nonZeroNegCashLtv = cloneResult(baseNegCashBankrupt)
    nonZeroNegCashLtv.history[1].ltv = 15
    expect(
      hasCode(auditSimulationResult(data, negCashConfig, nonZeroNegCashLtv), 'LTV_SOLVENCY'),
    ).toBe(true)
  })

  it('assertBitIdenticalFastMode catches a 1e-12 perturbation between full and fast results', () => {
    const data = generateMarketData(6)
    const config = createBaseConfig()
    const full = runBacktest(data, strategyNoRebalance, config, 'Parity', '#000000', {
      recordEvents: true,
    })
    const fast = runBacktest(data, strategyNoRebalance, config, 'Parity', '#000000', {
      recordEvents: false,
    })

    expect(assertBitIdenticalFastMode(full, fast)).toEqual([])

    const perturbedState = cloneResult(fast)
    perturbedState.history[2].cashBalance += 1e-12
    expect(assertBitIdenticalFastMode(full, perturbedState).length).toBeGreaterThan(0)

    const perturbedMetric = cloneResult(fast)
    perturbedMetric.metrics.cagr += 1e-12
    expect(assertBitIdenticalFastMode(full, perturbedMetric).length).toBeGreaterThan(0)
  })
})
