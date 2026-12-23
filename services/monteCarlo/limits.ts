import { AssetConfig } from '../../types'
import { CompiledPlan, compilePlan, createOutcome, runPath } from './kernel'
import { FIELDS_PER_MONTH, createRandom, fillPath } from './sampler'
import {
  MONTE_CARLO_MEAN_BLOCK_MONTHS,
  MONTE_CARLO_RUIN_TARGETS,
  MonteCarloPlan,
  MonteCarloRequest,
  PlanLimit,
} from './types'

const FIRST_GUESS = 16 // Steps
const NOT_RUINED = 0x7fff

interface Search {
  measure: PlanLimit['measure']
  step: number
  maxSteps: number
  withAmount: (amount: number) => AssetConfig
}

/** The largest 1, 2 or 5 times a power of ten that does not exceed `value`, at least 1. */
const roundStep = (value: number): number => {
  const power = Math.pow(10, Math.floor(Math.log10(Math.max(1, value))))
  return power * (value >= 5 * power ? 5 : value >= 2 * power ? 2 : 1)
}

const planSearch = (config: AssetConfig): Search => {
  const { leverage } = config
  if (!leverage.enabled) {
    return {
      measure: 'MONTHLY_WITHDRAWAL',
      step: roundStep(config.initialCapital / 20_000), // $50 for $1M
      maxSteps: 1000,
      withAmount: (amount) => ({
        ...config,
        contributionAmount: -amount,
        contributionIntervalMonths: 1,
      }),
    }
  }
  const withAmount = (withdrawValue: number): AssetConfig => ({
    ...config,
    leverage: { ...leverage, withdrawValue },
  })
  return leverage.withdrawType === 'PERCENT'
    ? { measure: 'YEARLY_LOAN_PERCENT', step: 0.05, maxSteps: 1000, withAmount }
    : {
        measure: 'YEARLY_LOAN',
        step: roundStep(config.initialCapital / 2000), // $500 for $1M
        maxSteps: 1000,
        withAmount,
      }
}

/**
 * Finds the highest amount that keeps the chance of ruin within each target.
 *
 * Taking out more almost never saves a path that was already ruined, so each path remembers the
 * highest amount it survived and the lowest that ruined it, and the search simulates a path again
 * only for amounts between the two. "Almost", because a strategy may trade differently after a
 * larger withdrawal: each answer is therefore confirmed on every path it was assumed to survive.
 */
export const findPlanLimit = (
  plan: MonteCarloPlan,
  { years, paths, seed }: Omit<MonteCarloRequest, 'plans'>,
  factors: Float64Array,
): PlanLimit | null => {
  const { config, strategyType } = plan
  if (!(config.initialCapital > 0)) return null

  const { measure, step, maxSteps, withAmount } = planSearch(config)
  const months = years * 12
  const prices = new Float64Array(months * FIELDS_PER_MONTH)
  const yearly = new Float64Array(years)
  const outcome = createOutcome()
  const survived = new Int16Array(paths).fill(-1)
  const ruinedAt = new Int16Array(paths).fill(NOT_RUINED)
  // Avoids amounts such as 0.30000000000000004
  const toAmount = (steps: number): number => Number((steps * step).toPrecision(12))

  const isRuined = (compiled: CompiledPlan, path: number): boolean => {
    fillPath(factors, createRandom(seed, path), months, MONTE_CARLO_MEAN_BLOCK_MONTHS, prices)
    runPath(compiled, prices, months, outcome, yearly, 0, 1)
    return outcome.bankruptcyReason !== null
  }

  const isWithin = (steps: number, allowed: number): boolean => {
    const compiled = compilePlan(strategyType, withAmount(toAmount(steps)))
    let ruined = 0
    for (let path = 0; path < paths; path++) {
      if (steps > survived[path] && steps < ruinedAt[path]) {
        if (isRuined(compiled, path)) ruinedAt[path] = steps
        else survived[path] = steps
      }
      if (steps >= ruinedAt[path] && ++ruined > allowed) return false
    }
    return true
  }

  const isConfirmed = (steps: number, allowed: number): boolean => {
    const compiled = compilePlan(strategyType, withAmount(toAmount(steps)))
    let ruined = 0
    for (let path = 0; path < paths; path++) {
      const fails = steps >= ruinedAt[path] || (steps < survived[path] && isRuined(compiled, path))
      if (fails && ++ruined > allowed) return false
    }
    return true
  }

  // Without borrowing or withdrawals nothing can ruin a plan
  let baseRuin = 0
  if (config.leverage.enabled && config.contributionAmount < 0) {
    isWithin(0, paths)
    baseRuin = ruinedAt.reduce((count, steps) => count + (steps === 0 ? 1 : 0), 0) / paths
  }

  // The loosest target first: its answer bounds the stricter ones
  let tooMuch = maxSteps + 1
  const amounts = [...MONTE_CARLO_RUIN_TARGETS]
    .sort((a, b) => b - a)
    .map((target) => {
      if (baseRuin > target) return 0
      const allowed = Math.floor(target * paths + 1e-9)
      let fits = 0
      let guess = FIRST_GUESS
      while (guess < tooMuch && isWithin(guess, allowed)) {
        fits = guess
        guess = Math.min(guess * 2, guess === maxSteps ? tooMuch : maxSteps)
      }
      if (guess < tooMuch) tooMuch = guess
      while (tooMuch - fits > 1) {
        const middle = (fits + tooMuch) >> 1
        if (isWithin(middle, allowed)) fits = middle
        else tooMuch = middle
      }
      while (fits > 0 && !isConfirmed(fits, allowed)) fits--
      return toAmount(fits)
    })
    .reverse()

  return { measure, baseRuin, step, cap: toAmount(maxSteps), amounts }
}

export type WithdrawalSource = 'QQQ' | 'QLD' | 'CASH'

/**
 * What a plan's withdrawals are taken from, when that is only part of what it holds. Such a plan
 * counts as ruined once that part runs out. Yearly rebalancing refills it, so it does not apply.
 */
export const findPartialWithdrawalSources = ({
  strategyType,
  config,
}: MonteCarloPlan): WithdrawalSource[] => {
  if (strategyType === 'REBALANCE' || config.leverage.enabled) return []
  const { initialWeights: held, contributionWeights: sold } = compilePlan(strategyType, config)
  const parts: [WithdrawalSource, number, number][] = [
    ['QQQ', held.qqq, sold.qqq],
    ['QLD', held.qld, sold.qld],
    ['CASH', held.cash, sold.cash],
  ]
  const leavesSomething = parts.some(([, heldWeight, soldWeight]) => heldWeight > 0 && !soldWeight)
  return leavesSomething ? parts.filter((part) => part[2] > 0).map(([source]) => source) : []
}
