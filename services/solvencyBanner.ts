import { BankruptcyReason, SimulationResult } from '../types'

export type BankruptcyDescKey =
  | 'bankruptcyDescLtv'
  | 'bankruptcyDescNegativeCash'
  | 'bankruptcyDescNegativeShares'
  | 'bankruptcyDescMixed'

export type BankruptcyReasonLabelKey =
  | 'bankruptcyReasonLtv'
  | 'bankruptcyReasonNegativeCash'
  | 'bankruptcyReasonNegativeShares'

export const getBankruptcyReasonLabelKey = (
  reason: BankruptcyReason | null | undefined,
): BankruptcyReasonLabelKey | null => {
  switch (reason) {
    case 'LTV_EXCEEDED':
      return 'bankruptcyReasonLtv'
    case 'NEGATIVE_CASH':
      return 'bankruptcyReasonNegativeCash'
    case 'NEGATIVE_SHARES':
      return 'bankruptcyReasonNegativeShares'
    default:
      return null
  }
}

export const getBankruptcyDescKey = (bankruptStrategies: SimulationResult[]): BankruptcyDescKey => {
  if (bankruptStrategies.length === 0) {
    return 'bankruptcyDescMixed'
  }

  const firstReason = bankruptStrategies[0].bankruptcyReason
  if (firstReason === null || firstReason === undefined) {
    return 'bankruptcyDescMixed'
  }

  const allSame = bankruptStrategies.every((s) => s.bankruptcyReason === firstReason)
  if (!allSame) {
    return 'bankruptcyDescMixed'
  }

  switch (firstReason) {
    case 'LTV_EXCEEDED':
      return 'bankruptcyDescLtv'
    case 'NEGATIVE_CASH':
      return 'bankruptcyDescNegativeCash'
    case 'NEGATIVE_SHARES':
      return 'bankruptcyDescNegativeShares'
    default:
      return 'bankruptcyDescMixed'
  }
}

/** Date Unit NAV first hit 0 on a run that was never liquidated, or null when it never did. */
export const getNavWipeoutDate = (result: SimulationResult): string | null => {
  if (result.isBankrupt) return null
  return result.history.find((state) => state.unitNav === 0)?.date ?? null
}

export const hasSurvivingNavWipeout = (result: SimulationResult): boolean =>
  getNavWipeoutDate(result) !== null
