import { describe, it, expect } from 'vitest'
import {
  calculateCAGR,
  calculateMaxDrawdown,
  calculateSharpeRatio,
  calculateWorstYearReturn,
  calculateVolatility,
  calculateDownsideVolatility,
  calculateIRR,
  calculateIRRFromCashFlows,
  calculateAnnualReturns,
  calculateRealValue,
  calculateMaxRecoveryTime,
  calculateUlcerIndex,
  computeDrawdownSeries,
  findFirstActiveNavIndex,
  RECOVERY_PEAK_REL_TOL,
  SHARPE_MIN_STD_DEV,
} from '../financeMath'
import { PortfolioState } from '../../types'

const makeState = (overrides: Partial<PortfolioState> = {}): PortfolioState => ({
  date: '2020-01-01',
  shares: { QQQ: 0, QLD: 0 },
  cashBalance: 0,
  debtBalance: 0,
  accruedInterest: 0,
  totalValue: 100,
  unitNav: 1,
  units: overrides.totalValue ?? 100,
  strategyMemory: {},
  ltv: 0,
  beta: 0,
  events: [],
  ...overrides,
})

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

      expect(calculateMaxDrawdown(history, 'totalValue')).toBeCloseTo(50)
    })

    it('should return 0 for monotonic increase', () => {
      const history = [
        { totalValue: 100 },
        { totalValue: 110 },
        { totalValue: 120 },
      ] as PortfolioState[]
      expect(calculateMaxDrawdown(history, 'totalValue')).toBe(0)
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
      expect(calculateSharpeRatio(history, 0, 'totalValue')).toBe(0)

      const historyVolatile = [
        { totalValue: 100 },
        { totalValue: 110 }, // +10%
        { totalValue: 99 }, // -10%
      ] as PortfolioState[]
      // Returns: 0.1, -0.1. Avg = 0. StdDev > 0. Sharpe should be 0 (if RiskFree=0)
      expect(calculateSharpeRatio(historyVolatile, 0, 'totalValue')).toBeCloseTo(0)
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
      expect(calculateMaxRecoveryTime(history, 'totalValue')).toBe(2)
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
      expect(calculateMaxDrawdown(allZero, 'totalValue')).toBe(0)
    })

    it('calculateSharpeRatio handles bankruptcy 0->0 transitions and leading zeros without NaN', () => {
      const bankruptcyHistory = [
        { totalValue: 100 },
        { totalValue: 80 },
        { totalValue: 0 },
        { totalValue: 0 },
        { totalValue: 0 },
      ] as PortfolioState[]
      const sharpeBankrupt = calculateSharpeRatio(bankruptcyHistory, 0, 'totalValue')
      expect(Number.isFinite(sharpeBankrupt)).toBe(true)

      const leadingZeros = [
        { totalValue: 0 },
        { totalValue: 0 },
        { totalValue: 0 },
      ] as PortfolioState[]
      expect(calculateSharpeRatio(leadingZeros, 0, 'totalValue')).toBe(0)

      const singleValidAfterZeros = [
        { totalValue: 0 },
        { totalValue: 0 },
        { totalValue: 100 },
        { totalValue: 110 },
      ] as PortfolioState[]
      expect(calculateSharpeRatio(singleValidAfterZeros, 0, 'totalValue')).toBe(0)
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
      const res = calculateAnnualReturns(history, 'totalValue')
      expect(res[0].return).toBe(0)
      expect(res[1].return).toBeCloseTo(20)
    })

    it('calculateUlcerIndex returns 0 for empty or all-zero history', () => {
      expect(calculateUlcerIndex([])).toBe(0)
      const allZero = [{ totalValue: 0 }, { totalValue: 0 }] as PortfolioState[]
      expect(calculateUlcerIndex(allZero, 'totalValue')).toBe(0)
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

  describe('TWR unitNav math primitives and tolerance guards', () => {
    it('exports expected tolerance constants', () => {
      expect(SHARPE_MIN_STD_DEV).toBe(1e-9)
      expect(RECOVERY_PEAK_REL_TOL).toBe(1e-12)
    })

    it('findFirstActiveNavIndex handles normal, Month-0 bankrupt, delayed DCA, and never-funded series', () => {
      expect(
        findFirstActiveNavIndex([
          makeState({ totalValue: 1000, unitNav: 1 }),
          makeState({ totalValue: 1100, unitNav: 1.1 }),
        ]),
      ).toBe(0)

      expect(
        findFirstActiveNavIndex([
          makeState({ totalValue: 0, unitNav: 0, units: 0 }),
          makeState({ totalValue: 0, unitNav: 0, units: 0 }),
        ]),
      ).toBe(0)

      expect(
        findFirstActiveNavIndex([
          makeState({ totalValue: 0, unitNav: 1, units: 0 }),
          makeState({ totalValue: 1e-6, unitNav: 1, units: 1e-6 }),
          makeState({ totalValue: 500, unitNav: 1, units: 500 }),
          makeState({ totalValue: 550, unitNav: 1.1, units: 500 }),
        ]),
      ).toBe(2)

      expect(
        findFirstActiveNavIndex([
          makeState({ totalValue: 0, unitNav: 1, units: 0 }),
          makeState({ totalValue: 0, unitNav: 1, units: 0 }),
          makeState({ totalValue: 0, unitNav: 1, units: 0 }),
        ]),
      ).toBe(-1)
    })

    it('calculateSharpeRatio enforces SHARPE_MIN_STD_DEV = 1e-9 on constant 4% yield with IEEE 754 jitter in both modes', () => {
      const monthlyRate = Math.pow(1.04, 1 / 12) - 1
      const navHistory: PortfolioState[] = []
      const eqHistory: PortfolioState[] = []
      let nav = 1
      let eq = 100000
      for (let i = 0; i < 24; i++) {
        if (i > 0) {
          const jitter = i % 2 === 0 ? 1e-15 : -1e-15
          nav = nav * (1 + monthlyRate + jitter)
          eq = eq * (1 + monthlyRate + jitter)
        }
        navHistory.push(makeState({ unitNav: nav, totalValue: eq, units: eq / nav }))
        eqHistory.push(makeState({ unitNav: 1, totalValue: eq, units: eq }))
      }

      expect(calculateSharpeRatio(navHistory, 4, 'unitNav')).toBe(0)
      expect(calculateSharpeRatio(navHistory, 0, 'unitNav')).toBe(0)
      expect(calculateSharpeRatio(eqHistory, 4, 'totalValue')).toBe(0)
      expect(calculateSharpeRatio(eqHistory, 0, 'totalValue')).toBe(0)
    })

    it('calculateSharpeRatio in unitNav mode skips dormant months, includes 1->0 bankruptcy, skips 0->0, and never falls back to totalValue', () => {
      // Dormant leading months (totalValue <= 1e-6) must be skipped
      const withDormant = [
        makeState({ totalValue: 0, unitNav: 1, units: 0 }),
        makeState({ totalValue: 1e-6, unitNav: 1.5, units: 1e-6 / 1.5 }), // skipped: prev.totalValue <= 1e-6
        makeState({ totalValue: 100, unitNav: 1.0, units: 100 }), // start active
        makeState({ totalValue: 110, unitNav: 1.1, units: 100 }), // +10%
        makeState({ totalValue: 99, unitNav: 0.99, units: 100 }), // -10%
      ]
      expect(calculateSharpeRatio(withDormant, 0, 'unitNav')).toBeCloseTo(0, 12)

      // Includes 1 -> 0 (-100%) bankruptcy transition and skips post-bankruptcy 0 -> 0
      const withBankruptcy = [
        makeState({ totalValue: 100, unitNav: 1.0, units: 100 }),
        makeState({ totalValue: 120, unitNav: 1.2, units: 100 }), // +20%
        makeState({ totalValue: 0, unitNav: 0, units: 0 }), // -100%
        makeState({ totalValue: 0, unitNav: 0, units: 0 }), // skipped
        makeState({ totalValue: 0, unitNav: 0, units: 0 }), // skipped
      ]
      // Sample returns: [0.2, -1.0] -> avg = -0.4, std = 0.6
      const expectedSharpe = (-0.4 * 12) / (0.6 * Math.sqrt(12))
      expect(calculateSharpeRatio(withBankruptcy, 0, 'unitNav')).toBeCloseTo(expectedSharpe, 10)

      // Must NOT silently fall back to totalValue when unitNav is NaN
      const nanNavHistory = [
        makeState({ totalValue: 100, unitNav: 1.0, units: 100 }),
        makeState({ totalValue: 120, unitNav: NaN, units: 0 }),
        makeState({ totalValue: 90, unitNav: 0.9, units: 100 }),
        makeState({ totalValue: 150, unitNav: 1.5, units: 100 }),
      ]
      // Only transition (2 -> 3) is valid (single return < 2) -> must return 0
      expect(calculateSharpeRatio(nanNavHistory, 0, 'unitNav')).toBe(0)
    })

    it('calculateMaxRecoveryTime enforces RECOVERY_PEAK_REL_TOL = 1e-12 without downward peak drift in both modes', () => {
      const values = [1.0, 0.5, 1.0 - 5e-13, 1.0 - 2e-12, 1.0]
      const navHist = values.map((v) => makeState({ unitNav: v, totalValue: v * 100, units: 100 }))
      const eqHist = values.map((v) => makeState({ unitNav: 1, totalValue: v * 1000 }))

      // Index 2 recovers (1 - 5e-13 >= 1 - 1e-12) so max recovery is 1, then index 3 drops below peak (1 month underwater)
      expect(calculateMaxRecoveryTime(navHist, 'unitNav')).toBe(1)
      expect(calculateMaxRecoveryTime(eqHist, 'totalValue')).toBe(1)

      // Drift proof: 1 - 1.2e-12 is BELOW 1.0 * (1 - 1e-12) but WOULD falsely pass if peak drifted down to 1 - 5e-13
      const driftProofVals = [1.0, 0.5, 1.0 - 5e-13, 1.0 - 1.2e-12, 1.0 - 1.2e-12, 1.0]
      const navDrift = driftProofVals.map((v) =>
        makeState({ unitNav: v, totalValue: v * 100, units: 100 }),
      )
      const eqDrift = driftProofVals.map((v) => makeState({ unitNav: 1, totalValue: v * 1000 }))
      expect(calculateMaxRecoveryTime(navDrift, 'unitNav')).toBe(2)
      expect(calculateMaxRecoveryTime(eqDrift, 'totalValue')).toBe(2)

      // Strictly below tolerance does NOT recover
      const unrecoveredVals = [1.0, 0.5, 1.0 - 1e-6]
      const navUnrec = unrecoveredVals.map((v) =>
        makeState({ unitNav: v, totalValue: v * 100, units: 100 }),
      )
      const eqUnrec = unrecoveredVals.map((v) => makeState({ unitNav: 1, totalValue: v * 1000 }))
      expect(calculateMaxRecoveryTime(navUnrec, 'unitNav')).toBe(2)
      expect(calculateMaxRecoveryTime(eqUnrec, 'totalValue')).toBe(2)
    })

    it('computes unitNav metrics for normal rising/falling series and defaults basis to unitNav', () => {
      const history = [
        makeState({ date: '2020-01-01', totalValue: 1000, unitNav: 1.0, units: 1000 }),
        makeState({ date: '2020-12-01', totalValue: 5000, unitNav: 1.2, units: 5000 / 1.2 }),
        makeState({ date: '2021-06-01', totalValue: 6000, unitNav: 0.9, units: 6000 / 0.9 }),
        makeState({ date: '2021-12-01', totalValue: 8000, unitNav: 1.2, units: 8000 / 1.2 }),
      ]

      expect(calculateMaxDrawdown(history)).toBeCloseTo(25, 10) // (1.2 - 0.9) / 1.2
      expect(computeDrawdownSeries(history)).toEqual([0, 0, expect.closeTo(-25, 10), 0])
      expect(calculateMaxRecoveryTime(history)).toBe(1)
      expect(calculateUlcerIndex(history)).toBeCloseTo(Math.sqrt((25 * 25) / 4), 10)
      const annual = calculateAnnualReturns(history)
      expect(annual).toHaveLength(2)
      expect(annual[0]).toEqual({ year: '2020', return: expect.closeTo(20, 10) })
      expect(annual[1]).toEqual({ year: '2021', return: expect.closeTo(0, 10) })
    })

    it('computes unitNav metrics for Month-0 bankruptcy [0, 0, 0] with baseline 1.0', () => {
      const history = [
        makeState({ date: '2020-01-01', totalValue: 0, unitNav: 0, units: 0 }),
        makeState({ date: '2020-12-01', totalValue: 0, unitNav: 0, units: 0 }),
        makeState({ date: '2021-12-01', totalValue: 0, unitNav: 0, units: 0 }),
      ]

      expect(calculateMaxDrawdown(history)).toBe(100)
      expect(calculateUlcerIndex(history)).toBe(100)
      expect(calculateMaxRecoveryTime(history)).toBe(2)
      expect(computeDrawdownSeries(history)).toEqual([-100, -100, -100])
      const annual = calculateAnnualReturns(history)
      expect(annual[0]).toEqual({ year: '2020', return: -100 })
      expect(annual[1]).toEqual({ year: '2021', return: 0 })
    })

    it('computes unitNav metrics for delayed funding and Month-1 bankruptcy after zero initial capital', () => {
      // Delayed funding [1, 1, 0.8, 1.0] where first 2 months are empty
      const delayed = [
        makeState({ date: '2020-01-01', totalValue: 0, unitNav: 1, units: 0 }),
        makeState({ date: '2020-02-01', totalValue: 0, unitNav: 1, units: 0 }),
        makeState({ date: '2020-03-01', totalValue: 800, unitNav: 0.8, units: 1000 }),
        makeState({ date: '2020-04-01', totalValue: 1000, unitNav: 1.0, units: 1000 }),
      ]
      expect(calculateMaxDrawdown(delayed)).toBeCloseTo(20, 10)
      // Ulcer averages over active slice [2..3] only (2 months), not 4
      expect(calculateUlcerIndex(delayed)).toBeCloseTo(Math.sqrt((20 * 20 + 0) / 2), 10)
      expect(computeDrawdownSeries(delayed)).toEqual([0, 0, expect.closeTo(-20, 10), 0])
      expect(calculateMaxRecoveryTime(delayed)).toBe(1)

      // initialCapital = 0 + Month-1 bankruptcy [1, 0, 0]
      const delayedBankrupt = [
        makeState({ date: '2020-01-01', totalValue: 0, unitNav: 1, units: 0 }),
        makeState({ date: '2020-02-01', totalValue: 0, unitNav: 0, units: 0 }),
        makeState({ date: '2020-03-01', totalValue: 0, unitNav: 0, units: 0 }),
      ]
      expect(calculateMaxDrawdown(delayedBankrupt)).toBe(100)
      expect(calculateUlcerIndex(delayedBankrupt)).toBe(100)
      expect(calculateMaxRecoveryTime(delayedBankrupt)).toBe(2)
      expect(computeDrawdownSeries(delayedBankrupt)).toEqual([0, -100, -100])
      expect(calculateAnnualReturns(delayedBankrupt)).toEqual([{ year: '2020', return: -100 }])
    })

    it('returns 0 across all unitNav metrics for never-funded series [1, 1, 1] and empty history', () => {
      expect(computeDrawdownSeries([])).toEqual([])
      const neverFunded = [
        makeState({ date: '2020-01-01', totalValue: 0, unitNav: 1, units: 0 }),
        makeState({ date: '2020-02-01', totalValue: 0, unitNav: 1, units: 0 }),
        makeState({ date: '2020-03-01', totalValue: 0, unitNav: 1, units: 0 }),
      ]
      expect(calculateMaxDrawdown(neverFunded)).toBe(0)
      expect(calculateUlcerIndex(neverFunded)).toBe(0)
      expect(calculateMaxRecoveryTime(neverFunded)).toBe(0)
      expect(calculateSharpeRatio(neverFunded)).toBe(0)
      expect(computeDrawdownSeries(neverFunded)).toEqual([0, 0, 0])
      expect(calculateAnnualReturns(neverFunded)).toEqual([{ year: '2020', return: 0 }])
    })

    it('does not silently fall back to totalValue in computeDrawdownSeries when unitNav is NaN', () => {
      const hist = [
        makeState({ date: '2020-01-01', totalValue: 1000, unitNav: 1.0, units: 1000 }),
        makeState({ date: '2020-02-01', totalValue: 500, unitNav: NaN, units: 0 }),
        makeState({ date: '2020-03-01', totalValue: 1000, unitNav: 0.8, units: 1250 }),
      ]
      expect(computeDrawdownSeries(hist)).toEqual([0, 0, expect.closeTo(-20, 10)])
    })
  })
})

describe('annualized volatility', () => {
  // Monthly returns +10%, -10%, +10%, -10%: mean 0, every deviation 10%
  const alternating = [1, 1.1, 0.99, 1.089, 0.9801].map((unitNav) => makeState({ unitNav }))

  it('scales the monthly standard deviation to one year', () => {
    expect(calculateVolatility(alternating)).toBeCloseTo(10 * Math.sqrt(12), 10)
  })

  it('counts only below-average months as downside, over all months', () => {
    expect(calculateDownsideVolatility(alternating)).toBeCloseTo(
      (10 * Math.sqrt(12)) / Math.SQRT2,
      10,
    )
  })

  it('separates rare crashes from rare jumps with the same volatility', () => {
    const toHistory = (returns: number[]) => {
      let nav = 1
      return [
        makeState({ unitNav: nav }),
        ...returns.map((r) => makeState({ unitNav: (nav *= 1 + r) })),
      ]
    }
    const crash = toHistory([0.02, 0.02, 0.02, -0.2])
    const jump = toHistory([-0.02, -0.02, -0.02, 0.2])

    expect(calculateVolatility(crash)).toBeCloseTo(calculateVolatility(jump), 10)
    expect(calculateDownsideVolatility(crash)).toBeGreaterThan(calculateDownsideVolatility(jump))
  })

  it('is the volatility behind the Sharpe Ratio', () => {
    const history = [1, 1.05, 1.02, 1.1, 1.08].map((unitNav) => makeState({ unitNav }))
    const returns = [0.05, 1.02 / 1.05 - 1, 1.1 / 1.02 - 1, 1.08 / 1.1 - 1]
    const annualReturn = (returns.reduce((a, b) => a + b, 0) / returns.length) * 1200

    expect(annualReturn / calculateVolatility(history)).toBeCloseTo(
      calculateSharpeRatio(history),
      10,
    )
  })

  it('ignores deposits and months before the first deposit', () => {
    const funded = [
      makeState({ totalValue: 0, unitNav: 1 }),
      makeState({ totalValue: 100, unitNav: 1 }),
      makeState({ totalValue: 500, unitNav: 1 }),
      makeState({ totalValue: 900, unitNav: 1 }),
    ]
    expect(calculateVolatility(funded)).toBe(0)
    expect(calculateDownsideVolatility(funded)).toBe(0)
  })

  it('returns 0 when there are too few months', () => {
    expect(calculateVolatility([])).toBe(0)
    expect(calculateVolatility(alternating.slice(0, 2))).toBe(0)
    expect(calculateDownsideVolatility(alternating.slice(0, 2))).toBe(0)
  })
})

describe('Sharpe Ratio risk-free rate', () => {
  // Average monthly return `average`, every month 1 point above or below it
  const historyAround = (average: number) => {
    let unitNav = 1
    const steps = [0.01, -0.01, 0.01, -0.01]
    return [
      makeState({ unitNav }),
      ...steps.map((step) => makeState({ unitNav: (unitNav *= 1 + average + step) })),
    ]
  }

  it('is 0 for a portfolio that earns exactly the cash yield', () => {
    const monthlyYield = Math.pow(1.06, 1 / 12) - 1
    expect(calculateSharpeRatio(historyAround(monthlyYield), 6)).toBeCloseTo(0, 10)
  })

  it('compares monthly returns with the monthly cash yield', () => {
    const monthlyYield = Math.pow(1.04, 1 / 12) - 1
    const expected = ((0.02 - monthlyYield) / 0.01) * Math.sqrt(12)
    expect(calculateSharpeRatio(historyAround(0.02), 4)).toBeCloseTo(expected, 10)
  })
})

describe('calculateWorstYearReturn', () => {
  const historyOf = (points: [string, number, number?][]) =>
    points.map(([date, unitNav, totalValue = 1000]) => makeState({ date, unitNav, totalValue }))

  it('is the smallest gain when every year gained', () => {
    const history = historyOf([
      ['2020-01-01', 1],
      ['2020-12-01', 1.2],
      ['2021-12-01', 1.26],
      ['2022-12-01', 1.512],
    ])
    expect(calculateWorstYearReturn(history)).toBeCloseTo(5, 10)
  })

  it('is the largest loss when a year lost', () => {
    const history = historyOf([
      ['2020-01-01', 1],
      ['2020-12-01', 1.2],
      ['2021-12-01', 0.9],
    ])
    expect(calculateWorstYearReturn(history)).toBeCloseTo(-25, 10)
  })

  it('ignores a starting year that has only its opening month', () => {
    const history = historyOf([
      ['2020-12-01', 1],
      ['2021-12-01', 1.1],
      ['2022-12-01', 1.21],
    ])
    expect(calculateWorstYearReturn(history)).toBeCloseTo(10, 10)
  })

  it('ignores years before the first deposit', () => {
    const history = historyOf([
      ['2019-12-01', 1, 0],
      ['2020-06-01', 1, 0],
      ['2021-01-01', 1],
      ['2021-12-01', 1.3],
    ])
    expect(calculateWorstYearReturn(history)).toBeCloseTo(30, 10)
  })

  it('is -100 after a wipeout, even in an opening December', () => {
    expect(
      calculateWorstYearReturn(
        historyOf([
          ['2020-12-01', 0, 0],
          ['2021-12-01', 0],
        ]),
      ),
    ).toBe(-100)
  })

  it('is 0 without any elapsed month or money', () => {
    expect(calculateWorstYearReturn([])).toBe(0)
    expect(calculateWorstYearReturn(historyOf([['2020-12-01', 1]]))).toBe(0)
    expect(
      calculateWorstYearReturn(
        historyOf([
          ['2020-12-01', 1, 0],
          ['2021-12-01', 1, 0],
        ]),
      ),
    ).toBe(0)
  })
})
