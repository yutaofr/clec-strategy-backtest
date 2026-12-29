import { describe, expect, it, vi } from 'vitest'
import { MARKET_DATA } from '../../constants'
import { AssetConfig } from '../../types'
import { FIELDS_PER_MONTH, buildReturnFactors } from '../monteCarlo/sampler'
import { runMonteCarlo, takePercentiles } from '../monteCarlo/runner'
import { startMonteCarlo } from '../monteCarlo/client'
import { MonteCarloPlan, MonteCarloRequest, MonteCarloWorkerMessage } from '../monteCarlo/types'

const factors = buildReturnFactors(MARKET_DATA)

const config: AssetConfig = {
  initialCapital: 100_000,
  contributionAmount: 1000,
  contributionIntervalMonths: 1,
  yearlyContributionMonth: 12,
  qqqWeight: 50,
  qldWeight: 40,
  contributionQqqWeight: 100,
  contributionQldWeight: 0,
  cashYieldAnnual: 2,
  leverage: {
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
  },
}

const planOf = (overrides: Partial<AssetConfig> = {}, name = 'Plan'): MonteCarloPlan => ({
  name,
  color: '#2563eb',
  strategyType: 'NO_REBALANCE',
  config: { ...config, ...overrides },
})

const withoutInterest = (plan: MonteCarloPlan): MonteCarloPlan => ({
  ...plan,
  config: {
    ...plan.config,
    cashYieldAnnual: 0,
    leverage: { ...plan.config.leverage, interestRate: 0 },
  },
})

const requestOf = (plans: MonteCarloPlan[], seed = 1): MonteCarloRequest => ({
  plans,
  years: 10,
  paths: 500,
  seed,
})

describe('takePercentiles', () => {
  it('interpolates between sorted values', () => {
    const values = Float64Array.from({ length: 101 }, (_, i) => 100 - i)
    expect(takePercentiles(values)).toEqual({ p5: 5, p25: 25, p50: 50, p75: 75, p95: 95 })
    expect(takePercentiles(Float64Array.from([10, 20])).p50).toBe(15)
  })
})

describe('runMonteCarlo', () => {
  it('repeats exactly for the same seed and changes for another', () => {
    const first = runMonteCarlo(requestOf([planOf()]), factors)
    expect(runMonteCarlo(requestOf([planOf()]), factors)).toEqual(first)
    expect(runMonteCarlo(requestOf([planOf()], 2), factors)).not.toEqual(first)
  })

  it('gives a plan the same result whichever plans run beside it', () => {
    const [alone] = runMonteCarlo(requestOf([planOf()]), factors)
    const together = runMonteCarlo(
      requestOf([planOf({ qldWeight: 0 }, 'Other'), planOf()]),
      factors,
    )
    expect(together[1]).toEqual(alone)
  })

  it('reports ordered yearly percentiles and the money put in', () => {
    const [summary] = runMonteCarlo(requestOf([planOf()]), factors)
    expect(summary.yearly).toHaveLength(10)
    expect(summary.yearly[0].invested).toBe(100_000 + 11 * 1000)
    expect(summary.yearly[9].invested).toBe(100_000 + 119 * 1000)
    for (const { p5, p25, p50, p75, p95 } of summary.yearly) {
      expect([p5, p25, p50, p75, p95]).toEqual([p5, p25, p50, p75, p95].sort((a, b) => a - b))
    }
    expect(summary.finalBalance.p50).toBe(summary.yearly[9].p50)
  })

  it('does not call money returned in full a loss', () => {
    const cashOnly = {
      qqqWeight: 0,
      qldWeight: 0,
      contributionQqqWeight: 0,
      contributionAmount: 0.1,
      cashYieldAnnual: 0,
    }
    const [summary] = runMonteCarlo(requestOf([planOf(cashOnly)]), factors)
    expect(summary.lossProbability).toBe(0)
    expect(summary.ruinProbability).toBe(0)
    expect(summary.maxDrawdown.p95).toBe(0)
  })

  it('counts every ruined path', () => {
    const [summary] = runMonteCarlo(
      requestOf([planOf({ contributionAmount: 0, withdrawalAmount: 50_000 })]),
      factors,
    )
    expect(summary.ruinProbability).toBe(1)
    expect(summary.finalBalance).toEqual({ p5: 0, p25: 0, p50: 0, p75: 0, p95: 0 })
    expect(summary.maxDrawdown.p5).toBe(100)
  })

  it('does not count a loan that triggers liquidation as money received', () => {
    const borrow = (withdrawValue: number) =>
      planOf({
        contributionAmount: 0,
        leverage: {
          ...config.leverage,
          enabled: true,
          maxLtv: 50,
          withdrawType: 'FIXED',
          withdrawValue,
        },
      })
    const tooMuch = config.initialCapital * 1.2
    const [summary] = runMonteCarlo(requestOf([borrow(tooMuch)]), factors)
    expect(summary.ruinProbability).toBe(1)
    expect(summary.lossProbability).toBe(1)

    // A loan the account survives does count
    const flat = new Float64Array(120 * FIELDS_PER_MONTH).fill(1)
    const [kept] = runMonteCarlo(
      requestOf([borrow(config.initialCapital * 0.01)].map(withoutInterest)),
      flat,
    )
    expect(kept.ruinProbability).toBe(0)
    expect(kept.lossProbability).toBe(0)
  })

  it('says when and why plans are ruined', () => {
    const borrowing = {
      leverage: { ...config.leverage, enabled: true, withdrawValue: 8, maxLtv: 60 },
    }
    const [borrower, spender, saver] = runMonteCarlo(
      requestOf([
        planOf(borrowing),
        planOf({ contributionAmount: 0, withdrawalAmount: 2000 }),
        planOf(),
      ]),
      factors,
    )

    for (const { ruin, ruinProbability } of [borrower, spender]) {
      if (!ruin) throw new Error('expected ruined paths')
      const { p25, p50, p75 } = ruin.years
      expect(p25).toBeGreaterThanOrEqual(1)
      expect(p50).toBeGreaterThanOrEqual(p25)
      expect(p75).toBeGreaterThanOrEqual(p50)
      expect(p75).toBeLessThanOrEqual(10)
      expect(ruin.count / 500).toBe(ruinProbability)
      expect(ruin.cumulativeByYear).toHaveLength(10)
      expect(ruin.cumulativeByYear[9]).toBe(ruinProbability)
      expect(ruin.cumulativeByYear[p50 - 1] * 500).toBeGreaterThanOrEqual(ruin.count / 2)
      expect(ruin.reasons.reduce((sum, { share }) => sum + share, 0)).toBeCloseTo(1, 12)
    }
    expect(borrower.ruin?.reasons).toEqual([{ reason: 'LTV_EXCEEDED', share: 1 }])
    expect(spender.ruin?.reasons).toEqual([{ reason: 'ASSETS_DEPLETED', share: 1 }])
    expect(saver.ruin).toBeNull()
  })

  it('places a first-month ruin in year 1', () => {
    const leverage = { ...config.leverage, enabled: true, withdrawValue: 80, maxLtv: 50 }
    const [{ ruin }] = runMonteCarlo(requestOf([planOf({ leverage })]), factors)
    expect(ruin?.years).toEqual({ p25: 1, p50: 1, p75: 1 })
    expect(ruin?.cumulativeByYear[0]).toBe(1)
  })

  it('reports progress up to the last path', () => {
    const onProgress = vi.fn()
    runMonteCarlo(requestOf([planOf()]), factors, onProgress)
    expect(onProgress.mock.calls).toEqual([
      [250, 500],
      [500, 500],
    ])
  })

  it('fails loudly instead of returning invalid numbers', () => {
    expect(() => runMonteCarlo(requestOf([planOf({ initialCapital: NaN })]), factors)).toThrow(
      'Invalid simulation result',
    )
    expect(() => runMonteCarlo(requestOf([planOf()]), new Float64Array(0))).toThrow(
      'No market history',
    )
  })
})

describe('startMonteCarlo', () => {
  const setup = () => {
    const worker = { postMessage: vi.fn(), terminate: vi.fn() } as unknown as Worker
    const handlers = {
      onProgress: vi.fn(),
      onResult: vi.fn(),
      onLimit: vi.fn(),
      onDone: vi.fn(),
      onError: vi.fn(),
    }
    const request = requestOf([planOf()])
    const cancel = startMonteCarlo(request, handlers, () => worker)
    const send = (data: MonteCarloWorkerMessage): void =>
      worker.onmessage?.({ data } as MessageEvent)
    return { worker, handlers, request, cancel, send }
  }

  it('sends the request, relays progress, and stops the worker once the limits are in', () => {
    const { worker, handlers, request, send } = setup()
    expect(worker.postMessage).toHaveBeenCalledWith(request)
    send({ type: 'progress', done: 1, total: 4 })
    expect(handlers.onProgress).toHaveBeenCalledWith(0.25)
    send({ type: 'result', summaries: [] })
    expect(handlers.onResult).toHaveBeenCalledWith([])
    expect(worker.terminate).not.toHaveBeenCalled()
    send({ type: 'limit', planIndex: 1, limit: null })
    expect(handlers.onLimit).toHaveBeenCalledWith(1, null)
    send({ type: 'done' })
    expect(handlers.onDone).toHaveBeenCalledOnce()
    expect(worker.terminate).toHaveBeenCalledOnce()
  })

  it('keeps the result when only the limits fail', () => {
    const { worker, handlers, send } = setup()
    send({ type: 'result', summaries: [] })
    worker.onerror?.({ message: 'boom' } as ErrorEvent)
    expect(handlers.onDone).toHaveBeenCalledOnce()
    expect(handlers.onError).not.toHaveBeenCalled()
  })

  it('stays silent after being cancelled', () => {
    const { worker, handlers, cancel, send } = setup()
    cancel()
    expect(worker.terminate).toHaveBeenCalled()
    send({ type: 'result', summaries: [] })
    worker.onerror?.({ message: 'late' } as ErrorEvent)
    expect(handlers.onResult).not.toHaveBeenCalled()
    expect(handlers.onError).not.toHaveBeenCalled()
  })

  it('reports a worker crash, a simulation error and a blocked worker', () => {
    const crashed = setup()
    crashed.worker.onerror?.({ message: 'boom' } as ErrorEvent)
    expect(crashed.handlers.onError).toHaveBeenCalledWith('boom')

    const failed = setup()
    failed.send({ type: 'error', message: 'bad input' })
    expect(failed.handlers.onError).toHaveBeenCalledWith('bad input')

    const onError = vi.fn()
    startMonteCarlo(
      requestOf([planOf()]),
      {
        onProgress: vi.fn(),
        onResult: vi.fn(),
        onLimit: vi.fn(),
        onDone: vi.fn(),
        onError,
      },
      () => {
        throw new Error('blocked')
      },
    )
    expect(onError).toHaveBeenCalledWith('blocked')
  })
})
