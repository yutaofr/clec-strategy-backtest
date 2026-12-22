import { AssetConfig, MarketDataRow } from '../types'

export const ACCOUNTING_EPSILON = 1e-6

export interface AllocationWeights {
  qqq: number
  qld: number
  cash: number
}

export const normalizeAllocationWeights = (
  qqqWeight: number,
  qldWeight: number,
): AllocationWeights => {
  let qqq = Math.max(0, qqqWeight)
  let qld = Math.max(0, qldWeight)
  const sum = qqq + qld

  if (sum > 100) {
    const scale = 100 / sum
    qqq *= scale
    qld *= scale
    return {
      qqq: qqq / 100,
      qld: qld / 100,
      cash: 0,
    }
  }

  return {
    qqq: qqq / 100,
    qld: qld / 100,
    cash: (100 - sum) / 100,
  }
}

export const clampPledgeRatio = (ratio: number | undefined, fallback: number): number => {
  const value = ratio ?? fallback
  return Math.min(1, Math.max(0, value))
}

export const getEffectiveLowPrices = (row: MarketDataRow): { qqqLow: number; qldLow: number } => ({
  qqqLow: Math.min(row.qqqLow, row.qqqClose),
  qldLow: Math.min(row.qldLow, row.qldClose),
})

export const isContributionMonth = (
  date: string,
  monthIndex: number,
  config: AssetConfig,
): boolean => {
  if (monthIndex === 0 || config.contributionIntervalMonths <= 0) {
    return false
  }

  if (config.contributionIntervalMonths === 12) {
    const month = parseInt(date.substring(5, 7), 10)
    return month === (config.yearlyContributionMonth || 12)
  }

  return monthIndex % config.contributionIntervalMonths === 0
}

export const getExternalStrategyFlow = (
  date: string,
  monthIndex: number,
  config: AssetConfig,
): number => {
  if (monthIndex === 0) {
    return config.initialCapital
  }

  if (isContributionMonth(date, monthIndex, config)) {
    return config.contributionAmount
  }

  return 0
}
