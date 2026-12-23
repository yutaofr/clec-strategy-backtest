import { getCleanAxisConfig } from '../chartAxis'
import { PlanLimit, RuinSummary, YearlyBalance } from './types'

export const AXIS_TICK_STYLE = { fontSize: 11, fill: '#64748B' }

export interface BalanceChartRow {
  year: number
  outer: [number, number] // 5th-95th percentile
  inner: [number, number] // 25th-75th percentile
  median: number
  invested: number
  source: YearlyBalance // Real values, for the tooltip
}

export interface BalanceChart {
  rows: BalanceChartRow[]
  domain: [number, number]
  ticks: number[]
  /** Lowest tick stands for zero, because a log axis has no zero */
  floorIsZero: boolean
}

const decadeBelow = (value: number): number => Math.pow(10, Math.floor(Math.log10(value)))
const decadeAbove = (value: number): number => Math.pow(10, Math.ceil(Math.log10(value)))

/** Balances spread over several orders of magnitude, so the chart uses a log axis. */
export const buildBalanceChart = (yearly: YearlyBalance[]): BalanceChart => {
  const values = yearly.flatMap((y) => [y.p5, y.p25, y.p50, y.p75, y.p95, y.invested])
  const positive = values.filter((value) => value >= 1)
  const floorIsZero = positive.length < values.length
  const smallest = positive.length > 0 ? Math.min(...positive) : 1
  const largest = positive.length > 0 ? Math.max(...positive) : 1

  const floor = floorIsZero ? decadeBelow(smallest) / 10 : decadeBelow(smallest)
  const top = Math.max(decadeAbove(largest), floor * 10)

  const ticks: number[] = []
  for (let power = Math.round(Math.log10(floor)); power <= Math.round(Math.log10(top)); power++) {
    ticks.push(Math.pow(10, power))
  }

  const clamp = (value: number): number => Math.max(floor, value)
  return {
    rows: yearly.map((source) => ({
      year: source.year,
      outer: [clamp(source.p5), clamp(source.p95)],
      inner: [clamp(source.p25), clamp(source.p75)],
      median: clamp(source.p50),
      invested: clamp(source.invested),
      source,
    })),
    domain: [floor, top],
    ticks,
    floorIsZero,
  }
}

export interface RuinChart {
  rows: { year: number; ruined: number }[] // Percent of all paths ruined by the end of the year
  domain: [number, number]
  ticks: number[]
}

export const buildRuinChart = ({ cumulativeByYear }: RuinSummary): RuinChart => {
  const highest = cumulativeByYear[cumulativeByYear.length - 1] * 100
  const { maxBound, ticks } = getCleanAxisConfig(0, highest, 4)
  return {
    rows: cumulativeByYear.map((share, index) => ({ year: index + 1, ruined: share * 100 })),
    domain: [0, Math.min(100, maxBound)],
    ticks: ticks.filter((tick) => tick <= 100),
  }
}

const UNITS: [number, string][] = [
  [1e12, 'T'],
  [1e9, 'B'],
  [1e6, 'M'],
  [1e3, 'k'],
]

/** Short dollar amounts: $950, $17.5M, or $18M with two significant digits. */
export const formatShortCurrency = (value: number, digits = 3): string => {
  // Promote on the rounded value, so 999,999 reads $1M rather than $1000k
  const rounded = Number(value.toPrecision(digits))
  const unit = UNITS.find(([size]) => rounded >= size)
  return unit
    ? `$${Number((rounded / unit[0]).toPrecision(digits))}${unit[1]}`
    : `$${Math.round(value)}`
}

/** One decimal below 10%, none above. A rare event never reads as impossible, or a likely one as certain. */
export const formatProbability = (probability: number): string => {
  const percent = probability * 100
  if (percent <= 0) return '0%'
  if (percent < 0.1) return '<0.1%'
  if (percent < 9.95) return `${percent.toFixed(1)}%`
  return percent < 100 && percent > 99 ? '>99%' : `${Math.round(percent)}%`
}

/** A drop that left something behind never reads as a full 100% loss. */
export const formatDrawdown = (percent: number): string => {
  if (percent <= 0) return '0%'
  return `-${percent < 100 ? Math.min(99, Math.round(percent)) : 100}%`
}

/** Amounts to act on are shown in full: $1,250, $7,500 or 0.35%. */
export const formatLimit = (measure: PlanLimit['measure'], amount: number): string =>
  measure === 'YEARLY_LOAN_PERCENT' ? `${amount}%` : `$${amount.toLocaleString('en-US')}`
