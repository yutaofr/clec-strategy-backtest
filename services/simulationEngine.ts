import {
  AssetConfig,
  BankruptcyReason,
  FinancialEvent,
  MarketDataRow,
  PortfolioState,
  SimulationOptions,
  SimulationResult,
  StrategyFunction,
} from '../types'
import {
  ACCOUNTING_EPSILON,
  INITIAL_UNIT_NAV,
  NAV_MIN_EQUITY,
  clampPledgeRatio,
  getEffectiveLowPrices,
  getExternalStrategyFlow,
} from './accounting'
import {
  calculateCAGR,
  calculateIRRFromCashFlows,
  calculateMaxDrawdown,
  calculateSharpeRatio,
  calculateMaxRecoveryTime,
  calculateAnnualReturns,
  calculateRealValue,
  calculateUlcerIndex,
  findFirstActiveNavIndex,
} from './financeMath'

interface UnitNavState {
  unitNav: number
  units: number
}

const WIPED_OUT: UnitNavState = { unitNav: 0, units: 0 }

/**
 * Month-end Unit NAV (TWR) for a surviving month.
 * External flows (DCA, withdrawals, pledged borrowing) happen at month end, so only
 * preFlowEquity / prev.totalValue moves the NAV; flows change units instead.
 * A NAV of 0 is absorbing: later deposits never revive the original investment.
 */
const computeSurvivingUnitNav = (
  prev: PortfolioState | undefined,
  preFlowEquity: number,
  totalValue: number,
  totalLiability: number,
): UnitNavState => {
  // Indebted with no equity left: wiped out this very month (including the first and last month)
  if (totalValue <= NAV_MIN_EQUITY && totalLiability > 0) return WIPED_OUT
  if (!prev) return { unitNav: INITIAL_UNIT_NAV, units: totalValue / INITIAL_UNIT_NAV }
  if (prev.unitNav <= 0) return WIPED_OUT

  if (prev.totalValue <= NAV_MIN_EQUITY) {
    if (prev.debtBalance + prev.accruedInterest > 0) return WIPED_OUT
    // Debt-free and empty: nothing was at risk, so the NAV stays frozen
    return { unitNav: prev.unitNav, units: totalValue / prev.unitNav }
  }

  // Original equity was lost before any same-month deposit arrived
  if (preFlowEquity <= 0) return WIPED_OUT

  const unitNav = prev.unitNav * (preFlowEquity / prev.totalValue)
  const units = totalValue / unitNav
  if (!Number.isFinite(unitNav) || unitNav <= 0 || !Number.isFinite(units)) return WIPED_OUT
  return { unitNav, units }
}

export const runBacktest = (
  marketData: MarketDataRow[],
  strategyFunc: StrategyFunction,
  config: AssetConfig,
  strategyName: string,
  color: string = '#000000',
  options?: SimulationOptions,
): SimulationResult => {
  const inflationRate = config.leverage?.inflationRate || 0

  if (marketData.length === 0) {
    return {
      strategyName,
      color,
      isLeveraged: Boolean(config.leverage?.enabled),
      history: [],
      isBankrupt: false,
      bankruptcyDate: null,
      bankruptcyReason: null,
      metrics: {
        finalBalance: 0,
        cagr: 0,
        maxDrawdown: 0,
        sharpeRatio: 0,
        irr: 0,
        realFinalBalance: 0,
        worstYearReturn: 0,
        maxRecoveryMonths: 0,
        calmarRatio: 0,
        painIndex: 0,
        inflationRate,
      },
    }
  }

  const recordEvents = options?.recordEvents ?? true
  const history: PortfolioState[] = []
  const investorCashFlows = new Array<number>(marketData.length).fill(0)

  // Initial empty state
  let currentState: PortfolioState = {
    date: marketData[0].date,
    shares: { QQQ: 0, QLD: 0 },
    cashBalance: 0,
    debtBalance: 0,
    accruedInterest: 0, // Track unpaid simple interest (MATURITY mode)
    totalValue: 0,
    unitNav: INITIAL_UNIT_NAV,
    units: 0,
    strategyMemory: {},
    ltv: 0,
    beta: 0,
    events: [],
  }

  const monthlyCashYieldRate = Math.pow(1 + config.cashYieldAnnual / 100, 1 / 12) - 1

  // Debt settings with clamped pledge ratios [0, 1]
  const leverage = {
    ...config.leverage,
    qqqPledgeRatio: clampPledgeRatio(config.leverage?.qqqPledgeRatio, 0.7),
    qldPledgeRatio: clampPledgeRatio(config.leverage?.qldPledgeRatio, 0.0),
    cashPledgeRatio: clampPledgeRatio(config.leverage?.cashPledgeRatio, 0.95),
    ltvBasis: config.leverage?.ltvBasis ?? 'TOTAL_ASSETS',
  }

  const monthlyLoanRate = leverage.enabled
    ? Math.pow(1 + leverage.interestRate / 100, 1 / 12) - 1
    : 0

  let isBankrupt = false
  let bankruptcyDate: string | null = null
  let bankruptcyReason: BankruptcyReason | null = null

  for (let index = 0; index < marketData.length; index++) {
    const dataRow = marketData[index]
    const monthEvents: FinancialEvent[] = []

    if (isBankrupt) {
      history.push({
        ...currentState,
        date: dataRow.date,
        shares: { QQQ: 0, QLD: 0 },
        cashBalance: 0,
        debtBalance: 0,
        accruedInterest: 0,
        totalValue: 0,
        unitNav: 0,
        units: 0,
        strategyMemory: { ...currentState.strategyMemory },
        ltv: 0,
        beta: 0,
        events: recordEvents ? [{ type: 'INFO', description: 'Account Bankrupt' }] : [],
      })
      continue
    }

    // 1. Banking Logic: Interest Accrual & Debt Service
    if (index > 0) {
      // Step A: Accrue full-precision interest on cash
      const interestEarned = currentState.cashBalance * monthlyCashYieldRate
      if (interestEarned > 0) {
        currentState.cashBalance += interestEarned
        if (recordEvents) {
          monthEvents.push({
            type: 'INTEREST_INC',
            amount: interestEarned,
            description: `Cash Interest (+${(config.cashYieldAnnual / 12).toFixed(2)}%)`,
          })
        }
      }

      // Step B: Calculate Interest Due on Debt
      let interestDue = 0
      if (leverage.enabled && currentState.debtBalance > 0) {
        interestDue = currentState.debtBalance * monthlyLoanRate
      }

      // Step C: Service the Debt
      if (interestDue > 0) {
        const interestType = leverage.interestType || 'CAPITALIZED'

        if (interestType === 'MONTHLY') {
          // Pay from Cash, Capitalize shortfall
          if (currentState.cashBalance >= interestDue) {
            currentState.cashBalance -= interestDue
            if (recordEvents) {
              monthEvents.push({
                type: 'INTEREST_EXP',
                amount: -interestDue,
                description: 'Loan Interest Paid by Cash',
              })
            }
          } else {
            const paidByCash = currentState.cashBalance
            const shortfall = interestDue - currentState.cashBalance

            if (recordEvents && paidByCash > 0) {
              monthEvents.push({
                type: 'INTEREST_EXP',
                amount: -paidByCash,
                description: 'Loan Interest Paid by Cash (Partial)',
              })
            }

            currentState.cashBalance = 0
            currentState.debtBalance += shortfall
            if (recordEvents) {
              monthEvents.push({
                type: 'DEBT_INC',
                amount: shortfall,
                description: 'Unpaid Interest Capitalized to Debt',
              })
            }
          }
        } else if (interestType === 'MATURITY') {
          // Simple Interest: Accrue separately
          currentState.accruedInterest += interestDue
          if (recordEvents) {
            monthEvents.push({
              type: 'INTEREST_EXP',
              amount: 0, // No cash flow
              description: 'Interest Accrued (Not Paid)',
            })
          }
        } else if (interestType === 'CAPITALIZED') {
          // Compound Interest: Add to principal
          currentState.debtBalance += interestDue
          if (recordEvents) {
            monthEvents.push({
              type: 'DEBT_INC',
              amount: interestDue,
              description: 'Interest Capitalized to Debt (Compound)',
            })
          }
        }
      }
    }

    // 1b. Value equity at Close before any external flow of this month (TWR numerator).
    // Same expression order as Phase 4, so a flat month yields a ratio of exactly 1.
    const preFlowEquity =
      currentState.shares.QQQ * dataRow.qqqClose +
      currentState.shares.QLD * dataRow.qldClose +
      currentState.cashBalance -
      (currentState.debtBalance + currentState.accruedInterest)

    // 2. Execute Investment Strategy (explicit external flow ledger)
    const sharesBeforeStrat = { ...currentState.shares }

    currentState = strategyFunc(
      {
        ...currentState,
        shares: { ...currentState.shares },
        strategyMemory: { ...currentState.strategyMemory },
        events: [],
      },
      dataRow,
      config,
      index,
    )

    const externalFlow = getExternalStrategyFlow(dataRow.date, index, config)
    investorCashFlows[index] -= externalFlow

    if (recordEvents) {
      if (externalFlow > 0) {
        monthEvents.push({
          type: 'DEPOSIT',
          amount: externalFlow,
          description: index === 0 ? 'Initial Capital Deposit' : 'Recurring Contribution / Deposit',
        })
      } else if (externalFlow < 0) {
        monthEvents.push({
          type: 'WITHDRAW',
          amount: externalFlow,
          description: 'Recurring Withdrawal',
        })
      }

      const qqqDiff = currentState.shares.QQQ - sharesBeforeStrat.QQQ
      const qldDiff = currentState.shares.QLD - sharesBeforeStrat.QLD

      if (Math.abs(qqqDiff) > 0.001) {
        const cost = qqqDiff * dataRow.qqqClose
        monthEvents.push({
          type: 'TRADE',
          amount: -cost,
          description: `${qqqDiff > 0 ? 'Buy' : 'Sell'} ${Math.abs(qqqDiff).toFixed(2)} QQQ @ ${dataRow.qqqClose.toFixed(2)}`,
        })
      }
      if (Math.abs(qldDiff) > 0.001) {
        const cost = qldDiff * dataRow.qldClose
        monthEvents.push({
          type: 'TRADE',
          amount: -cost,
          description: `${qldDiff > 0 ? 'Buy' : 'Sell'} ${Math.abs(qldDiff).toFixed(2)} QLD @ ${dataRow.qldClose.toFixed(2)}`,
        })
      }
    }

    // 2b. Post-strategy negative cash / shares check (with dust clamping) before leverage
    if (currentState.cashBalance < -ACCOUNTING_EPSILON) {
      isBankrupt = true
      bankruptcyDate = dataRow.date
      bankruptcyReason = 'NEGATIVE_CASH'
      currentState.ltv = 0
      if (recordEvents) {
        monthEvents.push({
          type: 'INFO',
          description: `!!! BANKRUPTCY: Negative Cash Balance (${currentState.cashBalance.toFixed(2)}) !!!`,
        })
      }
    } else if (currentState.cashBalance < 0) {
      currentState.cashBalance = 0
    }

    if (!isBankrupt) {
      if (
        currentState.shares.QQQ < -ACCOUNTING_EPSILON ||
        currentState.shares.QLD < -ACCOUNTING_EPSILON
      ) {
        isBankrupt = true
        bankruptcyDate = dataRow.date
        bankruptcyReason = 'NEGATIVE_SHARES'
        currentState.ltv = 0
        if (recordEvents) {
          monthEvents.push({
            type: 'INFO',
            description: `!!! BANKRUPTCY: Negative Share Balance (QQQ: ${currentState.shares.QQQ.toFixed(6)}, QLD: ${currentState.shares.QLD.toFixed(6)}) !!!`,
          })
        }
      } else {
        if (currentState.shares.QQQ < 0) currentState.shares.QQQ = 0
        if (currentState.shares.QLD < 0) currentState.shares.QLD = 0
      }
    }

    // 3. Leverage / Pledging Logic (Borrowing on Close, Solvency on Effective Low)
    if (!isBankrupt && leverage.enabled) {
      const currentMonth = parseInt(dataRow.date.substring(5, 7), 10) - 1

      // Close prices for borrowing base
      const qqqValClose = currentState.shares.QQQ * dataRow.qqqClose
      const qldValClose = currentState.shares.QLD * dataRow.qldClose
      const cashVal = currentState.cashBalance
      const totalAssetsClose = qqqValClose + qldValClose + cashVal
      const effectiveCollateralClose =
        qqqValClose * leverage.qqqPledgeRatio +
        cashVal * leverage.cashPledgeRatio +
        qldValClose * leverage.qldPledgeRatio

      // Withdrawal Logic: Trigger on the very first month (Index 0) OR every January
      const isWithdrawalTiming = index === 0 || currentMonth === 0

      if (isWithdrawalTiming && effectiveCollateralClose > 0) {
        let borrowAmount = 0
        if (leverage.withdrawType === 'PERCENT') {
          borrowAmount = Math.max(0, totalAssetsClose) * (leverage.withdrawValue / 100)
        } else {
          const yearsPassed = Math.floor(index / 12)
          const inflationFactor = Math.pow(1 + inflationRate / 100, yearsPassed)
          borrowAmount = leverage.withdrawValue * inflationFactor
        }

        if (borrowAmount > 0) {
          currentState.debtBalance += borrowAmount
          investorCashFlows[index] += borrowAmount
          if (recordEvents) {
            monthEvents.push({
              type: 'WITHDRAW',
              amount: -borrowAmount,
              description:
                index === 0 ? 'Initial Loan Withdrawal' : 'Annual Living Expense Withdrawal',
            })
            monthEvents.push({
              type: 'DEBT_INC',
              amount: borrowAmount,
              description: 'Borrowing increased for withdrawal',
            })
          }
        }
      }

      // Solvency Check using conservative effective LOW prices = min(low, close)
      const { qqqLow, qldLow } = getEffectiveLowPrices(dataRow)
      const qqqValLow = currentState.shares.QQQ * qqqLow
      const qldValLow = currentState.shares.QLD * qldLow
      const totalAssetsLow = qqqValLow + qldValLow + currentState.cashBalance
      const effectiveCollateralLow =
        qqqValLow * leverage.qqqPledgeRatio +
        currentState.cashBalance * leverage.cashPledgeRatio +
        qldValLow * leverage.qldPledgeRatio

      const totalLiability = currentState.debtBalance + currentState.accruedInterest
      const ltvDenominator =
        leverage.ltvBasis === 'COLLATERAL' ? effectiveCollateralLow : totalAssetsLow

      const rawLtv = ltvDenominator > 0 ? (totalLiability / ltvDenominator) * 100 : 9999
      currentState.ltv = totalLiability <= 0 ? 0 : Number.isFinite(rawLtv) ? rawLtv : 9999

      if (currentState.ltv > leverage.maxLtv) {
        isBankrupt = true
        bankruptcyDate = dataRow.date
        bankruptcyReason = 'LTV_EXCEEDED'
        if (recordEvents) {
          monthEvents.push({
            type: 'INFO',
            description: `!!! MARGIN CALL / LIQUIDATION (LTV: ${currentState.ltv.toFixed(1)}%) !!!`,
          })
        }
      }
    }

    // 4. Liquidation or Book Valuation (at Close prices)
    if (isBankrupt) {
      currentState.shares = { QQQ: 0, QLD: 0 }
      currentState.cashBalance = 0
      currentState.debtBalance = 0
      currentState.accruedInterest = 0
      currentState.totalValue = 0
      currentState.unitNav = 0
      currentState.units = 0
      currentState.beta = 0
    } else {
      const qqqValClose = currentState.shares.QQQ * dataRow.qqqClose
      const qldValClose = currentState.shares.QLD * dataRow.qldClose
      const totalAssetsClose = qqqValClose + qldValClose + currentState.cashBalance
      const totalLiability = currentState.debtBalance + currentState.accruedInterest

      // Net Equity = Assets (Close) - Principal Debt - Accrued Simple Interest
      currentState.totalValue = Math.max(0, totalAssetsClose - totalLiability)

      // Portfolio Beta relative to QQQ (QQQ=1, Cash=0, QLD=2) over Net Equity
      if (currentState.totalValue > 0) {
        currentState.beta = (qqqValClose * 1 + qldValClose * 2) / currentState.totalValue
      } else {
        currentState.beta = 0
      }

      const { unitNav, units } = computeSurvivingUnitNav(
        history[index - 1],
        preFlowEquity,
        currentState.totalValue,
        totalLiability,
      )
      currentState.unitNav = unitNav
      currentState.units = units
    }

    // 5. Record History
    history.push({
      ...currentState,
      shares: { ...currentState.shares },
      strategyMemory: { ...currentState.strategyMemory },
      events: recordEvents ? monthEvents : [],
    })
  }

  // Calculate Metrics using N - 1 elapsed-time horizon
  const elapsedMonths = Math.max(0, marketData.length - 1)
  const years = elapsedMonths / 12
  const finalState = history[history.length - 1]

  // Merge terminal equity into the last period cash flow
  investorCashFlows[marketData.length - 1] += finalState.totalValue

  const isFirstMonthBankruptcy = isBankrupt && bankruptcyDate === marketData[0].date

  // CAGR uses Unit NAV over the funded period only (idle months before the first deposit excluded)
  const firstActiveIndex = findFirstActiveNavIndex(history)
  let cagr = 0
  if (isBankrupt || finalState.unitNav <= 0) {
    cagr = -100
  } else if (firstActiveIndex !== -1) {
    const activeYears = (history.length - 1 - firstActiveIndex) / 12
    cagr = calculateCAGR(history[firstActiveIndex].unitNav, finalState.unitNav, activeYears)
  }
  const irr = isBankrupt
    ? -100
    : elapsedMonths === 0
      ? 0
      : calculateIRRFromCashFlows(investorCashFlows)
  const mdd = isBankrupt ? 100 : calculateMaxDrawdown(history)
  const calmarRatio = isBankrupt ? -100 : mdd > 0 ? cagr / mdd : 0
  const rawSharpe = calculateSharpeRatio(history, config.cashYieldAnnual)
  const sharpeRatio = Number.isFinite(rawSharpe) ? rawSharpe : 0

  const metrics = {
    finalBalance: finalState.totalValue,
    cagr,
    maxDrawdown: mdd,
    sharpeRatio,
    irr,
    realFinalBalance: calculateRealValue(finalState.totalValue, inflationRate, years),
    maxRecoveryMonths: calculateMaxRecoveryTime(history),
    worstYearReturn: isFirstMonthBankruptcy
      ? -100
      : Math.min(...calculateAnnualReturns(history).map((r) => r.return), 0),
    painIndex: isFirstMonthBankruptcy ? 100 : calculateUlcerIndex(history),
    calmarRatio,
    inflationRate,
  }

  return {
    strategyName,
    color,
    isLeveraged: config.leverage.enabled,
    history,
    isBankrupt,
    bankruptcyDate,
    bankruptcyReason,
    metrics,
  }
}
