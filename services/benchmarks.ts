import { AssetConfig, MarketDataRow, Profile, SimulationResult } from '../types'
import { getExternalStrategyFlow } from './accounting'
import { calculateIRRFromCashFlows } from './financeMath'
import { runBacktest } from './simulationEngine'
import { getStrategyByType } from './strategies'

const buyAndHoldConfig = (
  base: AssetConfig,
  qqqWeight: number,
  qldWeight: number,
): AssetConfig => ({
  ...base,
  qqqWeight,
  qldWeight,
  contributionQqqWeight: qqqWeight,
  contributionQldWeight: qldWeight,
  leverage: { ...base.leverage, enabled: false },
})

/** Unleveraged 100% QQQ and 100% QLD, with the same capital and contributions as `base`. */
export const buildBenchmarkProfiles = (base: AssetConfig): Profile[] => [
  {
    id: 'benchmark-qqq',
    name: 'Benchmark: QQQ',
    color: '#64748b',
    strategyType: 'NO_REBALANCE',
    config: buyAndHoldConfig(base, 100, 0),
  },
  {
    id: 'benchmark-qld',
    name: 'Benchmark: QLD',
    color: '#94a3b8',
    strategyType: 'NO_REBALANCE',
    config: buyAndHoldConfig(base, 0, 100),
  },
]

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
  const lastShares = account.history[end - 1]?.shares ?? { QQQ: 0, QLD: 0 }
  cashFlows[end] =
    lastShares.QQQ * marketData[end].qqqClose + lastShares.QLD * marketData[end].qldClose
  return calculateIRRFromCashFlows(cashFlows)
}

/**
 * A benchmark answers two questions. Would the money have lasted? The account makes the same
 * withdrawals as the plan, and depletedDate says when it was used up. How did the asset do?
 * Return and risk are time-weighted, so they must not stop, or turn into -100%, on that date.
 */
const runBenchmark = (marketData: MarketDataRow[], benchmark: Profile): SimulationResult => {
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

export const runBenchmarkBacktests = (
  marketData: MarketDataRow[],
  base: AssetConfig,
): SimulationResult[] =>
  buildBenchmarkProfiles(base).map((benchmark) => runBenchmark(marketData, benchmark))
