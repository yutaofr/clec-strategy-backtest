import { AssetConfig, BankruptcyReason, StrategyType } from '../../types'

export const MONTE_CARLO_PATHS = 5000
export const MONTE_CARLO_YEARS = [10, 20, 30] as const
export const MONTE_CARLO_DEFAULT_YEARS = 30
export const MONTE_CARLO_DEFAULT_SEED = 2026
export const MONTE_CARLO_MEAN_BLOCK_MONTHS = 12

export interface MonteCarloPlan {
  name: string
  color: string
  strategyType: StrategyType
  config: AssetConfig
}

export interface MonteCarloRequest {
  plans: MonteCarloPlan[]
  years: number
  paths: number
  seed: number
}

export interface Percentiles {
  p5: number
  p25: number
  p50: number
  p75: number
  p95: number
}

export interface YearlyBalance extends Percentiles {
  year: number
  invested: number // Money put in by the end of this year, assuming the plan survives
}

export interface RuinSummary {
  count: number // Ruined paths
  /** Years, counted from 1, by which a quarter, half and three quarters of the ruins happened */
  years: { p25: number; p50: number; p75: number }
  cumulativeByYear: number[] // 0-1: share of all paths ruined by the end of each year
  reasons: { reason: BankruptcyReason; share: number }[] // Shares of the ruined paths, largest first
}

export interface PlanSummary {
  name: string
  color: string
  ruinProbability: number // 0-1
  ruin: RuinSummary | null // null when no path was ruined
  lossProbability: number // 0-1: final balance + money taken out < money put in
  finalBalance: Percentiles
  maxDrawdown: Percentiles // Percent, on unit NAV
  yearly: YearlyBalance[]
}

export type MonteCarloWorkerMessage =
  | { type: 'progress'; done: number; total: number }
  | { type: 'result'; summaries: PlanSummary[] }
  | { type: 'error'; message: string }
