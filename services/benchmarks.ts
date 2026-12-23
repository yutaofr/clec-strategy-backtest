import { AssetConfig, Profile } from '../types'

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
