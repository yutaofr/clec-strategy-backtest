import { AssetConfig, BankruptcyReason, StrategyType } from '../../types'
import {
  ACCOUNTING_EPSILON,
  AllocationWeights,
  INITIAL_UNIT_NAV,
  NAV_MIN_EQUITY,
  clampPledgeRatio,
  normalizeAllocationWeights,
  toMonthlyRate,
} from '../accounting'
import { FIELDS_PER_MONTH } from './sampler'

/**
 * Allocation-free twin of runBacktest + strategies.ts for Monte Carlo.
 *
 * It keeps no monthly ledger, which makes it 30+ times faster. The rules and the order of
 * floating-point operations deliberately mirror the engine, and monteCarloKernel.test.ts requires
 * identical results. Any change to trading, interest, solvency or NAV rules must be made in both.
 */

const DECEMBER = 11

export interface CompiledPlan {
  strategyType: StrategyType
  config: AssetConfig
  initialWeights: AllocationWeights
  contributionWeights: AllocationWeights
  monthlyCashRate: number
  monthlyLoanRate: number
  targetCash: number
  qqqPledge: number
  qldPledge: number
  cashPledge: number
}

export interface PathOutcome {
  finalBalance: number
  unitNav: number
  maxDrawdown: number // 0-1
  bankruptcyReason: BankruptcyReason | null
  bankruptcyMonth: number // -1 when solvent
  invested: number
  withdrawn: number
}

export const createOutcome = (): PathOutcome => ({
  finalBalance: 0,
  unitNav: 0,
  maxDrawdown: 0,
  bankruptcyReason: null,
  bankruptcyMonth: -1,
  invested: 0,
  withdrawn: 0,
})

export const compilePlan = (strategyType: StrategyType, config: AssetConfig): CompiledPlan => {
  const { leverage } = config
  return {
    strategyType,
    config,
    initialWeights: normalizeAllocationWeights(config.qqqWeight, config.qldWeight),
    contributionWeights: normalizeAllocationWeights(
      config.contributionQqqWeight,
      config.contributionQldWeight,
    ),
    monthlyCashRate: toMonthlyRate(config.cashYieldAnnual),
    monthlyLoanRate: leverage.enabled ? toMonthlyRate(leverage.interestRate) : 0,
    targetCash:
      (config.annualExpenseAmount ?? config.initialCapital * 0.02) *
      (config.cashCoverageYears ?? 15),
    qqqPledge: clampPledgeRatio(leverage.qqqPledgeRatio, 0.7),
    qldPledge: clampPledgeRatio(leverage.qldPledgeRatio, 0.0),
    cashPledge: clampPledgeRatio(leverage.cashPledgeRatio, 0.95),
  }
}

/** Simulated paths start in January, so the calendar month follows from the index. */
export const isSimulatedContributionMonth = (month: number, config: AssetConfig): boolean => {
  const interval = config.contributionIntervalMonths
  if (month === 0 || interval <= 0) return false
  if (interval === 12) return (month % 12) + 1 === (config.yearlyContributionMonth || 12)
  return month % interval === 0
}

export const isSimulatedWithdrawalMonth = (month: number, config: AssetConfig): boolean =>
  month > 0 && (config.withdrawalIntervalMonths !== 12 || month % 12 === 0)

/**
 * Runs one plan over one price path, starting in January.
 * Writes each year-end balance to `yearly[offset + year * stride]`; after bankruptcy nothing more
 * is written, so `yearly` must start zeroed.
 */
export const runPath = (
  plan: CompiledPlan,
  prices: Float64Array,
  months: number,
  outcome: PathOutcome,
  yearly: Float64Array,
  offset: number,
  stride: number,
): void => {
  const { strategyType, config, initialWeights, contributionWeights } = plan
  const { leverage } = config
  const harvests = strategyType !== 'NO_REBALANCE' && strategyType !== 'REBALANCE'

  let qqq = 0
  let qld = 0
  let cash = 0
  let debt = 0
  let accrued = 0
  let equity = 0
  let nav = INITIAL_UNIT_NAV
  let peakNav = INITIAL_UNIT_NAV
  let maxDrawdown = 0
  let yearStartQld = 0
  let yearInflow = 0
  let lastQldValue = 0
  let invested = 0
  let withdrawn = 0
  let bankruptcyReason: BankruptcyReason | null = null
  let bankruptcyMonth = -1

  for (let month = 0; month < months; month++) {
    const row = month * FIELDS_PER_MONTH
    const qqqClose = prices[row]
    const qldClose = prices[row + 1]
    const calendarMonth = month % 12
    const previousLiability = debt + accrued

    // 1. Interest on cash and debt
    if (month > 0) {
      const interestEarned = cash * plan.monthlyCashRate
      if (interestEarned > 0) cash += interestEarned

      const interestDue = leverage.enabled && debt > 0 ? debt * plan.monthlyLoanRate : 0
      if (interestDue > 0) {
        const interestType = leverage.interestType || 'CAPITALIZED'
        if (interestType === 'CAPITALIZED') {
          debt += interestDue
        } else if (interestType === 'MATURITY') {
          accrued += interestDue
        } else if (cash >= interestDue) {
          cash -= interestDue
        } else {
          debt += interestDue - cash
          cash = 0
        }
      }
    }

    const preFlowEquity = qqq * qqqClose + qld * qldClose + cash - (debt + accrued)

    // 2. Deposits, withdrawals and strategy trades
    let contribution = 0
    let withdrawal = 0
    if (month === 0) {
      contribution = config.initialCapital
      qqq = (contribution * initialWeights.qqq) / qqqClose
      qld = (contribution * initialWeights.qld) / qldClose
      cash = contribution * initialWeights.cash
      yearStartQld = qld * qldClose
    } else {
      if (calendarMonth === 0) {
        yearStartQld = lastQldValue
        yearInflow = 0
      }
      const qldBefore = qld
      if (isSimulatedContributionMonth(month, config)) {
        contribution = config.contributionAmount
        qqq += (contribution * contributionWeights.qqq) / qqqClose
        qld += (contribution * contributionWeights.qld) / qldClose
        cash += contribution * contributionWeights.cash
      }
      if (isSimulatedWithdrawalMonth(month, config)) {
        withdrawal = config.withdrawalAmount ?? 0
        cash -= withdrawal

        // What cash cannot pay comes from QQQ, then QLD
        if (cash < 0) {
          let shortfall = -cash
          cash = 0

          const qqqValue = qqq * qqqClose
          if (qqqValue <= shortfall) {
            shortfall -= qqqValue
            qqq = 0
          } else {
            qqq -= shortfall / qqqClose
            shortfall = 0
          }

          const qldValue = qld * qldClose
          if (qldValue <= shortfall) {
            shortfall -= qldValue
            qld = 0
          } else {
            qld -= shortfall / qldClose
            shortfall = 0
          }

          if (shortfall > 0) cash = -shortfall
        }
      }
      yearInflow +=
        withdrawal > 0 ? (qld - qldBefore) * qldClose : contribution * contributionWeights.qld
    }

    if (strategyType === 'REBALANCE') {
      if (calendarMonth === 0 && month > 0) {
        const total = qqq * qqqClose + qld * qldClose + cash
        if (total > 0) {
          qqq = (total * initialWeights.qqq) / qqqClose
          qld = (total * initialWeights.qld) / qldClose
          cash = total * initialWeights.cash
        }
      }
    } else if (harvests) {
      if (calendarMonth === DECEMBER) {
        const total = qqq * qqqClose + qld * qldClose + cash
        const qldValue = qld * qldClose
        const profit = qldValue - (yearStartQld + yearInflow)
        const usesSmartRules = strategyType === 'SMART' || cash >= plan.targetCash

        if (profit > 0) {
          const sellAmount = Math.max(0, Math.min(profit / 3, qldValue))
          if (sellAmount > 0) {
            qld = Math.max(0, qld - sellAmount / qldClose)
            if (strategyType === 'FLEXIBLE_2' && usesSmartRules) qqq += sellAmount / qqqClose
            else cash += sellAmount
          }
        } else if (usesSmartRules) {
          const buyAmount = Math.min(total * 0.02, cash)
          if (buyAmount > 0) {
            qld += buyAmount / qldClose
            cash = Math.max(0, cash - buyAmount)
          }
        } else {
          const transferAmount = Math.min(total * 0.02, qqq * qqqClose)
          if (transferAmount > 0) {
            qqq = Math.max(0, qqq - transferAmount / qqqClose)
            qld += transferAmount / qldClose
          }
        }
      }
      lastQldValue = qld * qldClose
    }

    invested += contribution

    // 2b. Nothing was left to pay the withdrawal with
    if (Math.min(cash, qqq, qld) < -ACCOUNTING_EPSILON) {
      bankruptcyReason = 'ASSETS_DEPLETED'
    } else {
      cash = Math.max(0, cash)
      qqq = Math.max(0, qqq)
      qld = Math.max(0, qld)
    }

    // A withdrawal that empties the account was never paid out in full, so it does not count
    if (bankruptcyReason === null) withdrawn += withdrawal

    // 3. Pledged borrowing at close, solvency at the month's low
    let borrowed = 0
    if (leverage.enabled && bankruptcyReason === null) {
      const qqqValue = qqq * qqqClose
      const qldValue = qld * qldClose
      const collateral =
        qqqValue * plan.qqqPledge + cash * plan.cashPledge + qldValue * plan.qldPledge

      if (calendarMonth === 0 && collateral > 0) {
        const borrowAmount =
          leverage.withdrawType === 'PERCENT'
            ? Math.max(0, qqqValue + qldValue + cash) * (leverage.withdrawValue / 100)
            : leverage.withdrawValue *
              Math.pow(1 + (leverage.inflationRate || 0) / 100, Math.floor(month / 12))
        if (borrowAmount > 0) {
          debt += borrowAmount
          borrowed = borrowAmount
        }
      }

      const qqqLowValue = qqq * prices[row + 2]
      const qldLowValue = qld * prices[row + 3]
      const denominator =
        leverage.ltvBasis === 'COLLATERAL'
          ? qqqLowValue * plan.qqqPledge + cash * plan.cashPledge + qldLowValue * plan.qldPledge
          : qqqLowValue + qldLowValue + cash
      const liability = debt + accrued
      const rawLtv = denominator > 0 ? (liability / denominator) * 100 : 9999
      const ltv = liability <= 0 ? 0 : Number.isFinite(rawLtv) ? rawLtv : 9999
      if (ltv > leverage.maxLtv) bankruptcyReason = 'LTV_EXCEEDED'
    }

    if (bankruptcyReason !== null) {
      bankruptcyMonth = month
      equity = 0
      nav = 0
      maxDrawdown = 1
      break
    }

    // Reached only when the loan did not break the LTV limit, so it was really paid out
    withdrawn += borrowed

    // 4. Value at close and unit NAV
    const liability = debt + accrued
    const nextEquity = Math.max(0, qqq * qqqClose + qld * qldClose + cash - liability)

    if (nextEquity <= NAV_MIN_EQUITY && liability > 0) {
      nav = 0
    } else if (month > 0 && nav > 0) {
      if (equity <= NAV_MIN_EQUITY) {
        if (previousLiability > 0) nav = 0
      } else if (preFlowEquity <= 0) {
        nav = 0
      } else {
        nav *= preFlowEquity / equity
        if (!Number.isFinite(nav) || nav <= 0 || !Number.isFinite(nextEquity / nav)) nav = 0
      }
    }
    equity = nextEquity

    if (nav > peakNav) peakNav = nav
    const drawdown = (peakNav - nav) / peakNav
    if (drawdown > maxDrawdown) maxDrawdown = drawdown

    if (calendarMonth === DECEMBER) yearly[offset + ((month / 12) | 0) * stride] = equity
  }

  outcome.finalBalance = equity
  outcome.unitNav = nav
  outcome.maxDrawdown = maxDrawdown
  outcome.bankruptcyReason = bankruptcyReason
  outcome.bankruptcyMonth = bankruptcyMonth
  outcome.invested = invested
  outcome.withdrawn = withdrawn
}
