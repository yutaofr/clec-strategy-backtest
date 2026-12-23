import { describe, expect, it } from 'vitest'
import { MARKET_DATA } from '../../constants'
import { AssetConfig, LeverageConfig, StrategyType } from '../../types'
import { findPartialWithdrawalSources, findPlanLimit } from '../monteCarlo/limits'
import { runMonteCarlo } from '../monteCarlo/runner'
import { buildReturnFactors } from '../monteCarlo/sampler'
import { MONTE_CARLO_RUIN_TARGETS, MonteCarloPlan } from '../monteCarlo/types'

const factors = buildReturnFactors(MARKET_DATA)
const settings = { years: 20, paths: 1000, seed: 7 }

const leverage: LeverageConfig = {
  enabled: false,
  interestRate: 5,
  qqqPledgeRatio: 0.7,
  qldPledgeRatio: 0,
  cashPledgeRatio: 0.95,
  maxLtv: 60,
  withdrawType: 'PERCENT',
  withdrawValue: 2,
  inflationRate: 0,
  interestType: 'CAPITALIZED',
  ltvBasis: 'TOTAL_ASSETS',
}

const planOf = (
  overrides: Partial<AssetConfig> = {},
  strategyType: StrategyType = 'REBALANCE',
): MonteCarloPlan => ({
  name: 'Plan',
  color: '#2563eb',
  strategyType,
  config: {
    initialCapital: 1_000_000,
    contributionAmount: 5000,
    contributionIntervalMonths: 3,
    yearlyContributionMonth: 12,
    qqqWeight: 50,
    qldWeight: 40,
    contributionQqqWeight: 100,
    contributionQldWeight: 0,
    cashYieldAnnual: 2,
    leverage,
    ...overrides,
  },
})

const borrowing = (overrides: Partial<LeverageConfig> = {}): Partial<AssetConfig> => ({
  leverage: { ...leverage, enabled: true, ...overrides },
})

const ruinWith = (plan: MonteCarloPlan, overrides: Partial<AssetConfig>): number =>
  runMonteCarlo(
    { ...settings, plans: [{ ...plan, config: { ...plan.config, ...overrides } }] },
    factors,
  )[0].ruinProbability

const STRATEGIES: StrategyType[] = [
  'NO_REBALANCE',
  'REBALANCE',
  'SMART',
  'FLEXIBLE_1',
  'FLEXIBLE_2',
]

describe('findPlanLimit', () => {
  // The search skips paths it can rule out, so check its answers against the full simulation
  it.each(STRATEGIES)('finds the highest amount within each target for %s', (strategyType) => {
    const withdrawal = planOf({}, strategyType)
    const cases: [MonteCarloPlan, string, (amount: number) => Partial<AssetConfig>][] = [
      [
        withdrawal,
        'MONTHLY_WITHDRAWAL',
        (amount) => ({ contributionAmount: -amount, contributionIntervalMonths: 1 }),
      ],
      [
        planOf(borrowing(), strategyType),
        'YEARLY_LOAN_PERCENT',
        (withdrawValue) => borrowing({ withdrawValue }),
      ],
      [
        planOf(borrowing({ withdrawType: 'FIXED', interestType: 'MONTHLY' }), strategyType),
        'YEARLY_LOAN',
        (withdrawValue) =>
          borrowing({ withdrawType: 'FIXED', interestType: 'MONTHLY', withdrawValue }),
      ],
    ]
    for (const [plan, measure, withAmount] of cases) {
      const limit = findPlanLimit(plan, settings, factors)
      if (!limit) throw new Error('expected a limit')
      expect(limit.measure).toBe(measure)
      expect(limit.baseRuin).toBe(0)
      MONTE_CARLO_RUIN_TARGETS.forEach((target, index) => {
        const amount = limit.amounts[index]
        expect(ruinWith(plan, withAmount(amount))).toBeLessThanOrEqual(target)
        // One path of slack: a larger withdrawal can, very rarely, save a path
        expect(ruinWith(plan, withAmount(amount + limit.step))).toBeGreaterThan(target - 0.0011)
      })
    }
  })

  it('finds nothing to borrow when withdrawals alone break the target', () => {
    const plan = planOf({ ...borrowing(), contributionAmount: -40_000 })
    const limit = findPlanLimit(plan, settings, factors)
    expect(limit?.baseRuin).toBe(ruinWith(plan, borrowing({ withdrawValue: 0 })))
    expect(limit?.baseRuin).toBeGreaterThan(0.1)
    expect(limit?.amounts).toEqual([0, 0, 0])
  })

  it('stops at the largest amount it tries', () => {
    const plan = planOf(borrowing({ maxLtv: 100_000 }))
    const limit = findPlanLimit(plan, settings, factors)
    expect(limit?.cap).toBe(50)
    expect(limit?.amounts).toEqual([50, 50, 50])
  })

  it('reports zero when withdrawals come from something the plan does not hold', () => {
    const plan = planOf({ qqqWeight: 0, qldWeight: 0 }, 'NO_REBALANCE')
    expect(findPlanLimit(plan, settings, factors)?.amounts).toEqual([0, 0, 0])
  })

  it('has no limit without capital, and scales its steps to the capital', () => {
    expect(findPlanLimit(planOf({ initialCapital: 0 }), settings, factors)).toBeNull()
    const few = { ...settings, paths: 20 }
    expect(findPlanLimit(planOf(), few, factors)?.step).toBe(50)
    expect(findPlanLimit(planOf({ initialCapital: 700 }), few, factors)?.step).toBe(1)
  })
})

describe('findPartialWithdrawalSources', () => {
  it('names what is sold when other holdings are left alone', () => {
    expect(findPartialWithdrawalSources(planOf({}, 'SMART'))).toEqual(['QQQ'])
    const cashOnly = { contributionQqqWeight: 0 }
    expect(findPartialWithdrawalSources(planOf(cashOnly, 'NO_REBALANCE'))).toEqual(['CASH'])
  })

  it('is empty when everything held is sold, refilled, or borrowed against', () => {
    const allQqq = { qqqWeight: 100, qldWeight: 0 }
    expect(findPartialWithdrawalSources(planOf(allQqq, 'NO_REBALANCE'))).toEqual([])
    expect(findPartialWithdrawalSources(planOf())).toEqual([])
    expect(findPartialWithdrawalSources(planOf(borrowing(), 'SMART'))).toEqual([])
  })
})
