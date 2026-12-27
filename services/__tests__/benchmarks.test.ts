import { describe, expect, it } from 'vitest'
import { MARKET_DATA } from '../../constants'
import { AssetConfig, SimulationResult } from '../../types'
import { buildBenchmarkProfile, runBenchmarkBacktest } from '../benchmarks'
import { calculateVolatility } from '../financeMath'
import { filterMarketDataByMonthWindow } from '../marketDataWindow'
import { buildRiskReturnSet } from '../riskReturn'
import { getNavHistory } from '../navHistory'
import { getNavWipeoutDate } from '../solvencyBanner'

const marketData = filterMarketDataByMonthWindow(MARKET_DATA, '2000-03', '2026-12')

const createConfig = (withdrawalAmount: number): AssetConfig => ({
  initialCapital: 1000000,
  contributionAmount: 0,
  withdrawalAmount,
  contributionIntervalMonths: 1,
  yearlyContributionMonth: 12,
  qqqWeight: 40,
  qldWeight: 30,
  contributionQqqWeight: 0,
  contributionQldWeight: 0,
  cashYieldAnnual: 2,
  leverage: {
    enabled: false,
    interestRate: 5,
    qqqPledgeRatio: 0.7,
    qldPledgeRatio: 0,
    cashPledgeRatio: 0.95,
    maxLtv: 100,
    withdrawType: 'PERCENT',
    withdrawValue: 2,
    inflationRate: 0,
    interestType: 'CAPITALIZED',
    ltvBasis: 'TOTAL_ASSETS',
  },
})

const run = (withdrawalAmount: number): SimulationResult =>
  runBenchmarkBacktest(marketData, createConfig(withdrawalAmount))

describe('buildBenchmarkProfile', () => {
  it('holds nothing but QQQ, unleveraged, with the money moves of the plan', () => {
    const { name, config } = buildBenchmarkProfile(createConfig(2000))
    expect(name).toBe('Benchmark: QQQ')
    expect(config).toMatchObject({
      initialCapital: 1000000,
      contributionAmount: 0,
      withdrawalAmount: 2000,
      qqqWeight: 100,
      qldWeight: 0,
      contributionQqqWeight: 100,
      contributionQldWeight: 0,
      leverage: { enabled: false },
    })
  })
})

describe('runBenchmarkBacktest', () => {
  const qqq = run(2000)
  const heldQqq = run(0)

  it('reports when withdrawals used up a benchmark instead of calling it bankrupt', () => {
    expect(qqq.depletedDate).toBe('2023-03-01')
    expect(qqq.isBankrupt).toBe(false)
    expect(qqq.bankruptcyDate).toBeNull()
    expect(qqq.bankruptcyReason).toBeNull()
    expect(getNavWipeoutDate(qqq)).toBeNull()
  })

  it('measures return and risk on the asset itself, as if nothing had been withdrawn', () => {
    const first = marketData[0]
    const last = marketData[marketData.length - 1]
    const years = (marketData.length - 1) / 12
    expect(qqq.metrics.cagr).toBeCloseTo(
      (Math.pow(last.qqqClose / first.qqqClose, 1 / years) - 1) * 100,
      8,
    )
    for (const key of [
      'cagr',
      'maxDrawdown',
      'sharpeRatio',
      'calmarRatio',
      'painIndex',
      'worstYearReturn',
      'maxRecoveryMonths',
    ] as const) {
      expect(qqq.metrics[key], key).toBeCloseTo(heldQqq.metrics[key], 8)
    }
  })

  it('keeps the account itself empty once the money is gone', () => {
    const emptyFrom = qqq.history.findIndex((s) => s.date === qqq.depletedDate)
    expect(qqq.history[emptyFrom - 1].totalValue).toBeGreaterThan(0)
    expect(qqq.history.slice(emptyFrom).every((s) => s.totalValue === 0)).toBe(true)
    expect(qqq.metrics.finalBalance).toBe(0)
  })

  it('continues the same Unit NAV past the month the money ran out', () => {
    const nav = getNavHistory(qqq)
    expect(nav).toHaveLength(qqq.history.length)
    qqq.history.forEach((state, i) => {
      if (state.date < '2023-03-01') expect(nav[i].unitNav).toBeCloseTo(state.unitNav, 8)
      else expect(nav[i].unitNav).toBeGreaterThan(0)
    })
  })

  it('derives IRR from the money really paid out, not a flat -100%', () => {
    // The payouts are worth less than the $1M put in, and discounting them at the IRR restores it
    const monthly = Math.pow(1 + qqq.metrics.irr / 100, 1 / 12)
    const end = qqq.history.findIndex((s) => s.date === qqq.depletedDate)
    let presentValue = 0
    for (let i = 1; i < end; i++) presentValue += 2000 / Math.pow(monthly, i)
    const lastPayout = qqq.history[end - 1].shares.QQQ * marketData[end].qqqClose
    presentValue += lastPayout / Math.pow(monthly, end)
    expect(lastPayout).toBeLessThan(2000)
    expect(presentValue).toBeCloseTo(1000000, 0)
    expect(qqq.metrics.irr).toBeLessThan(0)
    expect(qqq.metrics.irr).toBeGreaterThan(-100)
  })

  it('leaves a benchmark that lasts the whole period untouched', () => {
    expect(heldQqq.depletedDate ?? null).toBeNull()
    expect(getNavHistory(heldQqq)).toBe(heldQqq.history)
  })

  it('plots a used-up benchmark on the risk and return chart', () => {
    const { points, wipedOut } = buildRiskReturnSet([qqq])
    expect(wipedOut).toEqual([])
    expect(points.map((p) => p.returns.twr)).toEqual([qqq.metrics.cagr])
    expect(points[0].risks.volatility).toBeCloseTo(calculateVolatility(heldQqq.history), 8)
  })
})
