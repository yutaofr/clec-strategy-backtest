import { describe, it, expect } from 'vitest'
import {
  calculateCAGR,
  calculateMaxDrawdown,
  calculateSharpeRatio,
  calculateIRR,
  calculateIRRFromCashFlows,
  calculateAnnualReturns,
  calculateRealValue,
  calculateMaxRecoveryTime,
  calculateUlcerIndex,
} from '../financeMath'
import { PortfolioState } from '../../types'

const evalNpvAndScale = (cashFlows: number[], annualIrrPct: number) => {
  const r = Math.pow(1 + annualIrrPct / 100, 1 / 12) - 1
  let npv = 0
  let scale = 0
  for (let t = 0; t < cashFlows.length; t++) {
    const cf = cashFlows[t]
    if (cf === 0) continue
    const pv = cf / Math.pow(1 + r, t)
    npv += pv
    scale += Math.abs(pv)
  }
  return { npv, scale }
}

const referenceBisectionAnnualIrr = (cashFlows: number[], lo = -0.9, hi = 10): number => {
  const evalNpv = (rate: number): number => {
    let npv = 0
    for (let t = 0; t < cashFlows.length; t++) {
      if (cashFlows[t] !== 0) {
        npv += cashFlows[t] / Math.pow(1 + rate, t)
      }
    }
    return npv
  }
  let left = lo
  let right = hi
  let fLeft = evalNpv(left)
  for (let i = 0; i < 200; i++) {
    const mid = (left + right) / 2
    const fMid = evalNpv(mid)
    if (Math.abs(fMid) === 0 || right - left < 1e-15) {
      return (Math.pow(1 + mid, 12) - 1) * 100
    }
    if ((fLeft > 0 && fMid > 0) || (fLeft < 0 && fMid < 0)) {
      left = mid
      fLeft = fMid
    } else {
      right = mid
    }
  }
  return (Math.pow(1 + (left + right) / 2, 12) - 1) * 100
}

describe('financeMath', () => {
  describe('calculateCAGR', () => {
    it('should calculate CAGR correctly', () => {
      // 100 -> 200 in 1 year = 100%
      expect(calculateCAGR(100, 200, 1)).toBeCloseTo(100)
      // 100 -> 121 in 2 years = 10%
      expect(calculateCAGR(100, 121, 2)).toBeCloseTo(10)
      // 100 -> 50 in 1 year = -50%
      expect(calculateCAGR(100, 50, 1)).toBeCloseTo(-50)
    })

    it('should return 0 if start value or years is 0', () => {
      expect(calculateCAGR(0, 100, 1)).toBe(0)
      expect(calculateCAGR(100, 200, 0)).toBe(0)
    })
  })

  describe('calculateMaxDrawdown', () => {
    it('should calculate max drawdown correctly', () => {
      const history = [
        { totalValue: 100 },
        { totalValue: 120 }, // Peak
        { totalValue: 60 }, // Drawdown 50%
        { totalValue: 80 },
        { totalValue: 130 },
      ] as PortfolioState[]

      expect(calculateMaxDrawdown(history)).toBeCloseTo(50)
    })

    it('should return 0 for monotonic increase', () => {
      const history = [
        { totalValue: 100 },
        { totalValue: 110 },
        { totalValue: 120 },
      ] as PortfolioState[]
      expect(calculateMaxDrawdown(history)).toBe(0)
    })
  })

  describe('calculateSharpeRatio', () => {
    it('should calculate Sharpe Ratio correctly', () => {
      // Simple case: Constant return
      // 100 -> 110 (10%) -> 121 (10%)
      // Mean = 10%, StdDev = 0 -> Infinity technically, but function handles 0 variance
      const history = [
        { totalValue: 100 },
        { totalValue: 110 },
        { totalValue: 121 },
      ] as PortfolioState[]

      // In implementation: if stdDevMonthly === 0 return 0
      expect(calculateSharpeRatio(history)).toBe(0)

      const historyVolatile = [
        { totalValue: 100 },
        { totalValue: 110 }, // +10%
        { totalValue: 99 }, // -10%
      ] as PortfolioState[]
      // Returns: 0.1, -0.1. Avg = 0. StdDev > 0. Sharpe should be 0 (if RiskFree=0)
      expect(calculateSharpeRatio(historyVolatile)).toBeCloseTo(0)
    })
  })

  describe('calculateIRR', () => {
    it('should calculate IRR correctly for simple growth', () => {
      // Invest 100, wait 1 year (12 months), get 110. (10% growth)
      const irr = calculateIRR(100, 0, 12, 110, 12)
      expect(irr).toBeCloseTo(10)
    })

    it('should handle regular contributions', () => {
      // Invest 0 initial, contribute 10/mo for 12 mo (120 total), end with 120. IRR ~ 0
      // 11 contributions of 10 (Months 1..11) = 110 total invested.
      // Final Value = 110. Yields 0%.
      const irr = calculateIRR(0, 10, 1, 110, 12)
      expect(irr).toBeCloseTo(0, 1)
    })
  })

  describe('calculateRealValue', () => {
    it('should adjust for inflation', () => {
      // 100, 10% inflation, 1 year -> 100 / 1.1 = 90.909
      expect(calculateRealValue(100, 10, 1)).toBeCloseTo(90.909)
    })
  })

  describe('calculateMaxRecoveryTime', () => {
    it('should return correct months', () => {
      const history = [
        { totalValue: 100 }, // Peak
        { totalValue: 90 }, // 1
        { totalValue: 95 }, // 2
        { totalValue: 101 }, // Recovered
      ] as PortfolioState[]
      expect(calculateMaxRecoveryTime(history)).toBe(2)
    })

    it('should return 0 for empty history', () => {
      expect(calculateMaxRecoveryTime([])).toBe(0)
    })
  })

  describe('hardened edge-case guards', () => {
    it('calculateCAGR returns -100 for endVal <= 0 and 0 for startVal <= 0 or years <= 0', () => {
      expect(calculateCAGR(100, 0, 1)).toBe(-100)
      expect(calculateCAGR(100, -50, 2)).toBe(-100)
      expect(calculateCAGR(-100, 100, 1)).toBe(0)
      expect(calculateCAGR(100, 200, -1)).toBe(0)
      expect(Number.isFinite(calculateCAGR(0, 0, 0))).toBe(true)
    })

    it('calculateMaxDrawdown returns 0 for empty and all-zero history', () => {
      expect(calculateMaxDrawdown([])).toBe(0)
      const allZero = [{ totalValue: 0 }, { totalValue: 0 }, { totalValue: 0 }] as PortfolioState[]
      expect(calculateMaxDrawdown(allZero)).toBe(0)
    })

    it('calculateSharpeRatio handles bankruptcy 0->0 transitions and leading zeros without NaN', () => {
      const bankruptcyHistory = [
        { totalValue: 100 },
        { totalValue: 80 },
        { totalValue: 0 },
        { totalValue: 0 },
        { totalValue: 0 },
      ] as PortfolioState[]
      const sharpeBankrupt = calculateSharpeRatio(bankruptcyHistory)
      expect(Number.isFinite(sharpeBankrupt)).toBe(true)

      const leadingZeros = [
        { totalValue: 0 },
        { totalValue: 0 },
        { totalValue: 0 },
      ] as PortfolioState[]
      expect(calculateSharpeRatio(leadingZeros)).toBe(0)

      const singleValidAfterZeros = [
        { totalValue: 0 },
        { totalValue: 0 },
        { totalValue: 100 },
        { totalValue: 110 },
      ] as PortfolioState[]
      expect(calculateSharpeRatio(singleValidAfterZeros)).toBe(0)
    })

    it('calculateRealValue guards years <= 0 and annualInflation <= -100', () => {
      expect(calculateRealValue(1000, 3, 0)).toBe(1000)
      expect(calculateRealValue(1000, 3, -2)).toBe(1000)
      expect(Number.isFinite(calculateRealValue(1000, -100, 5))).toBe(true)
      expect(Number.isFinite(calculateRealValue(1000, -150, 5))).toBe(true)
    })

    it('calculateAnnualReturns guards zero/negative start values', () => {
      const history = [
        { date: '2020-01-01', totalValue: 0 },
        { date: '2020-12-01', totalValue: 100 },
        { date: '2021-12-01', totalValue: 120 },
      ] as PortfolioState[]
      const res = calculateAnnualReturns(history)
      expect(res[0].return).toBe(0)
      expect(res[1].return).toBeCloseTo(20)
    })

    it('calculateUlcerIndex returns 0 for empty or all-zero history', () => {
      expect(calculateUlcerIndex([])).toBe(0)
      const allZero = [{ totalValue: 0 }, { totalValue: 0 }] as PortfolioState[]
      expect(calculateUlcerIndex(allZero)).toBe(0)
    })
  })

  describe('calculateIRRFromCashFlows', () => {
    it('returns 0 (never NaN) for empty and single-element arrays', () => {
      expect(calculateIRRFromCashFlows([])).toBe(0)
      expect(calculateIRRFromCashFlows([-100])).toBe(0)
    })

    it('matches CAGR for 12 snapshots with +1%/mo growth (elapsedMonths = 11)', () => {
      const endVal = 100 * Math.pow(1.01, 11)
      const cashFlows = [-100, ...Array(10).fill(0), endVal]
      const irr = calculateIRRFromCashFlows(cashFlows)
      const cagr = calculateCAGR(100, endVal, 11 / 12)
      const expected = (Math.pow(1.01, 12) - 1) * 100

      expect(irr).toBeCloseTo(expected, 4)
      expect(Math.abs(irr - cagr)).toBeLessThanOrEqual(1e-6 * Math.max(1, Math.abs(cagr)))
      const { npv, scale } = evalNpvAndScale(cashFlows, irr)
      expect(Math.abs(npv)).toBeLessThanOrEqual(1e-9 * scale)
    })

    it('handles merged final-month deposit and terminal equity at t = N - 1', () => {
      const cashFlows = [0, ...Array(10).fill(-10), -10 + 110]
      expect(cashFlows).toHaveLength(12)
      const irr = calculateIRRFromCashFlows(cashFlows)
      expect(irr).toBeCloseTo(0, 6)
      const { npv, scale } = evalNpvAndScale(cashFlows, irr)
      expect(Math.abs(npv)).toBeLessThanOrEqual(1e-9 * scale)
    })

    it('solves positive interim inflows (leveraged living-expense withdrawals) to exact 10% annual IRR', () => {
      const cashFlows = new Array(25).fill(0)
      cashFlows[0] = -1000
      cashFlows[12] = 100
      cashFlows[24] = 100 + 1000
      const irr = calculateIRRFromCashFlows(cashFlows)
      expect(irr).toBeCloseTo(10, 6)
      const { npv, scale } = evalNpvAndScale(cashFlows, irr)
      expect(Math.abs(npv)).toBeLessThanOrEqual(1e-9 * scale)
    })

    it('solves zero initial capital with positive monthly DCA', () => {
      const cashFlows = [0, ...Array(11).fill(-100), 1200]
      const irr = calculateIRRFromCashFlows(cashFlows)
      expect(Number.isFinite(irr)).toBe(true)
      expect(irr).toBeGreaterThan(0)
      const { npv, scale } = evalNpvAndScale(cashFlows, irr)
      expect(Math.abs(npv)).toBeLessThanOrEqual(1e-9 * scale)
    })

    it('regression: initial capital 0 + yearly December DCA + terminal loss', () => {
      const cashFlows = new Array(36).fill(0)
      cashFlows[0] = 0
      cashFlows[11] = -1000
      cashFlows[23] = -1000
      cashFlows[35] = -1000 + 2400 // +1400

      const irr = calculateIRRFromCashFlows(cashFlows)
      const expectedRef = referenceBisectionAnnualIrr(cashFlows, -0.5, 1)

      expect(Number.isFinite(irr)).toBe(true)
      expect(irr).toBeLessThan(0)
      expect(Math.abs(irr - expectedRef)).toBeLessThanOrEqual(1e-7)
      const { npv, scale } = evalNpvAndScale(cashFlows, irr)
      expect(Math.abs(npv)).toBeLessThanOrEqual(1e-9 * scale)
    })

    it('returns -100 for all-negative and 0 for all-zero / all-positive cashflows', () => {
      expect(calculateIRRFromCashFlows([-100, -50, -25])).toBe(-100)
      expect(calculateIRRFromCashFlows([0, 0, 0])).toBe(0)
      expect(calculateIRRFromCashFlows([100, 50, 25])).toBe(0)
    })

    it('skips non-finite points on long-horizon extreme loss and converges accurately', () => {
      const cashFlows = [-1000, ...Array(299).fill(0), 0.01]
      expect(cashFlows).toHaveLength(301)
      const irr = calculateIRRFromCashFlows(cashFlows)
      expect(Number.isFinite(irr)).toBe(true)
      expect(irr).toBeLessThan(0)
      const { npv, scale } = evalNpvAndScale(cashFlows, irr)
      expect(Math.abs(npv)).toBeLessThanOrEqual(1e-9 * scale)
    })

    it('returns -100 for mixed-sign 62-month series with only negative finite NPVs', () => {
      const cashFlows = Array<number>(62).fill(-200)
      cashFlows[0] = -9700
      for (const t of [12, 24, 36, 48, 60]) {
        cashFlows[t] += 300 // +100 net
      }
      cashFlows[61] += 100 // -100 net

      expect(calculateIRRFromCashFlows(cashFlows)).toBe(-100)
    })

    it('returns 0 for mixed-sign negated 62-month series with only positive finite NPVs', () => {
      const cashFlows = Array<number>(62).fill(200)
      cashFlows[0] = 9700
      for (const t of [12, 24, 36, 48, 60]) {
        cashFlows[t] -= 300 // -100 net
      }
      cashFlows[61] -= 100 // +100 net

      expect(calculateIRRFromCashFlows(cashFlows)).toBe(0)
    })
  })
})
