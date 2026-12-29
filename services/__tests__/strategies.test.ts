import { describe, it, expect } from 'vitest'
import {
  getStrategyByType,
  strategyNoRebalance,
  strategyRebalance,
  strategySmart,
} from '../strategies'
import { AssetConfig, MarketDataRow, PortfolioState } from '../../types'

const mockConfig: AssetConfig = {
  initialCapital: 10000,
  contributionAmount: 1000,
  contributionIntervalMonths: 1, // Monthly
  yearlyContributionMonth: 12,
  qqqWeight: 60,
  qldWeight: 40,
  contributionQqqWeight: 50,
  contributionQldWeight: 50, // Different from initial for testing
  cashYieldAnnual: 4,
  leverage: {
    enabled: false,
    interestRate: 0,
    qqqPledgeRatio: 0.7,
    qldPledgeRatio: 0,
    cashPledgeRatio: 0.95,
    maxLtv: 2,
    withdrawType: 'PERCENT',
    withdrawValue: 0,
    inflationRate: 0,
    interestType: 'CAPITALIZED',
    ltvBasis: 'TOTAL_ASSETS',
  },
}

const mockMarketData: MarketDataRow = {
  date: '2020-01-01',
  qqqClose: 100,
  qldClose: 50,
  qqqLow: 100,
  qldLow: 50,
}

const mockState: PortfolioState = {
  date: '2019-12-01',
  shares: { QQQ: 0, QLD: 0 },
  cashBalance: 0,
  debtBalance: 0,
  accruedInterest: 0,
  totalValue: 0,
  unitNav: 1,
  units: 0,
  strategyMemory: {},
  ltv: 0,
  beta: 0,
  events: [],
}

describe('Strategies', () => {
  describe('strategyNoRebalance', () => {
    it('should allocate initial capital correctly on month 0', () => {
      const newState = strategyNoRebalance(mockState, mockMarketData, mockConfig, 0)

      // Initial: 10000. QQQ=60% (6000), QLD=40% (4000). Prices: QQQ=100, QLD=50.
      expect(newState.shares.QQQ).toBe(60) // 6000 / 100
      expect(newState.shares.QLD).toBe(80) // 4000 / 50
      expect(newState.cashBalance).toBe(0)
    })

    it('should perform DCA on subsequent months', () => {
      // Setup state with some shares
      const state = { ...mockState, shares: { QQQ: 10, QLD: 10 }, cashBalance: 0 }
      const nextMonthData = { ...mockMarketData, date: '2020-02-01' } // Month 1

      const newState = strategyNoRebalance(state, nextMonthData, mockConfig, 1)

      // Contribution: 1000. Weights: 50/50.
      // Buy QQQ: 500 / 100 = 5 shares.
      // Buy QLD: 500 / 50 = 10 shares.
      expect(newState.shares.QQQ).toBe(15) // 10 + 5
      expect(newState.shares.QLD).toBe(20) // 10 + 10
    })
  })

  describe('strategyRebalance', () => {
    it('should rebalance to target weights in January', () => {
      // Month 12 => January of next year usually (if start is Jan).
      // Let's say we are at month 12, date 2021-01-01.
      const janData = { ...mockMarketData, date: '2021-01-01' }

      // Setup skewed portfolio
      // Target: 60/40.
      // Current Value: 10000. IF QQQ=100, QLD=50.
      // Let's have all in QQQ. QQQ=100 shares ($10000). QLD=0.
      const state = {
        ...mockState,
        shares: { QQQ: 100, QLD: 0 },
        totalValue: 10000,
      }

      // Month index 12 (not 0, so NOT first month)
      const newState = strategyRebalance(state, janData, mockConfig, 12)

      // Total Value 10000 + Contribution 1000 = 11000 roughly?
      // Wait, strategyRebalance calls strategyNoRebalance first which adds contribution.
      // Contribution: 1000. 50/50. QQQ+5 ($500), QLD+10 ($500).
      // Pre-rebalance holdings: QQQ=105, QLD=10. Value: 10500 + 500 = 11000.
      // Target Rebalance: 60% QQQ, 40% QLD of 11000.
      // QQQ: 6600 -> 66 shares.
      // QLD: 4400 -> 88 shares.

      expect(newState.shares.QQQ).toBeCloseTo(66)
      expect(newState.shares.QLD).toBeCloseTo(88)
    })

    it('should NOT rebalance in non-January months', () => {
      const febData = { ...mockMarketData, date: '2021-02-01' }
      const state = { ...mockState, shares: { QQQ: 100, QLD: 0 } }

      // Call rebalance
      const newState = strategyRebalance(state, febData, mockConfig, 13)

      // Should only do DCA.
      // DCA: +5 QQQ, +10 QLD.
      // Result: 105 QQQ, 10 QLD.
      expect(newState.shares.QQQ).toBe(105)
      expect(newState.shares.QLD).toBe(10)
    })
  })

  describe('strategySmart', () => {
    it('initializes memory correctly', () => {
      const newState = strategySmart(mockState, mockMarketData, mockConfig, 0)
      expect(newState.strategyMemory.currentYear).toBe(2020)
      expect(newState.strategyMemory.startQLDVal).toBeDefined()
    })

    it('aligns yearly contributions to yearlyContributionMonth on non-January start', () => {
      const yearlyConfig: AssetConfig = {
        ...mockConfig,
        contributionAmount: 1000,
        contributionIntervalMonths: 12,
        yearlyContributionMonth: 12,
        contributionQqqWeight: 0,
        contributionQldWeight: 100,
      }

      const startState = strategySmart(
        mockState,
        { ...mockMarketData, date: '2000-03-01', qqqClose: 100, qldClose: 50 },
        yearlyConfig,
        0,
      )
      expect(startState.strategyMemory.yearInflow).toBe(0)

      // December 2000 is monthIndex 9 from March 2000 start -> should contribute here
      const dec2000 = strategySmart(
        startState,
        { ...mockMarketData, date: '2000-12-01', qqqClose: 100, qldClose: 50 },
        yearlyConfig,
        9,
      )
      expect(dec2000.strategyMemory.yearInflow).toBe(1000)
      expect(dec2000.shares.QLD).toBeCloseTo(startState.shares.QLD + 20)

      // January 2001 resets yearInflow and carries endQldVal
      const jan2001 = strategySmart(
        dec2000,
        { ...mockMarketData, date: '2001-01-01', qqqClose: 100, qldClose: 50 },
        yearlyConfig,
        10,
      )
      expect(jan2001.strategyMemory.yearInflow).toBe(0)

      // March 2001 is monthIndex 12 -> must NOT contribute on anniversary month
      const mar2001 = strategySmart(
        jan2001,
        { ...mockMarketData, date: '2001-03-01', qqqClose: 100, qldClose: 50 },
        yearlyConfig,
        12,
      )
      expect(mar2001.strategyMemory.yearInflow).toBe(0)
      expect(mar2001.shares.QLD).toBeCloseTo(jan2001.shares.QLD)
    })

    it('carries prior December closing QLD value as next year startQLDVal baseline', () => {
      const noContribConfig: AssetConfig = {
        ...mockConfig,
        contributionAmount: 0,
        qqqWeight: 0,
        qldWeight: 100,
      }

      // Initialize at 2000-12-01 with $10,000 QLD (100 shares @ $100)
      const dec2000 = strategySmart(
        mockState,
        { ...mockMarketData, date: '2000-12-01', qqqClose: 100, qldClose: 100 },
        noContribConfig,
        0,
      )
      expect(dec2000.shares.QLD * 100).toBeCloseTo(10000)

      // January 2001: QLD rallies +50% to $150 (value $15,000)
      // Baseline must stay at prior December closing value ($10,000), not $15,000
      const jan2001 = strategySmart(
        dec2000,
        { ...mockMarketData, date: '2001-01-01', qqqClose: 100, qldClose: 150 },
        noContribConfig,
        1,
      )
      expect(jan2001.strategyMemory.startQLDVal).toBeCloseTo(10000)

      // December 2001: price stays at $150 -> full $5,000 rally counts as 2001 profit
      const dec2001 = strategySmart(
        jan2001,
        { ...mockMarketData, date: '2001-12-01', qqqClose: 100, qldClose: 150 },
        noContribConfig,
        12,
      )
      expect(dec2001.cashBalance).toBeCloseTo(5000 / 3)
      expect(dec2001.totalValue).toBeCloseTo(15000)
    })

    it('caps QLD profit-harvest sell at currentQLDVal to preserve dollar conservation', () => {
      const noContribConfig: AssetConfig = {
        ...mockConfig,
        contributionAmount: 0,
      }
      const state: PortfolioState = {
        ...mockState,
        date: '2020-11-01',
        shares: { QQQ: 50, QLD: 30 }, // QLD value = 30 * 100 = 3,000
        cashBalance: 1000,
        totalValue: 9000,
        unitNav: 1,
        units: 9000,
        strategyMemory: {
          currentYear: 2020,
          startQLDVal: 1000,
          yearInflow: -12000, // Makes profit = 3000 - (1000 - 12000) = 14000, profit/3 = 4666.67 > 3000
        },
      }
      const decData: MarketDataRow = {
        ...mockMarketData,
        date: '2020-12-01',
        qqqClose: 100,
        qldClose: 100,
      }

      const newState = strategySmart(state, decData, noContribConfig, 11)

      expect(newState.shares.QLD).toBe(0)
      expect(newState.cashBalance).toBeCloseTo(4000) // 1000 + exact 3000 QLD sold
      expect(newState.totalValue).toBeCloseTo(9000)
    })
  })

  describe('year-end rules when the backtest starts in December', () => {
    const december: MarketDataRow = { ...mockMarketData, date: '2020-12-01' }

    it.each([
      ['SMART', 40, 30],
      ['SMART', 60, 0],
      ['FLEXIBLE_1', 40, 30],
      ['FLEXIBLE_2', 40, 30],
    ] as const)('%s keeps the %i/%i starting allocation', (strategyType, qqqWeight, qldWeight) => {
      const config = { ...mockConfig, qqqWeight, qldWeight }
      const state = getStrategyByType(strategyType)(mockState, december, config, 0)

      expect(state.shares.QQQ * december.qqqClose).toBeCloseTo(qqqWeight * 100, 8)
      expect(state.shares.QLD * december.qldClose).toBeCloseTo(qldWeight * 100, 8)
      expect(state.cashBalance).toBeCloseTo((100 - qqqWeight - qldWeight) * 100, 8)
      expect(state.strategyMemory.lastAction).toBeUndefined()
    })

    it('still buys the dip for a plan that starts without QLD in its first full December', () => {
      const config = { ...mockConfig, qqqWeight: 60, qldWeight: 0, contributionAmount: 0 }
      const first = strategySmart(mockState, { ...december, date: '2020-11-01' }, config, 0)
      const second = strategySmart(first, december, config, 1)

      expect(second.shares.QLD * december.qldClose).toBeCloseTo(200, 8)
      expect(second.cashBalance).toBeCloseTo(3800, 8)
    })
  })

  describe('immutability and weight normalization', () => {
    it('does not mutate inputState.shares or inputState.strategyMemory', () => {
      const baseState: PortfolioState = {
        ...mockState,
        date: '2020-11-01',
        shares: { QQQ: 20, QLD: 40 },
        cashBalance: 5000,
        totalValue: 9000,
        unitNav: 1,
        units: 9000,
        strategyMemory: {
          currentYear: 2020,
          startQLDVal: 1000,
          yearInflow: 0,
        },
      }
      const decData: MarketDataRow = {
        ...mockMarketData,
        date: '2020-12-01',
        qqqClose: 100,
        qldClose: 100,
      }
      const janData: MarketDataRow = {
        ...mockMarketData,
        date: '2021-01-01',
        qqqClose: 100,
        qldClose: 100,
      }

      const originalShares = structuredClone(baseState.shares)
      const originalMemory = structuredClone(baseState.strategyMemory)

      strategyNoRebalance(baseState, decData, mockConfig, 11)
      expect(baseState.shares).toEqual(originalShares)
      expect(baseState.strategyMemory).toEqual(originalMemory)

      strategyRebalance(baseState, janData, mockConfig, 12)
      expect(baseState.shares).toEqual(originalShares)
      expect(baseState.strategyMemory).toEqual(originalMemory)

      strategySmart(baseState, decData, mockConfig, 11)
      expect(baseState.shares).toEqual(originalShares)
      expect(baseState.strategyMemory).toEqual(originalMemory)
    })

    it('normalizes weights > 100 so initial capital is strictly conserved', () => {
      const overweightConfig: AssetConfig = {
        ...mockConfig,
        qqqWeight: 80,
        qldWeight: 40,
        contributionQqqWeight: 80,
        contributionQldWeight: 40,
      }

      const initState = strategyNoRebalance(mockState, mockMarketData, overweightConfig, 0)
      expect(initState.cashBalance).toBe(0)
      expect(initState.totalValue).toBeCloseTo(overweightConfig.initialCapital)
      expect(initState.shares.QQQ * mockMarketData.qqqClose).toBeCloseTo(
        (overweightConfig.initialCapital * 80) / 120,
      )
      expect(initState.shares.QLD * mockMarketData.qldClose).toBeCloseTo(
        (overweightConfig.initialCapital * 40) / 120,
      )

      // Subsequent DCA contribution must also be conserved
      const dcaState = strategyNoRebalance(
        initState,
        { ...mockMarketData, date: '2020-02-01' },
        overweightConfig,
        1,
      )
      expect(dcaState.cashBalance).toBe(0)
      expect(dcaState.totalValue).toBeCloseTo(
        overweightConfig.initialCapital + overweightConfig.contributionAmount,
      )
    })
  })
})
