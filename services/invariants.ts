import {
  AssetConfig,
  BankruptcyReason,
  MarketDataRow,
  PortfolioState,
  SimulationResult,
} from '../types'

export const INVARIANT_REL_TOL = 1e-9
export const INVARIANT_ABS_TOL = 1e-9
// Mirrors engine zero-clamping threshold locally to keep auditor independent of accounting.ts
const DUST_EPSILON = 1e-6
// Local copies of the TWR conventions, for the same independence reason
const INITIAL_NAV = 1
const SHARPE_MIN_STD = 1e-9
const RECOVERY_REL_TOL = 1e-12

export interface InvariantViolation {
  code: string
  monthIndex?: number
  message: string
}

const isWithinEquityDustTol = (
  actual: number,
  expected: number,
  scale: number = 1,
  dustTol: number = 0,
): boolean => {
  if (
    !Number.isFinite(actual) ||
    !Number.isFinite(expected) ||
    !Number.isFinite(scale) ||
    !Number.isFinite(dustTol)
  ) {
    return false
  }
  const baseTol = INVARIANT_REL_TOL * Math.max(1, Math.abs(scale)) + INVARIANT_ABS_TOL
  const delta = actual - expected
  // Zero-clamping [-DUST_EPSILON, 0) -> 0 can only shift equity upward
  return delta >= -baseTol && delta <= baseTol + dustTol
}

export const isWithinInvariantTol = (
  actual: number,
  expected: number,
  scale: number = 1,
): boolean => {
  if (!Number.isFinite(actual) || !Number.isFinite(expected) || !Number.isFinite(scale)) {
    return false
  }
  const threshold = INVARIANT_REL_TOL * Math.max(1, Math.abs(scale)) + INVARIANT_ABS_TOL
  return Math.abs(actual - expected) <= threshold
}

const VALID_BANKRUPTCY_REASONS: ReadonlySet<BankruptcyReason> = new Set([
  'LTV_EXCEEDED',
  'ASSETS_DEPLETED',
])

const clampUnitRatio = (ratio: number | undefined, fallback: number): number => {
  const value = ratio ?? fallback
  return Math.min(1, Math.max(0, value))
}

const effectiveLowPrice = (low: number, close: number): number => Math.min(low, close)

// Independently checks contribution calendar without importing services/accounting.ts
const isScheduledContribution = (
  date: string,
  monthIndex: number,
  config: AssetConfig,
): boolean => {
  if (monthIndex <= 0 || config.contributionIntervalMonths <= 0) {
    return false
  }
  if (config.contributionIntervalMonths === 12) {
    const calendarMonth = parseInt(date.substring(5, 7), 10)
    const targetMonth = config.yearlyContributionMonth || 12
    return calendarMonth === targetMonth
  }
  return monthIndex % config.contributionIntervalMonths === 0
}

// Independently checks withdrawals: every month, or every January, but never in the first month
const computeWithdrawal = (date: string, monthIndex: number, config: AssetConfig): number => {
  if (monthIndex <= 0) return 0
  const isYearly = config.withdrawalIntervalMonths === 12
  if (isYearly && parseInt(date.substring(5, 7), 10) !== 1) return 0
  return config.withdrawalAmount ?? 0
}

const computeBorrowAmount = (
  state: PortfolioState,
  row: MarketDataRow,
  monthIndex: number,
  config: AssetConfig,
): number => {
  if (!config.leverage?.enabled) {
    return 0
  }

  const calendarMonthZeroBased = parseInt(row.date.substring(5, 7), 10) - 1
  const isWithdrawalTiming = monthIndex === 0 || calendarMonthZeroBased === 0
  if (!isWithdrawalTiming) {
    return 0
  }

  const qqqPledge = clampUnitRatio(config.leverage.qqqPledgeRatio, 0.7)
  const qldPledge = clampUnitRatio(config.leverage.qldPledgeRatio, 0.0)
  const cashPledge = clampUnitRatio(config.leverage.cashPledgeRatio, 0.95)

  const qqqValClose = state.shares.QQQ * row.qqqClose
  const qldValClose = state.shares.QLD * row.qldClose
  const cashVal = state.cashBalance
  const totalAssetsClose = qqqValClose + qldValClose + cashVal
  const collateralClose = qqqValClose * qqqPledge + cashVal * cashPledge + qldValClose * qldPledge

  if (collateralClose <= 0) {
    return 0
  }

  if (config.leverage.withdrawType === 'PERCENT') {
    return Math.max(0, Math.max(0, totalAssetsClose) * (config.leverage.withdrawValue / 100))
  }

  const inflationRate = config.leverage.inflationRate || 0
  const yearsPassed = Math.floor(monthIndex / 12)
  const inflationFactor = Math.pow(1 + inflationRate / 100, yearsPassed)
  return Math.max(0, config.leverage.withdrawValue * inflationFactor)
}

const computeExpectedLtv = (
  state: PortfolioState,
  row: MarketDataRow,
  config: AssetConfig,
): number => {
  if (!config.leverage?.enabled) {
    return 0
  }

  const totalLiability = state.debtBalance + state.accruedInterest
  if (totalLiability <= 0) {
    return 0
  }

  const qqqPledge = clampUnitRatio(config.leverage.qqqPledgeRatio, 0.7)
  const qldPledge = clampUnitRatio(config.leverage.qldPledgeRatio, 0.0)
  const cashPledge = clampUnitRatio(config.leverage.cashPledgeRatio, 0.95)
  const basis = config.leverage.ltvBasis ?? 'TOTAL_ASSETS'

  const qqqValLow = state.shares.QQQ * effectiveLowPrice(row.qqqLow, row.qqqClose)
  const qldValLow = state.shares.QLD * effectiveLowPrice(row.qldLow, row.qldClose)
  const totalAssetsLow = qqqValLow + qldValLow + state.cashBalance
  const collateralLow =
    qqqValLow * qqqPledge + state.cashBalance * cashPledge + qldValLow * qldPledge

  const denominator = basis === 'COLLATERAL' ? collateralLow : totalAssetsLow
  const rawLtv = denominator > 0 ? (totalLiability / denominator) * 100 : 9999
  return Number.isFinite(rawLtv) ? rawLtv : 9999
}

const checkFiniteMetrics = (result: SimulationResult, violations: InvariantViolation[]): void => {
  const metricEntries: [string, number][] = [
    ['finalBalance', result.metrics.finalBalance],
    ['cagr', result.metrics.cagr],
    ['maxDrawdown', result.metrics.maxDrawdown],
    ['sharpeRatio', result.metrics.sharpeRatio],
    ['irr', result.metrics.irr],
    ['realFinalBalance', result.metrics.realFinalBalance],
    ['worstYearReturn', result.metrics.worstYearReturn],
    ['maxRecoveryMonths', result.metrics.maxRecoveryMonths],
    ['calmarRatio', result.metrics.calmarRatio],
    ['painIndex', result.metrics.painIndex],
    ['inflationRate', result.metrics.inflationRate],
  ]

  for (const [key, value] of metricEntries) {
    if (!Number.isFinite(value)) {
      violations.push({
        code: 'NON_FINITE',
        message: `metrics.${key} is not finite: ${String(value)}`,
      })
    }
  }
}

interface ExpectedTwrMetrics {
  cagr: number
  maxDrawdown: number
  sharpeRatio: number
  painIndex: number
  maxRecoveryMonths: number
  worstYearReturn: number
  calmarRatio: number
}

// Standalone recomputation of all Unit NAV metrics; must not call services/financeMath.ts
const computeExpectedTwrMetrics = (
  history: PortfolioState[],
  cashYieldAnnual: number,
): ExpectedTwrMetrics => {
  const navs = history.map((s) => s.unitNav)
  const lastIndex = navs.length - 1
  const firstActive = history.findIndex((s) => s.totalValue > DUST_EPSILON || s.unitNav === 0)

  // CAGR over the funded period
  let cagr = 0
  if (navs[lastIndex] <= 0) {
    cagr = -100
  } else if (firstActive !== -1 && lastIndex > firstActive) {
    const growth = navs[lastIndex] / navs[firstActive]
    const annualized = (Math.pow(growth, 12 / (lastIndex - firstActive)) - 1) * 100
    cagr = Number.isFinite(annualized) ? annualized : 0
  }

  // Max drawdown and longest underwater stretch
  let peak = navs[0] === 0 ? INITIAL_NAV : navs[0]
  let worstDrop = 0
  let recoveryPeak = peak
  let underwater = 0
  let maxRecoveryMonths = 0
  navs.forEach((nav, i) => {
    peak = Math.max(peak, nav)
    worstDrop = Math.max(worstDrop, (peak - nav) / peak)

    if (nav >= recoveryPeak * (1 - RECOVERY_REL_TOL)) {
      recoveryPeak = Math.max(recoveryPeak, nav)
      underwater = 0
    } else if (i > 0) {
      underwater += 1
      maxRecoveryMonths = Math.max(maxRecoveryMonths, underwater)
    }
  })
  const maxDrawdown = worstDrop * 100

  // Sharpe over months that started with money at risk
  const returns: number[] = []
  for (let i = 1; i <= lastIndex; i++) {
    if (history[i - 1].totalValue > DUST_EPSILON && navs[i - 1] > 0) {
      returns.push((navs[i] - navs[i - 1]) / navs[i - 1])
    }
  }
  let sharpeRatio = 0
  if (returns.length >= 2) {
    const mean = returns.reduce((sum, x) => sum + x, 0) / returns.length
    const variance = returns.reduce((sum, x) => sum + (x - mean) * (x - mean), 0) / returns.length
    const std = Math.sqrt(variance)
    if (std > SHARPE_MIN_STD) {
      const monthlyCashYield = Math.pow(1 + cashYieldAnnual / 100, 1 / 12) - 1
      const sharpe = (12 * (mean - monthlyCashYield)) / (std * Math.sqrt(12))
      sharpeRatio = Number.isFinite(sharpe) ? sharpe : 0
    }
  }

  // Ulcer index from the first funded month
  let painIndex = 0
  if (firstActive !== -1) {
    let ulcerPeak = firstActive > 0 ? navs[firstActive - 1] : INITIAL_NAV
    if (ulcerPeak <= 0) ulcerPeak = INITIAL_NAV
    let sumSquares = 0
    for (let i = firstActive; i <= lastIndex; i++) {
      ulcerPeak = Math.max(ulcerPeak, navs[i])
      const dropPct = ((ulcerPeak - navs[i]) / ulcerPeak) * 100
      sumSquares += dropPct * dropPct
    }
    painIndex = Math.sqrt(sumSquares / (lastIndex - firstActive + 1))
  }

  // Worst calendar year of the funded period, measured from the previous month-end NAV.
  // The opening month alone is not a year, unless it wiped the account out.
  let worstYearReturn = Infinity
  if (firstActive !== -1) {
    let yearStart = navs[firstActive] === 0 ? INITIAL_NAV : navs[firstActive]
    for (let i = firstActive; i <= lastIndex; i++) {
      const year = history[i].date.substring(0, 4)
      if (i > firstActive && history[i - 1].date.substring(0, 4) !== year) {
        yearStart = navs[i - 1]
      }
      const isYearEnd = i === lastIndex || history[i + 1].date.substring(0, 4) !== year
      const isOpeningOnly = i === firstActive && navs[i] > 0
      if (isYearEnd && !isOpeningOnly && yearStart > 0) {
        worstYearReturn = Math.min(worstYearReturn, ((navs[i] - yearStart) / yearStart) * 100)
      }
    }
  }
  if (worstYearReturn === Infinity) worstYearReturn = 0

  return {
    cagr,
    maxDrawdown,
    sharpeRatio,
    painIndex,
    maxRecoveryMonths,
    worstYearReturn,
    calmarRatio: maxDrawdown > 0 ? cagr / maxDrawdown : 0,
  }
}

const auditSurvivingTwrMetrics = (
  result: SimulationResult,
  config: AssetConfig,
  violations: InvariantViolation[],
): void => {
  const expected = computeExpectedTwrMetrics(result.history, config.cashYieldAnnual)
  for (const key of Object.keys(expected) as (keyof ExpectedTwrMetrics)[]) {
    const actualValue = result.metrics[key]
    const expectedValue = expected[key]
    const matches =
      key === 'maxRecoveryMonths'
        ? actualValue === expectedValue
        : isWithinInvariantTol(
            actualValue,
            expectedValue,
            Math.max(Math.abs(actualValue), Math.abs(expectedValue)),
          )
    if (!matches) {
      violations.push({
        code: 'METRIC_MISMATCH',
        message: `metrics.${key} (${actualValue}) !== recomputed Unit NAV value (${expectedValue})`,
      })
    }
  }
}

/**
 * Independently replays one surviving month of the Unit NAV recursion.
 * The NAV move is compared in money terms (against pre-flow equity) because rounding noise scales
 * with gross assets, not with equity, once an account is highly leveraged.
 * Returns a description of the mismatch, or null when the month is consistent.
 */
const findUnitNavMismatch = (
  state: PortfolioState,
  prev: PortfolioState | null,
  preFlowEquity: number,
  scale: number,
): string | null => {
  const isZeroed = state.unitNav === 0 && state.units === 0
  const mustBeZero = (reason: string): string | null =>
    isZeroed ? null : `expected unitNav = units = 0 (${reason})`

  if (state.totalValue <= DUST_EPSILON && state.debtBalance + state.accruedInterest > 0) {
    return mustBeZero('indebted without equity')
  }

  let expectedNav = INITIAL_NAV
  if (prev) {
    if (prev.unitNav <= 0) return mustBeZero('already wiped out')

    if (prev.totalValue <= DUST_EPSILON) {
      if (prev.debtBalance + prev.accruedInterest > 0) {
        return mustBeZero('previous month indebted without equity')
      }
      expectedNav = prev.unitNav
    } else {
      const tol = INVARIANT_REL_TOL * Math.max(1, scale) + INVARIANT_ABS_TOL
      if (preFlowEquity < -tol) return mustBeZero('equity lost before external flows')
      // Too close to zero to tell which side the engine rounded to
      if (preFlowEquity <= tol && isZeroed) return null

      expectedNav = prev.unitNav * (preFlowEquity / prev.totalValue)
      const isUnderflow = !(expectedNav > 0) || !Number.isFinite(state.totalValue / expectedNav)
      if (preFlowEquity > tol && isUnderflow) return mustBeZero('NAV underflow')

      const impliedEquity = (state.unitNav / prev.unitNav) * prev.totalValue
      if (!isWithinInvariantTol(impliedEquity, preFlowEquity, scale)) {
        return `unitNav (${state.unitNav}) !== expected (${expectedNav})`
      }
      expectedNav = state.unitNav
    }
  }

  if (!isWithinInvariantTol(state.unitNav, expectedNav, expectedNav) || state.unitNav <= 0) {
    return `unitNav (${state.unitNav}) !== expected (${expectedNav})`
  }
  if (!isWithinInvariantTol(state.units * state.unitNav, state.totalValue, scale)) {
    return `units * unitNav (${state.units * state.unitNav}) !== totalValue (${state.totalValue})`
  }
  return null
}

export const auditSimulationResult = (
  marketData: MarketDataRow[],
  config: AssetConfig,
  result: SimulationResult,
): InvariantViolation[] => {
  const violations: InvariantViolation[] = []

  // 1. Length check
  if (result.history.length !== marketData.length) {
    violations.push({
      code: 'LENGTH_MISMATCH',
      message: `history.length (${result.history.length}) !== marketData.length (${marketData.length})`,
    })
  }

  // 2. Metrics finiteness
  checkFiniteMetrics(result, violations)

  if (marketData.length === 0) {
    if (result.isBankrupt || result.bankruptcyDate !== null || result.bankruptcyReason !== null) {
      violations.push({
        code: 'BANKRUPTCY_ABSORPTION',
        message: 'Empty market data run must not be marked bankrupt',
      })
    }
    return violations
  }

  // Determine bankruptcy metadata and index
  let bankruptcyIndex = -1
  if (result.isBankrupt) {
    if (result.bankruptcyDate === null) {
      violations.push({
        code: 'BANKRUPTCY_ABSORPTION',
        message: 'isBankrupt is true but bankruptcyDate is null',
      })
    } else {
      bankruptcyIndex = result.history.findIndex((s) => s.date === result.bankruptcyDate)
      if (bankruptcyIndex === -1) {
        violations.push({
          code: 'BANKRUPTCY_ABSORPTION',
          message: `bankruptcyDate (${result.bankruptcyDate}) not found in history`,
        })
      }
    }

    if (
      result.bankruptcyReason === null ||
      !VALID_BANKRUPTCY_REASONS.has(result.bankruptcyReason)
    ) {
      violations.push({
        code: 'BANKRUPTCY_ABSORPTION',
        message: `Invalid bankruptcyReason on bankrupt run: ${String(result.bankruptcyReason)}`,
      })
    }

    if (result.metrics.finalBalance !== 0) {
      violations.push({
        code: 'BANKRUPTCY_ABSORPTION',
        message: `Bankrupt finalBalance must be 0, got ${result.metrics.finalBalance}`,
      })
    }
    if (result.metrics.cagr !== -100) {
      violations.push({
        code: 'BANKRUPTCY_ABSORPTION',
        message: `Bankrupt cagr must be -100, got ${result.metrics.cagr}`,
      })
    }
    if (result.metrics.irr !== -100) {
      violations.push({
        code: 'BANKRUPTCY_ABSORPTION',
        message: `Bankrupt irr must be -100, got ${result.metrics.irr}`,
      })
    }
    if (result.metrics.maxDrawdown !== 100) {
      violations.push({
        code: 'BANKRUPTCY_ABSORPTION',
        message: `Bankrupt maxDrawdown must be 100, got ${result.metrics.maxDrawdown}`,
      })
    }
    if (result.metrics.calmarRatio !== -100) {
      violations.push({
        code: 'BANKRUPTCY_ABSORPTION',
        message: `Bankrupt calmarRatio must be -100, got ${result.metrics.calmarRatio}`,
      })
    }
    if (bankruptcyIndex === 0) {
      if (result.metrics.painIndex !== 100) {
        violations.push({
          code: 'BANKRUPTCY_ABSORPTION',
          message: `Month-0 bankrupt painIndex must be 100, got ${result.metrics.painIndex}`,
        })
      }
      if (result.metrics.worstYearReturn !== -100) {
        violations.push({
          code: 'BANKRUPTCY_ABSORPTION',
          message: `Month-0 bankrupt worstYearReturn must be -100, got ${result.metrics.worstYearReturn}`,
        })
      }
      const elapsedMonths = Math.max(0, result.history.length - 1)
      if (result.metrics.maxRecoveryMonths !== elapsedMonths) {
        violations.push({
          code: 'BANKRUPTCY_ABSORPTION',
          message: `Month-0 bankrupt maxRecoveryMonths must be ${elapsedMonths}, got ${result.metrics.maxRecoveryMonths}`,
        })
      }
    }
  } else {
    if (result.bankruptcyDate !== null || result.bankruptcyReason !== null) {
      violations.push({
        code: 'BANKRUPTCY_ABSORPTION',
        message: 'Surviving run must have null bankruptcyDate and bankruptcyReason',
      })
    }
  }

  const leverageEnabled = Boolean(config.leverage?.enabled)
  const monthlyCashYieldRate = Math.pow(1 + config.cashYieldAnnual / 100, 1 / 12) - 1
  const monthlyLoanRate = leverageEnabled
    ? Math.pow(1 + config.leverage.interestRate / 100, 1 / 12) - 1
    : 0
  const interestType = config.leverage?.interestType || 'CAPITALIZED'

  let allStatesFinite = true
  const loopLen = Math.min(result.history.length, marketData.length)
  for (let t = 0; t < loopLen; t++) {
    const state = result.history[t]
    const row = marketData[t]

    // 3. Per-state finiteness
    const stateNumbers: [string, number][] = [
      ['shares.QQQ', state.shares.QQQ],
      ['shares.QLD', state.shares.QLD],
      ['cashBalance', state.cashBalance],
      ['debtBalance', state.debtBalance],
      ['accruedInterest', state.accruedInterest],
      ['totalValue', state.totalValue],
      ['unitNav', state.unitNav],
      ['units', state.units],
      ['ltv', state.ltv],
      ['beta', state.beta],
    ]
    let hasNonFiniteState = false
    for (const [field, value] of stateNumbers) {
      if (!Number.isFinite(value)) {
        hasNonFiniteState = true
        violations.push({
          code: 'NON_FINITE',
          monthIndex: t,
          message: `${field} is not finite at month ${t}: ${String(value)}`,
        })
      }
    }
    if (hasNonFiniteState) {
      allStatesFinite = false
      continue
    }

    // 4. Non-negativity
    const nonNegativeChecks: [string, number][] = [
      ['shares.QQQ', state.shares.QQQ],
      ['shares.QLD', state.shares.QLD],
      ['cashBalance', state.cashBalance],
      ['debtBalance', state.debtBalance],
      ['accruedInterest', state.accruedInterest],
      ['totalValue', state.totalValue],
      ['unitNav', state.unitNav],
      ['units', state.units],
      ['ltv', state.ltv],
      ['beta', state.beta],
    ]
    for (const [field, value] of nonNegativeChecks) {
      if (value < 0) {
        violations.push({
          code: 'NEGATIVE_BALANCE',
          monthIndex: t,
          message: `${field} is negative at month ${t}: ${value}`,
        })
      }
    }

    const isBankruptMonth = result.isBankrupt && bankruptcyIndex !== -1 && t === bankruptcyIndex
    const isPostBankruptMonth = result.isBankrupt && bankruptcyIndex !== -1 && t > bankruptcyIndex

    if (isBankruptMonth || isPostBankruptMonth) {
      // 7. Bankruptcy liquidation & absorption
      const mustBeZero: [string, number][] = [
        ['shares.QQQ', state.shares.QQQ],
        ['shares.QLD', state.shares.QLD],
        ['cashBalance', state.cashBalance],
        ['debtBalance', state.debtBalance],
        ['accruedInterest', state.accruedInterest],
        ['totalValue', state.totalValue],
        ['unitNav', state.unitNav],
        ['units', state.units],
        ['beta', state.beta],
      ]
      if (isPostBankruptMonth) {
        mustBeZero.push(['ltv', state.ltv])
      }
      for (const [field, value] of mustBeZero) {
        if (value !== 0) {
          violations.push({
            code: 'BANKRUPTCY_ABSORPTION',
            monthIndex: t,
            message: `${field} must be 0 on ${isPostBankruptMonth ? 'post-bankruptcy' : 'bankruptcy'} month ${t}, got ${value}`,
          })
        }
      }

      if (isBankruptMonth) {
        if (result.bankruptcyReason === 'ASSETS_DEPLETED') {
          if (state.ltv !== 0) {
            violations.push({
              code: 'LTV_SOLVENCY',
              monthIndex: t,
              message: `ltv must be 0 on ${result.bankruptcyReason} bankruptcy month ${t}, got ${state.ltv}`,
            })
          }
        } else if (result.bankruptcyReason === 'LTV_EXCEEDED') {
          if (!(state.ltv > config.leverage.maxLtv)) {
            violations.push({
              code: 'LTV_SOLVENCY',
              monthIndex: t,
              message: `ltv (${state.ltv}) must exceed maxLtv (${config.leverage.maxLtv}) on LTV_EXCEEDED month ${t}`,
            })
          }
        }
      }
      continue
    }

    // 5. Balance sheet identity
    const qqqValClose = state.shares.QQQ * row.qqqClose
    const qldValClose = state.shares.QLD * row.qldClose
    const totalAssets = qqqValClose + qldValClose + state.cashBalance
    const totalLiabilities = state.debtBalance + state.accruedInterest
    const bsEquity = Math.max(0, totalAssets - totalLiabilities)
    const bsScale = Math.max(
      1,
      Math.abs(totalAssets),
      Math.abs(totalLiabilities),
      Math.abs(state.totalValue),
    )

    if (!isWithinInvariantTol(state.totalValue, bsEquity, bsScale)) {
      violations.push({
        code: 'BALANCE_SHEET_IDENTITY',
        monthIndex: t,
        message: `totalValue (${state.totalValue}) !== max(0, assets ${totalAssets} - liabilities ${totalLiabilities}) at month ${t}`,
      })
    }

    // 5b. Beta recomputation check
    const expectedBeta =
      state.totalValue > 0 ? (qqqValClose * 1 + qldValClose * 2) / state.totalValue : 0
    if (
      !isWithinInvariantTol(
        state.beta,
        expectedBeta,
        Math.max(1, Math.abs(expectedBeta), Math.abs(state.beta)),
      )
    ) {
      violations.push({
        code: 'BETA_MISMATCH',
        monthIndex: t,
        message: `beta (${state.beta}) !== expected (${expectedBeta}) at month ${t}`,
      })
    }

    // Allow upward zero-clamping dust bound only for balances that were clamped to 0
    const dustTol =
      (state.cashBalance === 0 ? DUST_EPSILON : 0) +
      (state.shares.QQQ === 0 ? DUST_EPSILON * Math.max(0, row.qqqClose) : 0) +
      (state.shares.QLD === 0 ? DUST_EPSILON * Math.max(0, row.qldClose) : 0)

    // 6. Net worth & liability bridge
    const borrowAmount = computeBorrowAmount(state, row, t, config)

    if (t === 0) {
      const expectedDebt0 = borrowAmount
      const expectedAccrued0 = 0
      const expectedEquity0 = Math.max(0, config.initialCapital - expectedDebt0)
      const bridgeScale0 = Math.max(
        1,
        Math.abs(config.initialCapital),
        Math.abs(expectedDebt0),
        Math.abs(totalAssets),
        Math.abs(totalLiabilities),
        Math.abs(state.totalValue),
      )

      if (!isWithinInvariantTol(state.accruedInterest, expectedAccrued0, bridgeScale0)) {
        violations.push({
          code: 'NET_WORTH_BRIDGE',
          monthIndex: t,
          message: `Month-0 accruedInterest (${state.accruedInterest}) !== 0`,
        })
      }
      if (!isWithinInvariantTol(state.debtBalance, expectedDebt0, bridgeScale0)) {
        violations.push({
          code: 'NET_WORTH_BRIDGE',
          monthIndex: t,
          message: `Month-0 debtBalance (${state.debtBalance}) !== expected borrow (${expectedDebt0})`,
        })
      }
      if (!isWithinEquityDustTol(state.totalValue, expectedEquity0, bridgeScale0, dustTol)) {
        violations.push({
          code: 'NET_WORTH_BRIDGE',
          monthIndex: t,
          message: `Month-0 equity (${state.totalValue}) !== max(0, initialCapital ${config.initialCapital} - W_0 ${expectedDebt0})`,
        })
      }

      // 6b. Unit NAV baseline and unit subscription
      const navMismatch = findUnitNavMismatch(state, null, 0, bridgeScale0)
      if (navMismatch) {
        violations.push({
          code: 'TWR_NAV_MISMATCH',
          monthIndex: t,
          message: `${navMismatch} at month ${t}`,
        })
      }
      const netSubscription0 = config.initialCapital - borrowAmount
      if (
        state.unitNav !== 0 &&
        !isWithinEquityDustTol(state.units * state.unitNav, netSubscription0, bridgeScale0, dustTol)
      ) {
        violations.push({
          code: 'UNIT_CONSERVATION',
          monthIndex: t,
          message: `Month-0 units * unitNav (${state.units * state.unitNav}) !== net subscription (${netSubscription0})`,
        })
      }
    } else {
      const prev = result.history[t - 1]
      const prevRow = marketData[t - 1]

      const rawCashInterest = prev.cashBalance * monthlyCashYieldRate
      const cashInterest = rawCashInterest > 0 ? rawCashInterest : 0

      const rawInterestDue =
        leverageEnabled && prev.debtBalance > 0 ? prev.debtBalance * monthlyLoanRate : 0
      const interestDue = rawInterestDue > 0 ? rawInterestDue : 0

      let expectedDebt = prev.debtBalance + borrowAmount
      let expectedAccrued = prev.accruedInterest

      if (interestType === 'MONTHLY') {
        const cashAfterInterest = prev.cashBalance + cashInterest
        const shortfall = Math.max(0, interestDue - cashAfterInterest)
        expectedDebt = prev.debtBalance + shortfall + borrowAmount
        expectedAccrued = 0
      } else if (interestType === 'MATURITY') {
        expectedDebt = prev.debtBalance + borrowAmount
        expectedAccrued = prev.accruedInterest + interestDue
      } else {
        // CAPITALIZED
        expectedDebt = prev.debtBalance + interestDue + borrowAmount
        expectedAccrued = 0
      }

      const prevAssets =
        prev.shares.QQQ * prevRow.qqqClose + prev.shares.QLD * prevRow.qldClose + prev.cashBalance
      const prevLiabilities = prev.debtBalance + prev.accruedInterest
      const prevNetUnclamped = prevAssets - prevLiabilities
      const priceGain =
        prev.shares.QQQ * (row.qqqClose - prevRow.qqqClose) +
        prev.shares.QLD * (row.qldClose - prevRow.qldClose)
      const contribution = isScheduledContribution(row.date, t, config)
        ? config.contributionAmount
        : 0
      const withdrawal = computeWithdrawal(row.date, t, config)
      const investorFlow = contribution - withdrawal

      const expectedNetUnclamped =
        prevNetUnclamped + priceGain + cashInterest - interestDue + investorFlow - borrowAmount
      const expectedEquity = Math.max(0, expectedNetUnclamped)

      const bridgeScale = Math.max(
        1,
        Math.abs(prevAssets),
        Math.abs(prevLiabilities),
        Math.abs(totalAssets),
        Math.abs(totalLiabilities),
        Math.abs(state.totalValue),
        Math.abs(expectedEquity),
        Math.abs(priceGain),
        contribution,
        withdrawal,
        Math.abs(borrowAmount),
        Math.abs(cashInterest),
        Math.abs(interestDue),
      )

      if (!isWithinInvariantTol(state.accruedInterest, expectedAccrued, bridgeScale)) {
        violations.push({
          code: 'NET_WORTH_BRIDGE',
          monthIndex: t,
          message: `accruedInterest (${state.accruedInterest}) !== expected (${expectedAccrued}) at month ${t}`,
        })
      }
      if (!isWithinInvariantTol(state.debtBalance, expectedDebt, bridgeScale)) {
        violations.push({
          code: 'NET_WORTH_BRIDGE',
          monthIndex: t,
          message: `debtBalance (${state.debtBalance}) !== expected (${expectedDebt}) at month ${t}`,
        })
      }
      if (!isWithinEquityDustTol(state.totalValue, expectedEquity, bridgeScale, dustTol)) {
        violations.push({
          code: 'NET_WORTH_BRIDGE',
          monthIndex: t,
          message: `totalValue (${state.totalValue}) !== bridged equity (${expectedEquity}) at month ${t}`,
        })
      }

      // 6b. Unit NAV recursion: last month's holdings at this month's Close, after interest,
      // before any external flow
      const preFlowEquity =
        prev.shares.QQQ * row.qqqClose +
        prev.shares.QLD * row.qldClose +
        (prev.cashBalance + cashInterest) -
        (prevLiabilities + interestDue)
      const navMismatch = findUnitNavMismatch(state, prev, preFlowEquity, bridgeScale)
      if (navMismatch) {
        violations.push({
          code: 'TWR_NAV_MISMATCH',
          monthIndex: t,
          message: `${navMismatch} at month ${t}`,
        })
      }

      // 6c. Units may only change through external flows priced at this month's NAV
      if (state.unitNav !== 0 && prev.unitNav !== 0) {
        const actualUnitFlow = (state.units - prev.units) * state.unitNav
        // A debt-free account holding only dust keeps a frozen NAV, so its tiny gains land in units
        const dormantGain =
          prev.totalValue <= DUST_EPSILON && prevLiabilities <= 0 ? priceGain + cashInterest : 0
        const expectedUnitFlow = investorFlow - borrowAmount + dormantGain
        if (!isWithinEquityDustTol(actualUnitFlow, expectedUnitFlow, bridgeScale, dustTol)) {
          violations.push({
            code: 'UNIT_CONSERVATION',
            monthIndex: t,
            message: `unit flow (${actualUnitFlow}) !== external flow (${expectedUnitFlow}) at month ${t}`,
          })
        }
      }
    }

    // 7. Surviving LTV & solvency check
    const expectedLtv = computeExpectedLtv(state, row, config)
    const ltvScale = Math.max(1, Math.abs(expectedLtv))
    if (!isWithinInvariantTol(state.ltv, expectedLtv, ltvScale)) {
      violations.push({
        code: 'LTV_SOLVENCY',
        monthIndex: t,
        message: `ltv (${state.ltv}) !== expected (${expectedLtv}) at month ${t}`,
      })
    }
    if (leverageEnabled && state.ltv > config.leverage.maxLtv + INVARIANT_ABS_TOL) {
      violations.push({
        code: 'LTV_SOLVENCY',
        monthIndex: t,
        message: `Surviving month ${t} ltv (${state.ltv}) exceeds maxLtv (${config.leverage.maxLtv})`,
      })
    }
  }

  // 8. Surviving Unit NAV metrics
  if (!result.isBankrupt && result.history.length > 0 && allStatesFinite) {
    auditSurvivingTwrMetrics(result, config, violations)
  }

  return violations
}

const valuesBitIdentical = (a: unknown, b: unknown): boolean => {
  if (Object.is(a, b)) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
    return a.every((item, idx) => valuesBitIdentical(item, b[idx]))
  }
  const objA = a as Record<string, unknown>
  const objB = b as Record<string, unknown>
  const keysA = Object.keys(objA).sort()
  const keysB = Object.keys(objB).sort()
  if (keysA.length !== keysB.length) return false
  return keysA.every((key, idx) => key === keysB[idx] && valuesBitIdentical(objA[key], objB[key]))
}

export const assertBitIdenticalFastMode = (
  fullResult: SimulationResult,
  fastResult: SimulationResult,
): InvariantViolation[] => {
  const violations: InvariantViolation[] = []

  const topFields: [string, unknown, unknown][] = [
    ['strategyName', fullResult.strategyName, fastResult.strategyName],
    ['color', fullResult.color, fastResult.color],
    ['isLeveraged', fullResult.isLeveraged, fastResult.isLeveraged],
    ['isBankrupt', fullResult.isBankrupt, fastResult.isBankrupt],
    ['bankruptcyDate', fullResult.bankruptcyDate, fastResult.bankruptcyDate],
    ['bankruptcyReason', fullResult.bankruptcyReason, fastResult.bankruptcyReason],
  ]

  for (const [field, fullVal, fastVal] of topFields) {
    if (!Object.is(fullVal, fastVal)) {
      violations.push({
        code: 'FAST_MODE_PARITY',
        message: `${field} mismatch: full=${String(fullVal)} fast=${String(fastVal)}`,
      })
    }
  }

  if (fullResult.history.length !== fastResult.history.length) {
    violations.push({
      code: 'LENGTH_MISMATCH',
      message: `history length mismatch: full=${fullResult.history.length} fast=${fastResult.history.length}`,
    })
  } else {
    for (let i = 0; i < fullResult.history.length; i++) {
      const f = fullResult.history[i]
      const q = fastResult.history[i]
      const stateFields: [string, unknown, unknown][] = [
        ['date', f.date, q.date],
        ['shares.QQQ', f.shares.QQQ, q.shares.QQQ],
        ['shares.QLD', f.shares.QLD, q.shares.QLD],
        ['cashBalance', f.cashBalance, q.cashBalance],
        ['debtBalance', f.debtBalance, q.debtBalance],
        ['accruedInterest', f.accruedInterest, q.accruedInterest],
        ['totalValue', f.totalValue, q.totalValue],
        ['unitNav', f.unitNav, q.unitNav],
        ['units', f.units, q.units],
        ['ltv', f.ltv, q.ltv],
        ['beta', f.beta, q.beta],
      ]
      for (const [field, fullVal, fastVal] of stateFields) {
        if (!Object.is(fullVal, fastVal)) {
          violations.push({
            code: 'FAST_MODE_PARITY',
            monthIndex: i,
            message: `history[${i}].${field} mismatch: full=${String(fullVal)} fast=${String(fastVal)}`,
          })
        }
      }
      if (!valuesBitIdentical(f.strategyMemory, q.strategyMemory)) {
        violations.push({
          code: 'FAST_MODE_PARITY',
          monthIndex: i,
          message: `history[${i}].strategyMemory mismatch`,
        })
      }
    }
  }

  const metricKeys: (keyof SimulationResult['metrics'])[] = [
    'finalBalance',
    'cagr',
    'maxDrawdown',
    'sharpeRatio',
    'irr',
    'realFinalBalance',
    'worstYearReturn',
    'maxRecoveryMonths',
    'calmarRatio',
    'painIndex',
    'inflationRate',
  ]
  for (const key of metricKeys) {
    if (!Object.is(fullResult.metrics[key], fastResult.metrics[key])) {
      violations.push({
        code: 'FAST_MODE_PARITY',
        message: `metrics.${key} mismatch: full=${fullResult.metrics[key]} fast=${fastResult.metrics[key]}`,
      })
    }
  }

  return violations
}
