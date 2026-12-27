import { MARKET_DATA } from '../constants'
import { MarketDataRow, PortfolioState } from '../types'

export interface CashExposurePoint {
  date: string
  equityPct: number
  cashPct: number
  cashAmount: number
  debtAmount: number
}

/**
 * Stocks and cash as shares of total assets, so they always add up to 100%. Debt is an amount of
 * its own: taking it off the assets first would make stocks look negative once it exceeds them.
 */
export const getCashExposure = (
  history: PortfolioState[],
  marketData: MarketDataRow[] = MARKET_DATA,
): CashExposurePoint[] => {
  const prices = new Map(marketData.map((row) => [row.date, row]))

  return history.map(({ date, shares, cashBalance, debtBalance, accruedInterest }) => {
    const row = prices.get(date)
    const stocks = row ? shares.QQQ * row.qqqClose + shares.QLD * row.qldClose : 0
    const assets = stocks + cashBalance
    return {
      date,
      equityPct: assets > 0 ? (stocks / assets) * 100 : 0,
      cashPct: assets > 0 ? (cashBalance / assets) * 100 : 0,
      cashAmount: cashBalance,
      debtAmount: debtBalance + accruedInterest,
    }
  })
}
