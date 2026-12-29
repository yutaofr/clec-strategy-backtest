import { PortfolioState } from '../types'
import { INITIAL_UNIT_NAV, NAV_MIN_EQUITY, toMonthlyRate } from './accounting'

export type MetricBasis = 'unitNav' | 'totalValue'

export const SHARPE_MIN_STD_DEV = 1e-9
export const RECOVERY_PEAK_REL_TOL = 1e-12

const IRR_REL_TOLERANCE = 1e-10
const IRR_MIN_RATE = -0.999999
const IRR_MAX_RATE = 1e4
const IRR_MAX_NEWTON_ITERS = 80
const IRR_MAX_BISECTION_ITERS = 150
const IRR_BISECTION_X_TOL = 1e-15

const getSeriesValue = (state: PortfolioState, basis: MetricBasis): number =>
  basis === 'unitNav' ? state.unitNav : state.totalValue

/**
 * Returns the first index where the portfolio holds positive net equity (> NAV_MIN_EQUITY)
 * or where unitNav has dropped to 0 (Month-0 / mid-run bankruptcy or wipeout).
 * Returns -1 if never funded and never wiped out.
 */
export const findFirstActiveNavIndex = (history: PortfolioState[]): number => {
  for (let i = 0; i < history.length; i++) {
    const state = history[i]
    if (
      (Number.isFinite(state.totalValue) && state.totalValue > NAV_MIN_EQUITY) ||
      state.unitNav === 0
    ) {
      return i
    }
  }
  return -1
}

/**
 * Computes percentage drawdown series (<= 0, floored at -100) based strictly on unitNav.
 * Uses INITIAL_UNIT_NAV as baseline peak if history[0].unitNav === 0 (Month-0 bankruptcy).
 */
export const computeDrawdownSeries = (history: PortfolioState[]): number[] => {
  if (history.length === 0) return []

  let peak = history[0].unitNav === 0 ? INITIAL_UNIT_NAV : -Infinity
  const drawdowns: number[] = []

  for (const state of history) {
    const val = state.unitNav
    if (!Number.isFinite(val)) {
      drawdowns.push(0)
      continue
    }
    if (val > peak) {
      peak = val
    }
    if (peak <= 0) {
      drawdowns.push(0)
      continue
    }
    const dd = Math.max(-100, ((val - peak) / peak) * 100)
    drawdowns.push(Number.isFinite(dd) ? dd : 0)
  }

  return drawdowns
}

interface NonZeroCashFlow {
  t: number
  cf: number
}

interface NpvEvaluation {
  npv: number
  dNpv: number
  scale: number
}

const annualizeMonthlyRate = (monthlyRate: number): number => {
  if (!Number.isFinite(monthlyRate) || monthlyRate <= -1) return -100
  const annualized = (Math.pow(1 + monthlyRate, 12) - 1) * 100
  return Number.isFinite(annualized) ? annualized : 0
}

const isNpvConverged = (npv: number, scale: number): boolean =>
  Number.isFinite(npv) &&
  Number.isFinite(scale) &&
  scale > 0 &&
  Math.abs(npv) <= IRR_REL_TOLERANCE * scale

const buildBracketScanGrid = (): number[] => {
  const grid: number[] = []

  // Log-spaced negative tail over (-0.9999, -0.5)
  for (let i = 0; i < 80; i++) {
    grid.push(-1 + Math.pow(10, -4 + (i / 80) * 3.69))
  }

  // Dense linear grid around typical monthly rates [-0.5, 0.2]
  for (let i = 0; i <= 140; i++) {
    grid.push(-0.5 + i * 0.005)
  }

  // Log-spaced positive tail over (0.2, 1000]
  for (let i = 1; i <= 120; i++) {
    grid.push(0.2 * Math.pow(1000 / 0.2, i / 120))
  }

  return grid
}

const IRR_SCAN_GRID = buildBracketScanGrid()

/**
 * Calculates Compound Annual Growth Rate
 */
export const calculateCAGR = (startVal: number, endVal: number, years: number): number => {
  if (!Number.isFinite(startVal) || !Number.isFinite(endVal) || !Number.isFinite(years)) return 0
  if (startVal <= 0 || years <= 0) return 0
  if (endVal <= 0) return -100
  const result = (Math.pow(endVal / startVal, 1 / years) - 1) * 100
  return Number.isFinite(result) ? result : 0
}

/**
 * Calculates Maximum Drawdown from a history of unitNav (default) or totalValue.
 * Intentionally omits [0, 100] clamping so anomalous data is not masked.
 */
export const calculateMaxDrawdown = (
  history: PortfolioState[],
  basis: MetricBasis = 'unitNav',
): number => {
  if (history.length === 0) return 0

  let peak = basis === 'unitNav' && history[0].unitNav === 0 ? INITIAL_UNIT_NAV : -Infinity
  let maxDrawdown = 0

  for (const state of history) {
    const val = getSeriesValue(state, basis)
    if (!Number.isFinite(val)) continue
    if (val > peak) {
      peak = val
    }
    if (peak <= 0) continue
    const drawdown = (peak - val) / peak
    if (Number.isFinite(drawdown) && drawdown > maxDrawdown) {
      maxDrawdown = drawdown
    }
  }

  return maxDrawdown * 100 // Return as percentage
}

/**
 * Month-over-month returns. On the unitNav basis, months that start without positive equity
 * (not yet funded, or already wiped out) are skipped; the wipeout month itself counts as -100%.
 */
const collectMonthlyReturns = (history: PortfolioState[], basis: MetricBasis): number[] => {
  const returns: number[] = []
  for (let i = 1; i < history.length; i++) {
    const prevState = history[i - 1]
    const prev = getSeriesValue(prevState, basis)
    const curr = getSeriesValue(history[i], basis)
    if (!Number.isFinite(prev) || !Number.isFinite(curr) || prev <= 0) continue
    if (
      basis === 'unitNav' &&
      (!Number.isFinite(prevState.totalValue) || prevState.totalValue <= NAV_MIN_EQUITY)
    ) {
      continue
    }
    const ret = (curr - prev) / prev
    if (Number.isFinite(ret)) {
      returns.push(ret)
    }
  }
  return returns
}

const mean = (values: number[]): number => values.reduce((a, b) => a + b, 0) / values.length

/** Root mean square of `deviations`, scaled from monthly to annual percent. */
const annualizeDeviation = (deviations: number[]): number => {
  const variance = deviations.reduce((sum, d) => sum + d * d, 0) / deviations.length
  const annualized = Math.sqrt(variance) * Math.sqrt(12) * 100
  return Number.isFinite(annualized) ? annualized : 0
}

/** Annualized volatility (%) of monthly Unit NAV returns; the σp of the Sharpe Ratio. */
export const calculateVolatility = (history: PortfolioState[]): number => {
  const returns = collectMonthlyReturns(history, 'unitNav')
  if (returns.length < 2) return 0
  const average = mean(returns)
  return annualizeDeviation(returns.map((r) => r - average))
}

/**
 * Annualized downside volatility (%): only months below the average return count as deviations,
 * but the sum is divided by all months, so it is about volatility / √2 for symmetric returns.
 */
export const calculateDownsideVolatility = (history: PortfolioState[]): number => {
  const returns = collectMonthlyReturns(history, 'unitNav')
  if (returns.length < 2) return 0
  const average = mean(returns)
  return annualizeDeviation(returns.map((r) => Math.min(0, r - average)))
}

/**
 * Calculates annualized Sharpe Ratio from unitNav (default) or totalValue.
 * Guards near-zero monthly volatility using SHARPE_MIN_STD_DEV.
 */
export const calculateSharpeRatio = (
  history: PortfolioState[],
  annualRiskFreeRate: number = 0,
  basis: MetricBasis = 'unitNav',
): number => {
  const returns = collectMonthlyReturns(history, basis)
  if (returns.length < 2) return 0

  const avgMonthlyReturn = mean(returns)

  // Calculate standard deviation of monthly returns
  const variance =
    returns.reduce((sum, val) => sum + Math.pow(val - avgMonthlyReturn, 2), 0) / returns.length
  const stdDevMonthly = Math.sqrt(variance)

  if (!Number.isFinite(stdDevMonthly) || stdDevMonthly <= SHARPE_MIN_STD_DEV) return 0

  // Monthly excess return over the rate cash really earns, then annualize
  const rf = Number.isFinite(annualRiskFreeRate) ? annualRiskFreeRate : 0
  const sharpe = ((avgMonthlyReturn - toMonthlyRate(rf)) / stdDevMonthly) * Math.sqrt(12)

  return Number.isFinite(sharpe) ? sharpe : 0
}

/**
 * Calculates annualized IRR (%) from periodic monthly cash flows.
 * Uses damped Newton-Raphson with discounted-scale NPV-residual convergence
 * and a NaN/Infinity-safe bracketed-bisection fallback.
 */
export const calculateIRRFromCashFlows = (cashFlows: number[]): number => {
  if (cashFlows.length < 2) return 0

  const nonZero: NonZeroCashFlow[] = []
  let hasPositive = false
  let hasNegative = false

  for (let t = 0; t < cashFlows.length; t++) {
    const cf = cashFlows[t]
    if (!Number.isFinite(cf)) return 0
    if (cf === 0) continue
    if (cf > 0) hasPositive = true
    if (cf < 0) hasNegative = true
    nonZero.push({ t, cf })
  }

  if (!hasPositive && !hasNegative) return 0
  if (hasNegative && !hasPositive) return -100
  if (hasPositive && !hasNegative) return 0

  const evaluate = (rate: number): NpvEvaluation => {
    const base = 1 + rate
    if (!Number.isFinite(base) || base <= 0) {
      return { npv: NaN, dNpv: NaN, scale: NaN }
    }

    let npv = 0
    let dNpv = 0
    let scale = 0

    for (const { t, cf } of nonZero) {
      const disc = t === 0 ? 1 : Math.pow(base, t)
      if (!Number.isFinite(disc) || disc === 0) {
        return { npv: NaN, dNpv: NaN, scale: NaN }
      }
      const pv = cf / disc
      if (!Number.isFinite(pv)) {
        return { npv: NaN, dNpv: NaN, scale: NaN }
      }
      const deriv = t === 0 ? 0 : (-t * pv) / base
      if (!Number.isFinite(deriv)) {
        return { npv: NaN, dNpv: NaN, scale: NaN }
      }
      npv += pv
      dNpv += deriv
      scale += Math.abs(pv)
    }

    if (!Number.isFinite(npv) || !Number.isFinite(dNpv) || !Number.isFinite(scale)) {
      return { npv: NaN, dNpv: NaN, scale: NaN }
    }

    return { npv, dNpv, scale }
  }

  // Phase 1: Damped Newton-Raphson starting at 10% annualized
  let rate = 0.1 / 12
  for (let i = 0; i < IRR_MAX_NEWTON_ITERS; i++) {
    const { npv, dNpv, scale } = evaluate(rate)
    if (isNpvConverged(npv, scale)) {
      return annualizeMonthlyRate(rate)
    }
    if (!Number.isFinite(npv) || !Number.isFinite(dNpv) || Math.abs(dNpv) < 1e-14) {
      break
    }

    const step = npv / dNpv
    if (!Number.isFinite(step)) break

    let nextRate = rate - step
    if (!Number.isFinite(nextRate)) break

    if (nextRate <= IRR_MIN_RATE) {
      nextRate = rate + (IRR_MIN_RATE - rate) * 0.5
    } else if (nextRate >= IRR_MAX_RATE) {
      nextRate = rate + (IRR_MAX_RATE - rate) * 0.5
    }
    rate = nextRate
  }

  // Phase 2: NaN/Infinity-safe bracketed-bisection fallback
  let prevRate: number | null = null
  let prevNpv: number | null = null
  let sawFiniteNpv = false
  let allFiniteNpvNegative = true

  for (const candidate of IRR_SCAN_GRID) {
    const { npv, scale } = evaluate(candidate)
    if (!Number.isFinite(npv) || !Number.isFinite(scale) || scale <= 0) {
      continue
    }
    sawFiniteNpv = true
    if (npv >= 0) {
      allFiniteNpvNegative = false
    }
    if (isNpvConverged(npv, scale)) {
      return annualizeMonthlyRate(candidate)
    }

    if (prevRate !== null && prevNpv !== null && Math.sign(prevNpv) !== Math.sign(npv)) {
      let lo = prevRate
      let hi = candidate
      let fLo = prevNpv

      for (let iter = 0; iter < IRR_MAX_BISECTION_ITERS; iter++) {
        const mid = lo + (hi - lo) / 2
        if (mid === lo || mid === hi) {
          return annualizeMonthlyRate(mid)
        }
        const midEval = evaluate(mid)
        if (!Number.isFinite(midEval.npv) || !Number.isFinite(midEval.scale)) {
          break
        }
        if (isNpvConverged(midEval.npv, midEval.scale) || hi - lo <= IRR_BISECTION_X_TOL) {
          return annualizeMonthlyRate(mid)
        }
        if (Math.sign(fLo) === Math.sign(midEval.npv)) {
          lo = mid
          fLo = midEval.npv
        } else {
          hi = mid
        }
      }

      return annualizeMonthlyRate(lo + (hi - lo) / 2)
    }

    prevRate = candidate
    prevNpv = npv
  }

  return sawFiniteNpv && allFiniteNpvNegative ? -100 : 0
}

/**
 * Backwards-compatible wrapper around calculateIRRFromCashFlows for regular contributions.
 */
export const calculateIRR = (
  initialInvestment: number,
  contributionAmount: number,
  contributionInterval: number,
  finalValue: number,
  totalMonths: number,
): number => {
  if (!Number.isFinite(totalMonths) || totalMonths <= 0) return 0

  const months = Math.floor(totalMonths)
  const cashFlows = new Array<number>(months + 1).fill(0)

  // T=0: -Initial
  cashFlows[0] = -initialInvestment

  // T=1..totalMonths: sparse contributions (T < totalMonths) and final value (T === totalMonths)
  for (let t = 1; t <= months; t++) {
    if (t === months) {
      cashFlows[t] += finalValue
    }
    if (t < months && contributionInterval > 0 && t % contributionInterval === 0) {
      cashFlows[t] -= contributionAmount
    }
  }

  return calculateIRRFromCashFlows(cashFlows)
}

/**
 * Calculates Recovery Time (in months)
 * Returns the maximum duration the portfolio spent below its previous peak
 */
export const calculateMaxRecoveryTime = (
  history: PortfolioState[],
  basis: MetricBasis = 'unitNav',
): number => {
  if (history.length === 0) return 0
  if (basis === 'unitNav' && history[0].unitNav === 0) {
    return Math.max(0, history.length - 1)
  }

  let peak = -Infinity
  let maxRecovery = 0
  let currentUnderperformingMonths = 0

  for (const state of history) {
    const val = getSeriesValue(state, basis)
    if (!Number.isFinite(val)) continue
    if (peak === -Infinity || val >= peak * (1 - RECOVERY_PEAK_REL_TOL)) {
      peak = Math.max(peak, val)
      if (currentUnderperformingMonths > maxRecovery) {
        maxRecovery = currentUnderperformingMonths
      }
      currentUnderperformingMonths = 0
    } else {
      currentUnderperformingMonths++
    }
  }

  // Check if still in recovery at the end
  return Math.max(maxRecovery, currentUnderperformingMonths)
}

/**
 * Calculates returns grouped by year
 */
export const calculateAnnualReturns = (
  history: PortfolioState[],
  basis: MetricBasis = 'unitNav',
): { year: string; return: number }[] => {
  if (history.length === 0) return []

  const annualData: { [year: string]: { start: number; end: number } } = {}

  history.forEach((state, index) => {
    const val = getSeriesValue(state, basis)
    const year = state.date.substring(0, 4)
    if (!annualData[year]) {
      // Find start value (last month of previous year or first month of this year)
      const prevVal =
        index > 0
          ? getSeriesValue(history[index - 1], basis)
          : basis === 'unitNav' && val === 0
            ? INITIAL_UNIT_NAV
            : val
      annualData[year] = { start: prevVal, end: val }
    } else {
      annualData[year].end = val
    }
  })

  return Object.entries(annualData).map(([year, data]) => {
    if (!Number.isFinite(data.start) || !Number.isFinite(data.end) || data.start <= 0) {
      return { year, return: 0 }
    }
    const ret = ((data.end - data.start) / data.start) * 100
    return {
      year,
      return: Number.isFinite(ret) ? ret : 0,
    }
  })
}

/**
 * Smallest calendar-year return (%) on unitNav, positive when every year gained.
 * Covers the funded period only. A first year with nothing but the opening month has no return,
 * unless that month already wiped the account out. 0 when no year has a return.
 */
export const calculateWorstYearReturn = (history: PortfolioState[]): number => {
  const firstActive = findFirstActiveNavIndex(history)
  if (firstActive === -1) return 0

  const funded = history.slice(firstActive)
  const returns = calculateAnnualReturns(funded).map((year) => year.return)
  const hasOnlyOpeningMonth =
    funded[1]?.date.substring(0, 4) !== funded[0].date.substring(0, 4) && funded[0].unitNav > 0
  if (hasOnlyOpeningMonth) returns.shift()

  return returns.length > 0 ? Math.min(...returns) : 0
}

/**
 * Calculates inflation-adjusted value
 */
export const calculateRealValue = (
  nominalValue: number,
  annualInflation: number,
  years: number,
): number => {
  if (!Number.isFinite(nominalValue)) return 0
  if (!Number.isFinite(years) || years <= 0) return nominalValue
  const factor = 1 + annualInflation / 100
  if (!Number.isFinite(factor) || factor <= 0) return nominalValue
  const realValue = nominalValue / Math.pow(factor, years)
  return Number.isFinite(realValue) ? realValue : nominalValue
}

export const calculateUlcerIndex = (
  history: PortfolioState[],
  basis: MetricBasis = 'unitNav',
): number => {
  if (history.length === 0) return 0

  if (basis === 'unitNav') {
    const firstActive = findFirstActiveNavIndex(history)
    if (firstActive === -1) return 0

    const prevNav = firstActive > 0 ? history[firstActive - 1].unitNav : INITIAL_UNIT_NAV
    let peak = Number.isFinite(prevNav) && prevNav > 0 ? prevNav : INITIAL_UNIT_NAV
    let sumSquaredDrawdowns = 0

    for (let i = firstActive; i < history.length; i++) {
      const val = history[i].unitNav
      if (!Number.isFinite(val)) continue
      if (val > peak) {
        peak = val
      }
      if (peak > 0) {
        const drawdownPct = ((peak - val) / peak) * 100
        if (Number.isFinite(drawdownPct)) {
          sumSquaredDrawdowns += drawdownPct * drawdownPct
        }
      }
    }

    const result = Math.sqrt(sumSquaredDrawdowns / (history.length - firstActive))
    return Number.isFinite(result) ? result : 0
  }

  let peak = 0
  let sumSquaredDrawdowns = 0

  history.forEach((state) => {
    if (!Number.isFinite(state.totalValue)) return
    if (state.totalValue > peak) {
      peak = state.totalValue
    }

    if (peak > 0) {
      const drawdownPct = ((peak - state.totalValue) / peak) * 100
      if (Number.isFinite(drawdownPct)) {
        sumSquaredDrawdowns += drawdownPct * drawdownPct
      }
    }
  })

  const result = Math.sqrt(sumSquaredDrawdowns / history.length)
  return Number.isFinite(result) ? result : 0
}
