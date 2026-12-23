import { AssetConfig, BankruptcyReason } from '../../types'
import { compilePlan, createOutcome, isSimulatedContributionMonth, runPath } from './kernel'
import { FIELDS_PER_MONTH, createRandom, fillPath } from './sampler'
import {
  MONTE_CARLO_MEAN_BLOCK_MONTHS,
  MonteCarloRequest,
  Percentiles,
  PlanSummary,
  RuinSummary,
  YearlyBalance,
} from './types'

const PROGRESS_INTERVAL = 250
/** Keeps rounding dust from turning "got exactly my money back" into a loss. */
const LOSS_REL_TOLERANCE = 1e-9

const interpolate = (sorted: Float64Array, fraction: number): number => {
  const position = (sorted.length - 1) * fraction
  const lower = Math.floor(position)
  const upper = Math.min(sorted.length - 1, lower + 1)
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (position - lower)
}

/** Percentiles with linear interpolation. Sorts `values` in place. */
export const takePercentiles = (values: Float64Array): Percentiles => {
  values.sort()
  return {
    p5: interpolate(values, 0.05),
    p25: interpolate(values, 0.25),
    p50: interpolate(values, 0.5),
    p75: interpolate(values, 0.75),
    p95: interpolate(values, 0.95),
  }
}

const cumulativeInvestedByYear = (config: AssetConfig, years: number): number[] => {
  const totals: number[] = []
  let invested = Math.max(0, config.initialCapital)
  for (let month = 0; month < years * 12; month++) {
    if (isSimulatedContributionMonth(month, config)) {
      invested += Math.max(0, config.contributionAmount)
    }
    if (month % 12 === 11) totals.push(invested)
  }
  return totals
}

const summarizeRuin = (
  ruinsByYear: Uint32Array,
  ruinsByReason: Map<BankruptcyReason, number>,
  paths: number,
): RuinSummary | null => {
  const count = ruinsByYear.reduce((sum, ruins) => sum + ruins, 0)
  if (count === 0) return null

  let running = 0
  const cumulative = Array.from(ruinsByYear, (ruins) => (running += ruins))
  const yearReaching = (fraction: number): number =>
    cumulative.findIndex((ruins) => ruins >= count * fraction) + 1

  return {
    count,
    years: { p25: yearReaching(0.25), p50: yearReaching(0.5), p75: yearReaching(0.75) },
    cumulativeByYear: cumulative.map((ruins) => ruins / paths),
    reasons: [...ruinsByReason]
      .map(([reason, ruins]) => ({ reason, share: ruins / count }))
      .sort((a, b) => b.share - a.share),
  }
}

export const runMonteCarlo = (
  { plans, years, paths, seed }: MonteCarloRequest,
  factors: Float64Array,
  onProgress?: (done: number, total: number) => void,
): PlanSummary[] => {
  if (factors.length === 0) throw new Error('No market history to resample')

  const months = years * 12
  const prices = new Float64Array(months * FIELDS_PER_MONTH)
  const outcome = createOutcome()
  const runs = plans.map((plan) => ({
    plan,
    compiled: compilePlan(plan.strategyType, plan.config),
    yearly: new Float64Array(years * paths), // One column of `paths` balances per year
    drawdowns: new Float64Array(paths),
    ruinsByYear: new Uint32Array(years),
    ruinsByReason: new Map<BankruptcyReason, number>(),
    lost: 0,
  }))

  for (let path = 0; path < paths; path++) {
    fillPath(factors, createRandom(seed, path), months, MONTE_CARLO_MEAN_BLOCK_MONTHS, prices)

    for (const run of runs) {
      runPath(run.compiled, prices, months, outcome, run.yearly, path, paths)
      const received = outcome.finalBalance + outcome.withdrawn
      if (!Number.isFinite(received) || !Number.isFinite(outcome.maxDrawdown)) {
        throw new Error(`Invalid simulation result for "${run.plan.name}"`)
      }
      run.drawdowns[path] = outcome.maxDrawdown * 100
      const reason = outcome.bankruptcyReason
      if (reason !== null) {
        run.ruinsByYear[Math.floor(outcome.bankruptcyMonth / 12)]++
        run.ruinsByReason.set(reason, (run.ruinsByReason.get(reason) ?? 0) + 1)
      }
      if (received < outcome.invested * (1 - LOSS_REL_TOLERANCE)) run.lost++
    }

    if ((path + 1) % PROGRESS_INTERVAL === 0) onProgress?.(path + 1, paths)
  }

  return runs.map(({ plan, yearly, drawdowns, ruinsByYear, ruinsByReason, lost }) => {
    const invested = cumulativeInvestedByYear(plan.config, years)
    const yearlyBalances: YearlyBalance[] = invested.map((total, index) => ({
      year: index + 1,
      invested: total,
      ...takePercentiles(yearly.subarray(index * paths, (index + 1) * paths)),
    }))
    const ruin = summarizeRuin(ruinsByYear, ruinsByReason, paths)
    const { p5, p25, p50, p75, p95 } = yearlyBalances[years - 1]
    return {
      name: plan.name,
      color: plan.color,
      ruinProbability: ruin ? ruin.count / paths : 0,
      ruin,
      lossProbability: lost / paths,
      finalBalance: { p5, p25, p50, p75, p95 },
      maxDrawdown: takePercentiles(drawdowns),
      yearly: yearlyBalances,
    }
  })
}
