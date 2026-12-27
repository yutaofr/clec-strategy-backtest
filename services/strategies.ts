import {
  AssetConfig,
  MarketDataRow,
  PortfolioState,
  StrategyFunction,
  StrategyType,
} from '../types'
import { isContributionMonth, normalizeAllocationWeights } from './accounting'

interface CashAdequacyResult {
  isAdequate: boolean
  shortfall: number
  targetCash: number
}

interface StrategyMemory extends Record<string, unknown> {
  currentYear?: number
  yearInflow?: number
  startQLDVal?: number
  endQldVal?: number
  lastAction?: string
}

const SHARE_DUST_EPSILON = 1e-12

const clampRemainingShares = (remaining: number): number => {
  if (remaining < 0 && remaining >= -SHARE_DUST_EPSILON) {
    return 0
  }
  return Math.max(0, remaining)
}

const executeProfitHarvest = (
  state: PortfolioState,
  profit: number,
  currentQLDVal: number,
  qldClose: number,
): number => {
  const actualSellAmount = Math.max(0, Math.min(profit / 3, currentQLDVal))
  if (actualSellAmount <= 0 || qldClose <= 0) {
    return 0
  }
  const sharesToSell = actualSellAmount / qldClose
  state.shares.QLD = clampRemainingShares(state.shares.QLD - sharesToSell)
  return actualSellAmount
}

/**
 * A withdrawal can take more from one asset than the account holds. The rest then comes from
 * cash, QQQ and QLD, in that order. Cash ends up negative only once everything has been sold.
 */
const coverShortfall = (state: PortfolioState, { qqqClose, qldClose }: MarketDataRow): void => {
  const { shares } = state
  if (state.cashBalance >= 0 && shares.QQQ >= 0 && shares.QLD >= 0) return

  let shortfall =
    Math.max(0, -state.cashBalance) +
    Math.max(0, -shares.QQQ) * qqqClose +
    Math.max(0, -shares.QLD) * qldClose

  const cashUsed = Math.min(Math.max(0, state.cashBalance), shortfall)
  state.cashBalance = Math.max(0, state.cashBalance) - cashUsed
  shortfall -= cashUsed

  const sell = (held: number, price: number): number => {
    const value = Math.max(0, held) * price
    if (value <= shortfall) {
      shortfall -= value
      return 0
    }
    const remaining = held - shortfall / price
    shortfall = 0
    return remaining
  }
  shares.QQQ = sell(shares.QQQ, qqqClose)
  shares.QLD = sell(shares.QLD, qldClose)

  if (shortfall > 0) state.cashBalance = -shortfall
}

/** Net money moved into QLD by this month's contribution or withdrawal. */
const getQldInflow = (
  before: PortfolioState,
  after: PortfolioState,
  marketData: MarketDataRow,
  config: AssetConfig,
  monthIndex: number,
): number => {
  if (!isContributionMonth(marketData.date, monthIndex, config)) return 0
  // A withdrawal may have sold more or less QLD than its weight says
  if (config.contributionAmount < 0) {
    return (after.shares.QLD - before.shares.QLD) * marketData.qldClose
  }
  const { qld } = normalizeAllocationWeights(
    config.contributionQqqWeight,
    config.contributionQldWeight,
  )
  return config.contributionAmount * qld
}

/**
 * Strategy: No Rebalancing (Buy & Hold + DCA)
 * T=0: Buy based on PORTFOLIO weights (Initial Capital).
 * T>0: Buy using contribution amount based on CONTRIBUTION weights.
 * No yearly rebalancing is performed.
 */
export const strategyNoRebalance: StrategyFunction = (state, marketData, config, monthIndex) => {
  const isFirstMonth = monthIndex === 0
  const newState: PortfolioState = {
    ...state,
    date: marketData.date,
    shares: { ...state.shares },
    strategyMemory: { ...state.strategyMemory },
  }

  if (isFirstMonth) {
    const weights = normalizeAllocationWeights(config.qqqWeight, config.qldWeight)
    newState.shares = {
      QQQ: (config.initialCapital * weights.qqq) / marketData.qqqClose,
      QLD: (config.initialCapital * weights.qld) / marketData.qldClose,
    }
    newState.cashBalance = config.initialCapital * weights.cash
  } else if (isContributionMonth(marketData.date, monthIndex, config)) {
    const contribWeights = normalizeAllocationWeights(
      config.contributionQqqWeight,
      config.contributionQldWeight,
    )

    const qqqBuy = config.contributionAmount * contribWeights.qqq
    const qldBuy = config.contributionAmount * contribWeights.qld
    const cashAdd = config.contributionAmount * contribWeights.cash

    newState.shares.QQQ += qqqBuy / marketData.qqqClose
    newState.shares.QLD += qldBuy / marketData.qldClose
    newState.cashBalance += cashAdd
    if (config.contributionAmount < 0) coverShortfall(newState, marketData)
  }

  newState.totalValue =
    newState.shares.QQQ * marketData.qqqClose +
    newState.shares.QLD * marketData.qldClose +
    newState.cashBalance

  return newState
}

/**
 * Strategy: Yearly Rebalancing
 * Standard DCA (using contrib weights), but rebalances to PORTFOLIO weights in January.
 */
export const strategyRebalance: StrategyFunction = (state, marketData, config, monthIndex) => {
  const isFirstMonth = monthIndex === 0
  const newState = strategyNoRebalance(state, marketData, config, monthIndex) // Apply base logic first

  const currentMonth = parseInt(marketData.date.substring(5, 7)) - 1

  // Rebalance in January (Month 0) - but not the very first month of simulation
  if (currentMonth === 0 && !isFirstMonth) {
    const totalVal = newState.totalValue
    const targetWeights = normalizeAllocationWeights(config.qqqWeight, config.qldWeight)

    // Reset shares to target weights
    newState.shares.QQQ = (totalVal * targetWeights.qqq) / marketData.qqqClose
    newState.shares.QLD = (totalVal * targetWeights.qld) / marketData.qldClose
    newState.cashBalance = totalVal * targetWeights.cash
  }

  return newState
}

/**
 * Strategy: Smart Adjust
 * Complex logic using strategyMemory: harvests profits in bull markets and buys dips.
 */
export const strategySmart: StrategyFunction = (state, marketData, config, monthIndex) => {
  const isFirstMonth = monthIndex === 0

  // 1. Initialize or copy memory
  const memory: StrategyMemory = { ...state.strategyMemory }
  const currentYear = parseInt(marketData.date.substring(0, 4))
  const currentMonth = parseInt(marketData.date.substring(5, 7)) - 1

  // 2. Handle Year Transition / Init
  if (isFirstMonth || memory.currentYear !== currentYear) {
    memory.currentYear = currentYear
    memory.yearInflow = 0

    if (!isFirstMonth) {
      memory.startQLDVal = memory.endQldVal ?? state.shares.QLD * marketData.qldClose
    }
  }

  // 3. Apply Base Logic (No Rebalance)
  const newState = strategyNoRebalance(state, marketData, config, monthIndex)

  // If this was the first month, set the tracking var now that shares are bought
  if (isFirstMonth) {
    memory.startQLDVal = newState.shares.QLD * marketData.qldClose
  }

  // Track inflow into QLD specifically for the logic "QLD Profit"
  memory.yearInflow =
    (memory.yearInflow || 0) + getQldInflow(state, newState, marketData, config, monthIndex)

  // 4. End of Year Check (December)
  if (currentMonth === 11) {
    const currentQLDVal = newState.shares.QLD * marketData.qldClose
    // Profit = EndingValue - (StartingValue + Costs)
    const profit = currentQLDVal - ((memory.startQLDVal || 0) + (memory.yearInflow || 0))

    if (profit > 0) {
      // Rule: Sell 1/3 of Profit -> Cash (clamped to current QLD value)
      const actualSellAmount = executeProfitHarvest(
        newState,
        profit,
        currentQLDVal,
        marketData.qldClose,
      )
      if (actualSellAmount > 0) {
        newState.cashBalance += actualSellAmount
        memory.lastAction = `Sold Profit ${actualSellAmount.toFixed(2)}`
      }
    } else {
      // Rule: Buy 2% of Total Portfolio Value using Cash
      const buyAmount = newState.totalValue * 0.02

      // Can only buy if we have cash
      const actualBuyAmount = Math.min(buyAmount, newState.cashBalance)

      if (actualBuyAmount > 0) {
        const sharesToBuy = actualBuyAmount / marketData.qldClose
        newState.shares.QLD += sharesToBuy
        newState.cashBalance = Math.max(0, newState.cashBalance - actualBuyAmount)
        memory.lastAction = `Bought Dip ${actualBuyAmount.toFixed(2)}`
      }
    }
  }

  memory.endQldVal = newState.shares.QLD * marketData.qldClose

  newState.totalValue =
    newState.shares.QQQ * marketData.qqqClose +
    newState.shares.QLD * marketData.qldClose +
    newState.cashBalance

  newState.strategyMemory = memory
  return newState
}

const checkCashAdequacy = (state: PortfolioState, config: AssetConfig): CashAdequacyResult => {
  // Use configured annual expense amount, or default to 2% of initial capital if not set
  const annualExpense = config.annualExpenseAmount ?? config.initialCapital * 0.02
  const coverageYears = config.cashCoverageYears ?? 15
  const targetCash = annualExpense * coverageYears

  return {
    isAdequate: state.cashBalance >= targetCash,
    shortfall: Math.max(0, targetCash - state.cashBalance),
    targetCash,
  }
}

/**
 * Strategy: Flexible Rebalancing - Defensive (Type 1)
 * Priority: Maintain 15 years of cash buffer.
 * If Cash < Target:
 *  - Bull (QLD Profit > 0): Sell 1/3 Profit -> Cash.
 *  - Bear (QLD Profit <= 0): Sell 2% Total Value from QQQ -> Buy QLD.
 * If Cash >= Target:
 *  - Switch to Smart Rebalance logic (Sell QLD Profit -> Cash / Buy Dip).
 */
export const strategyFlexible1: StrategyFunction = (state, marketData, config, monthIndex) => {
  const isFirstMonth = monthIndex === 0
  const memory: StrategyMemory = { ...state.strategyMemory }
  const currentYear = parseInt(marketData.date.substring(0, 4))
  const currentMonth = parseInt(marketData.date.substring(5, 7)) - 1

  // Init Memory Logic same as Smart Strategy
  if (isFirstMonth || memory.currentYear !== currentYear) {
    memory.currentYear = currentYear
    memory.yearInflow = 0
    if (!isFirstMonth) {
      memory.startQLDVal = memory.endQldVal ?? state.shares.QLD * marketData.qldClose
    }
  }

  // Apply Base Logic
  const newState = strategyNoRebalance(state, marketData, config, monthIndex)

  if (isFirstMonth) {
    memory.startQLDVal = newState.shares.QLD * marketData.qldClose
  }

  // Track Inflow
  memory.yearInflow =
    (memory.yearInflow || 0) + getQldInflow(state, newState, marketData, config, monthIndex)

  // End of Year Logic
  if (currentMonth === 11) {
    const { isAdequate } = checkCashAdequacy(newState, config)
    const currentQLDVal = newState.shares.QLD * marketData.qldClose
    const profit = currentQLDVal - ((memory.startQLDVal || 0) + (memory.yearInflow || 0))

    if (!isAdequate) {
      // Defensive Mode
      if (profit > 0) {
        // Bull: Sell 1/3 QLD Profit -> Cash (clamped to current QLD value)
        const actualSellAmount = executeProfitHarvest(
          newState,
          profit,
          currentQLDVal,
          marketData.qldClose,
        )
        if (actualSellAmount > 0) {
          newState.cashBalance += actualSellAmount
          memory.lastAction = `Defensive: Harvest Cash ${actualSellAmount.toFixed(0)}`
        }
      } else {
        // Bear: Sell 2% Total Value (QQQ) -> Buy QLD
        const transferAmount = newState.totalValue * 0.02
        const qqqVal = newState.shares.QQQ * marketData.qqqClose

        // Cap at available QQQ
        const actualTransfer = Math.min(transferAmount, qqqVal)

        if (actualTransfer > 0) {
          const qqqSharesToSell = actualTransfer / marketData.qqqClose
          const qldSharesToBuy = actualTransfer / marketData.qldClose

          newState.shares.QQQ = clampRemainingShares(newState.shares.QQQ - qqqSharesToSell)
          newState.shares.QLD += qldSharesToBuy
          memory.lastAction = `Defensive: Rebalance QQQ->QLD ${actualTransfer.toFixed(0)}`
        }
      }
    } else {
      // Cash Adequate -> Smart Rebalance Logic
      if (profit > 0) {
        const actualSellAmount = executeProfitHarvest(
          newState,
          profit,
          currentQLDVal,
          marketData.qldClose,
        )
        if (actualSellAmount > 0) {
          newState.cashBalance += actualSellAmount
          memory.lastAction = `Adequate: Smart Profit ${actualSellAmount.toFixed(0)}`
        }
      } else {
        const buyAmount = newState.totalValue * 0.02
        const actualBuyAmount = Math.min(buyAmount, newState.cashBalance)
        if (actualBuyAmount > 0) {
          const sharesToBuy = actualBuyAmount / marketData.qldClose
          newState.shares.QLD += sharesToBuy
          newState.cashBalance = Math.max(0, newState.cashBalance - actualBuyAmount)
          memory.lastAction = `Adequate: Smart Dip ${actualBuyAmount.toFixed(0)}`
        }
      }
    }
  }

  memory.endQldVal = newState.shares.QLD * marketData.qldClose

  // Recalculate Totals
  newState.totalValue =
    newState.shares.QQQ * marketData.qqqClose +
    newState.shares.QLD * marketData.qldClose +
    newState.cashBalance

  newState.strategyMemory = memory
  return newState
}

/**
 * Strategy: Flexible Rebalancing - Aggressive (Type 2)
 * Priority: Maintain 15 years of cash buffer.
 * If Cash < Target:
 *  - Fallback to Flexible Type 1 (Defensive) behavior.
 * If Cash >= Target:
 *  - Bull (QLD Profit > 0): Sell 1/3 Profit -> Buy QQQ (NOT Cash).
 *  - Bear (QLD Profit <= 0): Smart Rebalance (Buy QLD Dip with Cash).
 */
export const strategyFlexible2: StrategyFunction = (state, marketData, config, monthIndex) => {
  const isFirstMonth = monthIndex === 0
  const memory: StrategyMemory = { ...state.strategyMemory }
  const currentYear = parseInt(marketData.date.substring(0, 4))
  const currentMonth = parseInt(marketData.date.substring(5, 7)) - 1

  if (isFirstMonth || memory.currentYear !== currentYear) {
    memory.currentYear = currentYear
    memory.yearInflow = 0
    if (!isFirstMonth) {
      memory.startQLDVal = memory.endQldVal ?? state.shares.QLD * marketData.qldClose
    }
  }

  const newState = strategyNoRebalance(state, marketData, config, monthIndex)

  if (isFirstMonth) {
    memory.startQLDVal = newState.shares.QLD * marketData.qldClose
  }

  memory.yearInflow =
    (memory.yearInflow || 0) + getQldInflow(state, newState, marketData, config, monthIndex)

  if (currentMonth === 11) {
    const { isAdequate } = checkCashAdequacy(newState, config)
    const currentQLDVal = newState.shares.QLD * marketData.qldClose
    const profit = currentQLDVal - ((memory.startQLDVal || 0) + (memory.yearInflow || 0))

    if (!isAdequate) {
      // Fallback to Defensive (Same as Flex 1)
      if (profit > 0) {
        const actualSellAmount = executeProfitHarvest(
          newState,
          profit,
          currentQLDVal,
          marketData.qldClose,
        )
        if (actualSellAmount > 0) {
          newState.cashBalance += actualSellAmount
          memory.lastAction = `Defensive: Harvest Cash ${actualSellAmount.toFixed(0)}`
        }
      } else {
        const transferAmount = newState.totalValue * 0.02
        const qqqVal = newState.shares.QQQ * marketData.qqqClose
        const actualTransfer = Math.min(transferAmount, qqqVal)

        if (actualTransfer > 0) {
          const qqqSharesToSell = actualTransfer / marketData.qqqClose
          const qldSharesToBuy = actualTransfer / marketData.qldClose
          newState.shares.QQQ = clampRemainingShares(newState.shares.QQQ - qqqSharesToSell)
          newState.shares.QLD += qldSharesToBuy
          memory.lastAction = `Defensive: Rebalance QQQ->QLD ${actualTransfer.toFixed(0)}`
        }
      }
    } else {
      // Aggressive Mode
      if (profit > 0 && marketData.qqqClose > 0) {
        // Bull: Sell 1/3 Profit -> Buy QQQ (clamped to current QLD value)
        const actualSellAmount = executeProfitHarvest(
          newState,
          profit,
          currentQLDVal,
          marketData.qldClose,
        )
        if (actualSellAmount > 0) {
          const sharesToBuyQQQ = actualSellAmount / marketData.qqqClose
          newState.shares.QQQ += sharesToBuyQQQ
          // Cash remains unchanged
          memory.lastAction = `Aggressive: Profit to QQQ ${actualSellAmount.toFixed(0)}`
        }
      } else if (profit <= 0) {
        // Bear: Smart Rebalance (Buy Dip with Cash)
        const buyAmount = newState.totalValue * 0.02
        const actualBuyAmount = Math.min(buyAmount, newState.cashBalance)
        if (actualBuyAmount > 0) {
          const sharesToBuy = actualBuyAmount / marketData.qldClose
          newState.shares.QLD += sharesToBuy
          newState.cashBalance = Math.max(0, newState.cashBalance - actualBuyAmount)
          memory.lastAction = `Aggressive: Buy Dip ${actualBuyAmount.toFixed(0)}`
        }
      }
    }
  }

  memory.endQldVal = newState.shares.QLD * marketData.qldClose

  newState.totalValue =
    newState.shares.QQQ * marketData.qqqClose +
    newState.shares.QLD * marketData.qldClose +
    newState.cashBalance

  newState.strategyMemory = memory
  return newState
}

export const getStrategyByType = (type: StrategyType): StrategyFunction => {
  switch (type) {
    case 'NO_REBALANCE':
      return strategyNoRebalance
    case 'REBALANCE':
      return strategyRebalance
    case 'SMART':
      return strategySmart
    case 'FLEXIBLE_1':
      return strategyFlexible1
    case 'FLEXIBLE_2':
      return strategyFlexible2
    default:
      return strategyNoRebalance
  }
}
