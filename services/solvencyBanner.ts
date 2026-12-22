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
