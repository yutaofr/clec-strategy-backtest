import { describe, expect, it } from 'vitest'
import { addDays } from '../calendar'
import { buildLadder, FUNDS, IndexDay, LadderState, roundToTick, summarizeIndex } from '../ladder'

const SATURDAY = new Date('2026-12-26T12:00:00Z')

const history = (): IndexDay[] => {
  const days: IndexDay[] = []
  for (let date = '2023-12-01'; date < '2026-10-06'; date = addDays(date, 1)) {
    days.push({ date, close: 20000, low: 19900 })
  }
  days.push(
    { date: '2026-10-06', close: 31224.470703, low: 31000 },
    { date: '2026-11-20', close: 25028.980469, low: 24910.480469 },
    { date: '2026-12-22', close: 27528.259766, low: 27290.380859 },
    { date: '2026-12-23', close: 27865.039063, low: 27413.820313 },
    { date: '2026-12-24', close: 28003.509766, low: 27938.339844 },
  )
  return days
}

const closesOf = (market: string, known: Record<string, number>): Record<string, number> =>
  Object.fromEntries(
    FUNDS.filter((fund) => fund.market === market).map(({ code }) => [code, known[code] ?? 2]),
  )

const state = (): LadderState => ({
  index: summarizeIndex(history()),
  us: { date: '2026-12-24', closes: { QQQ: 680.84, QLD: 77.81 } },
  cn: { date: '2026-12-25', closes: closesOf('cn', { '513100': 2.249 }) },
  tw: { date: '2026-12-24', closes: { '00662': 23.68, '009800': 12.82, '00670L': 169.9 } },
})

const pricesAt = (result: ReturnType<typeof buildLadder>, percent: number) => {
  if (!result) throw new Error('No result')
  const level = result.levels.findIndex((item) => item.percent === percent)
  const funds = Object.values(result.markets).flatMap((market) => market.funds)
  return Object.fromEntries(funds.map((fund) => [fund.code, fund.prices[level]]))
}

describe('summarizeIndex', () => {
  it('finds the highest close and the lows after it', () => {
    expect(summarizeIndex(history())).toMatchObject({
      date: '2026-12-24',
      peak: 31224.470703,
      peakDate: '2026-10-06',
      lowestClose: 25028.980469,
      lowestLow: 24910.480469,
      lowestLowDate: '2026-11-20',
    })
  })

  it('ignores a higher close more than 36 months old', () => {
    const days = history()
    days[0].close = 99999 // 2023-12-01
    expect(summarizeIndex(days).peakDate).toBe('2026-10-06')
  })

  it('refuses a history shorter than 36 months', () => {
    expect(() => summarizeIndex(history().slice(300))).toThrow('36 months')
  })
})

describe('buildLadder', () => {
  it('gives the drawdown and which levels were reached', () => {
    const result = buildLadder(state(), SATURDAY)
    expect(result).toMatchObject({
      drawdown: 0.1032,
      deepestClose: 0.1984,
      deepestIntraday: 0.2022,
      next: 22,
    })
    expect(result?.levels.map((level) => level.hit)).toEqual([
      'close',
      'close',
      'close',
      'close',
      'close',
      'intraday',
      null,
      null,
      null,
      null,
    ])
  })

  it('converts each level into reference prices', () => {
    expect(pricesAt(buildLadder(state(), SATURDAY), 22)).toMatchObject({
      QQQ: 592.14,
      QLD: 57.54,
      '513100': 1.956,
      '00662': 20.7,
      '009800': 11.21,
      '00670L': 127.1,
    })
  })

  it('marks mainland prices below the next daily limit', () => {
    const fund = buildLadder(state(), SATURDAY)?.markets.cn.funds.find((f) => f.code === '513100')
    // The limit is 2.024: the 18% level (2.056) is allowed, the 20% level (2.006) is not
    expect(fund?.belowLimit?.slice(4, 6)).toEqual([false, true])
  })

  it('starts over after a new high', () => {
    const next = state()
    next.index = summarizeIndex([...history(), { date: '2026-12-26', close: 32000, low: 31000 }])
    const result = buildLadder(next, SATURDAY)
    expect(result?.drawdown).toBe(0)
    expect(result?.next).toBe(10)
  })

  it('never exposes index levels or market prices', () => {
    const text = JSON.stringify(buildLadder(state(), SATURDAY))
    for (const secret of ['31224', '28003', '27865', '680.84', '77.81', '2.249', '169.9']) {
      expect(text).not.toContain(secret)
    }
  })
})

describe('freshness', () => {
  it('keeps prices through weekends and holidays', () => {
    const result = buildLadder(state(), SATURDAY)
    expect(Object.values(result?.markets ?? {}).every((market) => market.fresh)).toBe(true)
  })

  it('hides only the market that missed its close', () => {
    // Monday 28 December: Taiwan closed 13:30, one hour ago
    const result = buildLadder(state(), new Date('2026-12-28T06:31:00Z'))
    expect(result?.markets.tw).toMatchObject({ fresh: false, funds: [] })
    expect(result?.markets.cn.fresh).toBe(true)
    expect(result?.markets.us.fresh).toBe(true)
  })

  it('gives nothing when the index itself is out of date', () => {
    expect(buildLadder(state(), new Date('2026-12-28T22:01:00Z'))).toBeNull()
    expect(buildLadder({}, SATURDAY)).toBeNull()
  })
})

describe('roundToTick', () => {
  it('uses the price steps of each exchange', () => {
    expect(roundToTick('us', 57.5361)).toBe(57.54)
    expect(roundToTick('cn', 1.95598)).toBe(1.956)
    expect(roundToTick('tw', 20.6968)).toBe(20.7)
    expect(roundToTick('tw', 172.786)).toBe(172.8)
  })
})
