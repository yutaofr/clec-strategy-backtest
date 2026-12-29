import { AssetConfig, MarketDataRow, PortfolioState } from '../types'

export const ACCOUNTING_EPSILON = 1e-6
export const INITIAL_UNIT_NAV = 1
export const NAV_MIN_EQUITY = ACCOUNTING_EPSILON

/** The monthly rate that compounds to `annualPercent` over a year. */
export const toMonthlyRate = (annualPercent: number): number =>
  Math.pow(1 + annualPercent / 100, 1 / 12) - 1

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

/** Withdrawals never happen in the first month: the initial capital is what is left to invest. */
export const isWithdrawalMonth = (
  date: string,
  monthIndex: number,
  config: AssetConfig,
): boolean => {
  if (monthIndex === 0) return false
  return config.withdrawalIntervalMonths !== 12 || date.substring(5, 7) === '01'
}

export const getContribution = (date: string, monthIndex: number, config: AssetConfig): number =>
  isContributionMonth(date, monthIndex, config) ? config.contributionAmount : 0

export const getWithdrawal = (date: string, monthIndex: number, config: AssetConfig): number =>
  isWithdrawalMonth(date, monthIndex, config) ? (config.withdrawalAmount ?? 0) : 0

/** Money added by the investor this month, minus money withdrawn. */
export const getExternalStrategyFlow = (
  date: string,
  monthIndex: number,
  config: AssetConfig,
): number => {
  if (monthIndex === 0) {
    return config.initialCapital
  }

  return getContribution(date, monthIndex, config) - getWithdrawal(date, monthIndex, config)
}

export interface BalanceSheetRow {
  qqqVal: number
  qldVal: number
  totalAssets: number
  principalDebt: number
  accruedInterest: number
  totalLiabilities: number
  equity: number
}

export const computeBalanceSheetRow = (
  state: PortfolioState,
  marketRow: MarketDataRow | undefined,
): BalanceSheetRow => {
  const qqqVal = state.shares.QQQ * (marketRow?.qqqClose || 0)
  const qldVal = state.shares.QLD * (marketRow?.qldClose || 0)
  const totalAssets = qqqVal + qldVal + state.cashBalance
  const principalDebt = state.debtBalance
  const accruedInterest = state.accruedInterest
  const totalLiabilities = principalDebt + accruedInterest
  const equity = state.totalValue

  return {
    qqqVal,
    qldVal,
    totalAssets,
    principalDebt,
    accruedInterest,
    totalLiabilities,
    equity,
  }
}
