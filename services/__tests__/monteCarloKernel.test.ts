import { describe, expect, it } from 'vitest'
import * as fc from 'fast-check'
import { MARKET_DATA } from '../../constants'
import { AssetConfig, LeverageConfig, MarketDataRow, StrategyType } from '../../types'
import { runBacktest } from '../simulationEngine'
import { getStrategyByType } from '../strategies'
import { compilePlan, createOutcome, runPath } from '../monteCarlo/kernel'
import { FIELDS_PER_MONTH, buildReturnFactors, createRandom, fillPath } from '../monteCarlo/sampler'

const STRATEGIES: StrategyType[] = [
  'NO_REBALANCE',
  'REBALANCE',
  'SMART',
  'FLEXIBLE_1',
  'FLEXIBLE_2',
]
const factors = buildReturnFactors(MARKET_DATA)

const baseLeverage: LeverageConfig = {
  enabled: false,
  interestRate: 5,
  qqqPledgeRatio: 0.7,
  qldPledgeRatio: 0,
  cashPledgeRatio: 0.95,
  maxLtv: 100,
  withdrawType: 'PERCENT',
  withdrawValue: 2,
  inflationRate: 0,
  interestType: 'CAPITALIZED',
  ltvBasis: 'TOTAL_ASSETS',
}

const baseConfig: AssetConfig = {
  initialCapital: 1_000_000,
  contributionAmount: 5000,
  contributionIntervalMonths: 1,
  yearlyContributionMonth: 12,
  qqqWeight: 50,
  qldWeight: 40,
  contributionQqqWeight: 100,
  contributionQldWeight: 0,
  cashYieldAnnual: 2,
  annualExpenseAmount: 30000,
  cashCoverageYears: 15,
  leverage: baseLeverage,
}

const toMarketData = (prices: Float64Array): MarketDataRow[] =>
  Array.from({ length: prices.length / FIELDS_PER_MONTH }, (_, month) => {
    const row = month * FIELDS_PER_MONTH
    const year = 2030 + Math.floor(month / 12)
    return {
      date: `${year}-${String((month % 12) + 1).padStart(2, '0')}-01`,
      qqqClose: prices[row],
      qldClose: prices[row + 1],
      qqqLow: prices[row + 2],
      qldLow: prices[row + 3],
    }
  })

const samplePrices = (seed: number, path: number, years: number): Float64Array => {
  const prices = new Float64Array(years * 12 * FIELDS_PER_MONTH)
  fillPath(factors, createRandom(seed, path), years * 12, 12, prices)
  return prices
}

/** Runs both implementations on one path and requires identical results. */
const expectSameAsEngine = (
  strategyType: StrategyType,
  config: AssetConfig,
  prices: Float64Array,
): ReturnType<typeof createOutcome> => {
  const months = prices.length / FIELDS_PER_MONTH
  const yearly = new Float64Array(months / 12)
  const outcome = createOutcome()
  runPath(compilePlan(strategyType, config), prices, months, outcome, yearly, 0, 1)

  const engine = runBacktest(
    toMarketData(prices),
    getStrategyByType(strategyType),
    config,
    strategyType,
    '#000000',
    { recordEvents: false },
  )
  const last = engine.history[months - 1]

  expect({
    finalBalance: outcome.finalBalance,
    unitNav: outcome.unitNav,
    maxDrawdown: outcome.maxDrawdown * 100,
    bankruptcyReason: outcome.bankruptcyReason,
    bankruptcyMonth: outcome.bankruptcyMonth,
    yearly: Array.from(yearly),
  }).toEqual({
    finalBalance: last.totalValue,
    unitNav: last.unitNav,
    maxDrawdown: engine.metrics.maxDrawdown,
    bankruptcyReason: engine.bankruptcyReason,
    bankruptcyMonth: engine.history.findIndex((state) => state.date === engine.bankruptcyDate),
    yearly: engine.history.filter((_, month) => month % 12 === 11).map((s) => s.totalValue),
  })
  return outcome
}

const withLeverage = (overrides: Partial<LeverageConfig>): AssetConfig['leverage'] => ({
  ...baseLeverage,
  enabled: true,
  ...overrides,
})

const SCENARIOS: Record<string, AssetConfig> = {
  'monthly deposits': baseConfig,
  'quarterly deposits': { ...baseConfig, contributionIntervalMonths: 3 },
  'yearly deposits in June': {
    ...baseConfig,
    contributionIntervalMonths: 12,
    yearlyContributionMonth: 6,
  },
  'monthly withdrawals': {
    ...baseConfig,
    contributionAmount: 0,
    withdrawalAmount: 6000,
    contributionQqqWeight: 50,
  },
  'withdrawals from cash, then QQQ, then QLD': {
    ...baseConfig,
    contributionAmount: 0,
    withdrawalAmount: 5000,
    qqqWeight: 40,
    qldWeight: 30,
    contributionQqqWeight: 0,
  },
  'yearly withdrawals next to monthly deposits': {
    ...baseConfig,
    contributionQldWeight: 50,
    withdrawalAmount: 90000,
    withdrawalIntervalMonths: 12,
  },
  'weights above 100%': { ...baseConfig, qqqWeight: 90, qldWeight: 60 },
  'expense fields left empty': {
    ...baseConfig,
    annualExpenseAmount: undefined,
    cashCoverageYears: undefined,
  },
  'compound interest, percent borrowing': { ...baseConfig, leverage: withLeverage({}) },
  'interest paid monthly, fixed borrowing with inflation': {
    ...baseConfig,
    leverage: withLeverage({
      interestType: 'MONTHLY',
      withdrawType: 'FIXED',
      withdrawValue: 40000,
      inflationRate: 3,
    }),
  },
  'simple interest, collateral LTV': {
    ...baseConfig,
    contributionAmount: 0,
    leverage: withLeverage({
      interestType: 'MATURITY',
      ltvBasis: 'COLLATERAL',
      qldPledgeRatio: 0.3,
      maxLtv: 70,
    }),
  },
  // Empty and debt-free when it first borrows: unit NAV must stay frozen, not be wiped out
  'no starting capital, borrows as soon as it holds something': {
    ...baseConfig,
    initialCapital: 0,
    contributionIntervalMonths: 12,
    yearlyContributionMonth: 1,
    leverage: withLeverage({ withdrawValue: 100, maxLtv: 500 }),
  },
}

describe('Monte Carlo kernel matches runBacktest', () => {
  for (const [name, config] of Object.entries(SCENARIOS)) {
    it(name, () => {
      for (const strategyType of STRATEGIES) {
        for (let path = 0; path < 8; path++) {
          expectSameAsEngine(strategyType, config, samplePrices(11, path, 30))
        }
      }
    })
  }

  it('bankruptcy in the first month', () => {
    const outcome = expectSameAsEngine(
      'NO_REBALANCE',
      { ...baseConfig, leverage: withLeverage({ withdrawValue: 80, maxLtv: 50 }) },
      samplePrices(1, 0, 10),
    )
    expect(outcome.bankruptcyMonth).toBe(0)
    expect(outcome.bankruptcyReason).toBe('LTV_EXCEEDED')
  })

  it('arbitrary settings', () => {
    const percent = fc.integer({ min: 0, max: 100 })
    const ratio = percent.map((value) => value / 100)
    const configArbitrary: fc.Arbitrary<AssetConfig> = fc.record({
      initialCapital: fc.constantFrom(0, 1000, 1_000_000),
      contributionAmount: fc.integer({ min: 0, max: 10000 }),
      withdrawalAmount: fc.integer({ min: 0, max: 10000 }),
      withdrawalIntervalMonths: fc.constantFrom(1, 12),
      contributionIntervalMonths: fc.constantFrom(0, 1, 3, 12),
      yearlyContributionMonth: fc.integer({ min: 1, max: 12 }),
      qqqWeight: percent,
      qldWeight: percent,
      contributionQqqWeight: percent,
      contributionQldWeight: percent,
      cashYieldAnnual: fc.integer({ min: 0, max: 8 }),
      annualExpenseAmount: fc.integer({ min: 0, max: 60000 }),
      cashCoverageYears: fc.integer({ min: 0, max: 15 }),
      leverage: fc.record({
        enabled: fc.boolean(),
        interestRate: fc.integer({ min: 0, max: 12 }),
        qqqPledgeRatio: ratio,
        qldPledgeRatio: ratio,
        cashPledgeRatio: ratio,
        maxLtv: fc.integer({ min: 20, max: 200 }),
        withdrawType: fc.constantFrom('PERCENT', 'FIXED'),
        withdrawValue: fc.integer({ min: 0, max: 50000 }).map((v) => (v > 100 ? v : v / 10)),
        inflationRate: fc.integer({ min: 0, max: 6 }),
        interestType: fc.constantFrom('MONTHLY', 'MATURITY', 'CAPITALIZED'),
        ltvBasis: fc.constantFrom('TOTAL_ASSETS', 'COLLATERAL'),
      }),
    })

    fc.assert(
      fc.property(
        fc.constantFrom(...STRATEGIES),
        configArbitrary,
        fc.nat({ max: 100000 }),
        (strategyType, config, path) => {
          expectSameAsEngine(strategyType, config, samplePrices(99, path, 20))
        },
      ),
      { numRuns: 1500 },
    )
  })
})

describe('Monte Carlo kernel cash totals', () => {
  it('counts deposits as invested, and withdrawals and pledged borrowing as withdrawn', () => {
    const flat = new Float64Array(24 * FIELDS_PER_MONTH).fill(100)
    const outcome = createOutcome()
    const run = (config: AssetConfig): void =>
      runPath(compilePlan('NO_REBALANCE', config), flat, 24, outcome, new Float64Array(2), 0, 1)

    run({ ...baseConfig, leverage: withLeverage({ withdrawType: 'FIXED', withdrawValue: 7000 }) })
    expect(outcome.invested).toBe(1_000_000 + 23 * 5000)
    expect(outcome.withdrawn).toBe(14000)

    run({ ...baseConfig, contributionAmount: 0, withdrawalAmount: 1000 })
    expect(outcome.invested).toBe(1_000_000)
    expect(outcome.withdrawn).toBe(23000)
  })
})
