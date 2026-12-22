import { describe, it, expect } from 'vitest'
import {
  ACCOUNTING_EPSILON,
  clampPledgeRatio,
  getEffectiveLowPrices,
  getExternalStrategyFlow,
  isContributionMonth,
  normalizeAllocationWeights,
} from '../accounting'
import { AssetConfig, MarketDataRow } from '../../types'

const createBaseConfig = (overrides: Partial<AssetConfig> = {}): AssetConfig => ({
  initialCapital: 100000,
  contributionAmount: 2000,
  contributionIntervalMonths: 1,
  yearlyContributionMonth: 12,
  qqqWeight: 60,
  qldWeight: 30,
  contributionQqqWeight: 60,
  contributionQldWeight: 30,
  cashYieldAnnual: 4,
  leverage: {
    enabled: false,
    interestRate: 6,
    qqqPledgeRatio: 0.7,
    qldPledgeRatio: 0.1,
    cashPledgeRatio: 0.95,
    maxLtv: 0.5,
    withdrawType: 'FIXED',
    withdrawValue: 0,
    inflationRate: 0,
    interestType: 'MONTHLY',
    ltvBasis: 'TOTAL_ASSETS',
  },
  ...overrides,
})

describe('accounting', () => {
  it('exports ACCOUNTING_EPSILON as 1e-6', () => {
    expect(ACCOUNTING_EPSILON).toBe(1e-6)
  })

  describe('normalizeAllocationWeights', () => {
    it('returns decimal weights with derived cash when sum <= 100', () => {
      expect(normalizeAllocationWeights(60, 30)).toEqual({
        qqq: 0.6,
        qld: 0.3,
        cash: 0.1,
      })
    })

    it('clamps negative inputs to 0 before computing cash', () => {
      expect(normalizeAllocationWeights(-20, 40)).toEqual({
        qqq: 0,
        qld: 0.4,
        cash: 0.6,
      })
    })

    it('scales proportionally and sets cash to 0 when sum > 100', () => {
      const weights = normalizeAllocationWeights(80, 40)
      expect(weights.qqq).toBeCloseTo(2 / 3)
      expect(weights.qld).toBeCloseTo(1 / 3)
      expect(weights.cash).toBe(0)
      expect(weights.qqq + weights.qld + weights.cash).toBe(1)
    })
  })

  describe('clampPledgeRatio', () => {
    it('uses fallback when ratio is undefined and clamps to [0, 1]', () => {
      expect(clampPledgeRatio(undefined, 0.7)).toBe(0.7)
      expect(clampPledgeRatio(-0.2, 0.7)).toBe(0)
      expect(clampPledgeRatio(1.5, 0.7)).toBe(1)
      expect(clampPledgeRatio(0.65, 0.7)).toBe(0.65)
    })
  })

  describe('getEffectiveLowPrices', () => {
    it('clamps each low price to be at most the close price', () => {
      const row: MarketDataRow = {
        date: '2020-03-01',
        qqqClose: 32,
        qqqLow: 30,
        qldClose: 0.78,
        qldLow: 0.79,
      }
      expect(getEffectiveLowPrices(row)).toEqual({
        qqqLow: 30,
        qldLow: 0.78,
      })
    })
  })

  describe('isContributionMonth', () => {
    it('uses calendar month for yearly contributions even on non-January start', () => {
      const config = createBaseConfig({
        contributionIntervalMonths: 12,
        yearlyContributionMonth: 12,
      })
      expect(isContributionMonth('2000-03-01', 0, config)).toBe(false)
      expect(isContributionMonth('2000-12-01', 9, config)).toBe(true)
      expect(isContributionMonth('2001-03-01', 12, config)).toBe(false)
      expect(isContributionMonth('2001-12-01', 21, config)).toBe(true)
    })

    it('uses monthIndex modulo for non-yearly intervals and returns false when disabled', () => {
      const quarterlyConfig = createBaseConfig({ contributionIntervalMonths: 3 })
      expect(isContributionMonth('2000-01-01', 0, quarterlyConfig)).toBe(false)
      expect(isContributionMonth('2000-02-01', 1, quarterlyConfig)).toBe(false)
      expect(isContributionMonth('2000-04-01', 3, quarterlyConfig)).toBe(true)

      const disabledConfig = createBaseConfig({ contributionIntervalMonths: 0 })
      expect(isContributionMonth('2000-02-01', 1, disabledConfig)).toBe(false)
    })
  })

  describe('getExternalStrategyFlow', () => {
    it('returns initialCapital at month 0, contributionAmount on contribution months, else 0', () => {
      const config = createBaseConfig({
        initialCapital: 50000,
        contributionAmount: -1500,
        contributionIntervalMonths: 12,
        yearlyContributionMonth: 12,
      })
      expect(getExternalStrategyFlow('2000-03-01', 0, config)).toBe(50000)
      expect(getExternalStrategyFlow('2000-06-01', 3, config)).toBe(0)
      expect(getExternalStrategyFlow('2000-12-01', 9, config)).toBe(-1500)
    })
  })
})
