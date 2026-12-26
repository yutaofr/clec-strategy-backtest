import { PortfolioState, SimulationResult } from '../types'

/**
 * The series that return and risk figures are measured on. It is the account history, except for
 * a benchmark whose money ran out: there it is the asset itself, which carried on without it.
 */
export const getNavHistory = (result: SimulationResult): PortfolioState[] =>
  result.navHistory ?? result.history
