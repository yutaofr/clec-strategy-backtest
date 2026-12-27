import { AssetConfig, MarketDataRow, Profile, SimulationResult } from '../types'
import { getExternalStrategyFlow } from './accounting'
import { calculateIRRFromCashFlows } from './financeMath'
import { runBacktest } from './simulationEngine'
import { getStrategyByType } from './strategies'

/** Unleveraged 100% QQQ, with the same capital, contributions and withdrawals as `base`. */
export const buildBenchmarkProfile = (base: AssetConfig): Profile => ({
  id: 'benchmark-qqq',
  name: 'Benchmark: QQQ',
  color: '#64748b',
  strategyType: 'NO_REBALANCE',
  config: {
    ...base,
    qqqWeight: 100,
    qldWeight: 0,
    contributionQqqWeight: 100,
    contributionQldWeight: 0,
    leverage: { ...base.leverage, enabled: false },
  },
})

/** IRR of the money actually paid out; the last payout is whatever was left. */
const calculateDepletedIrr = (
  account: SimulationResult,
  marketData: MarketDataRow[],
  config: AssetConfig,
): number => {
  const end = marketData.findIndex((row) => row.date === account.bankruptcyDate)
  const cashFlows = marketData.map((row, index) =>
    index < end ? -getExternalStrategyFlow(row.date, index, config) : 0,
  )
  const lastShares = account.history[end - 1]?.shares.QQQ ?? 0
  cashFlows[end] = lastShares * marketData[end].qqqClose
  return calculateIRRFromCashFlows(cashFlows)
}

/**
 * The benchmark answers two questions. Would the money have lasted? The account makes the same
 * withdrawals as the plan, and depletedDate says when it was used up. How did the asset do?
 * Return and risk are time-weighted, so they must not stop, or turn into -100%, on that date.
 */
export const runBenchmarkBacktest = (
  marketData: MarketDataRow[],
  base: AssetConfig,
): SimulationResult => {
  const benchmark = buildBenchmarkProfile(base)
  const run = (config: AssetConfig): SimulationResult =>
    runBacktest(
      marketData,
      getStrategyByType(benchmark.strategyType),
      config,
      benchmark.name,
      benchmark.color,
    )

  const account = run(benchmark.config)
  if (!account.isBankrupt) return account

  const asset = run({
    ...benchmark.config,
    initialCapital: benchmark.config.initialCapital || 1,
    contributionAmount: 0,
    withdrawalAmount: 0,
  })

  return {
    ...account,
    isBankrupt: false,
    bankruptcyDate: null,
    bankruptcyReason: null,
    depletedDate: account.bankruptcyDate,
    navHistory: asset.history,
    metrics: {
      ...asset.metrics,
      finalBalance: account.metrics.finalBalance,
      realFinalBalance: account.metrics.realFinalBalance,
      irr: calculateDepletedIrr(account, marketData, benchmark.config),
    },
  }
}
