import { SimulationResult } from '../types'
import { getCleanAxisConfig } from './chartAxis'
import { calculateDownsideVolatility, calculateVolatility } from './financeMath'
import { hasSurvivingNavWipeout } from './solvencyBanner'

export type ReturnMetric = 'twr' | 'irr'
export type RiskMetric = 'volatility' | 'downside'

export interface RiskReturnPoint {
  id: string
  name: string
  color: string
  isBenchmark: boolean
  /** Annualized percentages */
  returns: Record<ReturnMetric, number>
  risks: Record<RiskMetric, number>
}

export interface RiskReturnSet {
  points: RiskReturnPoint[]
  /** Equity reached zero: the -100% return would flatten the scale for everyone else */
  wipedOut: SimulationResult[]
}

export interface RiskReturnAxis {
  domain: [number, number]
  ticks: number[]
}

export const buildRiskReturnSet = (results: SimulationResult[]): RiskReturnSet => {
  const points: RiskReturnPoint[] = []
  const wipedOut: SimulationResult[] = []

  results.forEach((result, index) => {
    if (result.isBankrupt || hasSurvivingNavWipeout(result)) {
      wipedOut.push(result)
      return
    }
    points.push({
      id: `${index}-${result.strategyName}`,
      name: result.strategyName,
      color: result.color,
      isBenchmark: result.strategyName.toLowerCase().includes('benchmark'),
      returns: { twr: result.metrics.cagr, irr: result.metrics.irr },
      risks: {
        volatility: calculateVolatility(result.history),
        downside: calculateDownsideVolatility(result.history),
      },
    })
  })

  return { points, wipedOut }
}

/** Axis with round ticks that always contains zero, and negative values when there are any. */
export const buildRiskReturnAxis = (values: number[]): RiskReturnAxis => {
  const max = Math.max(0, ...values)
  const min = Math.min(0, ...values)
  const { step } = getCleanAxisConfig(0, Math.max(max - min, 1), 6)
  const first = Math.floor(min / step + 1e-9)
  const last = Math.max(first + 1, Math.ceil(max / step - 1e-9))
  const ticks: number[] = []
  for (let i = first; i <= last; i++) {
    ticks.push(Number((i * step).toFixed(6)))
  }
  return { domain: [ticks[0], ticks[ticks.length - 1]], ticks }
}
