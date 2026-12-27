import { describe, expect, it } from 'vitest'
import { addDays } from '../calendar'
import { buildLadder, FUNDS } from '../ladder'
import { pendingMarkets, refreshLadder } from '../refresh'
import {
  confirmCloses,
  parseSinaMainland,
  parseTencent,
  parseTwseDaily,
  parseTwseLive,
  parseYahoo,
  type FetchText,
} from '../sources'

const NOW = new Date('2026-12-26T12:00:00Z')

const yahooText = (days: [string, number | null, number | null][]): string =>
  JSON.stringify({
    chart: {
      result: [
        {
          meta: { gmtoffset: 28800 },
          timestamp: days.map(([date]) => Date.parse(`${date}T01:00:00Z`) / 1000),
          indicators: {
            quote: [{ close: days.map((day) => day[1]), low: days.map((day) => day[2]) }],
          },
        },
      ],
    },
  })

const tencentLine = (symbol: string, price: number, time: string): string => {
  const fields = Array<string>(40).fill('')
  fields[3] = String(price)
  fields[30] = time
  return `v_${symbol}="${fields.join('~')}";`
}

const indexHistory = (): [string, number, number][] => {
  const days: [string, number, number][] = []
  for (let date = '2023-12-15'; date <= '2026-12-24'; date = addDays(date, 1)) {
    days.push([date, date === '2026-10-06' ? 31224.47 : 28003.51, 27000])
  }
  return days
}

/** Answers like the real sources, all agreeing on 28003.51 for the index and 2 for every fund. */
const answers = (change: (url: string, text: string) => string = (_, text) => text): FetchText => {
  return async (url) => {
    const reply = (): string => {
      if (url.includes('NDX?')) return yahooText(indexHistory())
      if (url.includes('yahoo')) return yahooText([['2026-12-24', 2, 2]])
      if (url.includes('qt.gtimg.cn')) {
        return url
          .split('q=')[1]
          .split(',')
          .map((symbol) =>
            symbol.startsWith('us')
              ? tencentLine(symbol, symbol === 'usNDX' ? 28003.51 : 2, '2026-12-24 13:00:01')
              : tencentLine(symbol, 2, '20261225161500'),
          )
          .join('\n')
      }
      if (url.includes('sinajs')) {
        return url
          .split('list=')[1]
          .split(',')
          .map((symbol) => {
            const fields = Array<string>(33).fill('0')
            fields[3] = '2'
            fields[30] = '2026-12-25'
            return `var hq_str_${symbol}="${fields.join(',')}";`
          })
          .join('\n')
      }
      if (url.includes('STOCK_DAY')) {
        return JSON.stringify({
          data: [['115/12/24', '1', '1', '2', '2', '2', '2.00', '0', '1', '']],
        })
      }
      return JSON.stringify({
        msgArray: ['00662', '009800', '00670L'].map((c) => ({ c, d: '20261224', z: '2.0000' })),
      })
    }
    return change(url, reply())
  }
}

describe('reading each source', () => {
  it('reads Yahoo and skips days without a price', () => {
    const text = yahooText([
      ['2026-12-23', null, null],
      ['2026-12-24', 23.68, 23.56],
    ])
    expect(parseYahoo(text)).toEqual([{ date: '2026-12-24', close: 23.68, low: 23.56 }])
  })

  it('reads Tencent for both date formats and ignores other days', () => {
    const text = [
      tencentLine('sh513100', 2.249, '20261225161500'),
      tencentLine('sz159941', 1.676, '20261224161500'),
    ].join('\n')
    expect(parseTencent(text, '2026-12-25').closes).toEqual({ '513100': 2.249 })
    expect(
      parseTencent(tencentLine('usQQQ', 680.84, '2026-12-24 13:00:01'), '2026-12-24').closes,
    ).toEqual({ QQQ: 680.84 })
  })

  it('reads Sina’s mainland quotes', () => {
    const text =
      'var hq_str_sh513100="纳指ETF国泰,2.252,2.239,2.249,2.262,2.229,2.249,2.250,237519680,532335920.000,449800,2.249,201800,2.248,264100,2.247,39200,2.246,226400,2.245,1471200,2.250,1282900,2.251,633100,2.252,552700,2.253,783300,2.254,2026-12-25,15:34:58,00,D|360400|810539.60";'
    expect(parseSinaMainland(text, '2026-12-25').closes).toEqual({ '513100': 2.249 })
  })

  it('reads the Taiwan exchange’s own two services', () => {
    const daily = JSON.stringify({
      data: [
        [
          '115/12/24',
          '376,657',
          '63,672,022',
          '168.30',
          '170.00',
          '168.20',
          '1,169.90',
          '+6.30',
          '595',
          '',
        ],
      ],
    })
    expect(parseTwseDaily(daily, '2026-12-24')).toBe(1169.9)
    expect(parseTwseDaily(daily, '2026-12-23')).toBeNull()
    expect(parseTwseDaily(JSON.stringify({ stat: 'no data' }), '2026-12-24')).toBeNull()

    const live = JSON.stringify({
      msgArray: [
        { c: '00670L', d: '20261224', z: '169.9000' },
        { c: '00662', d: '20261224', z: '-' },
      ],
    })
    expect(parseTwseLive(live, '2026-12-24').closes).toEqual({ '00670L': 169.9 })
  })
})

describe('confirmCloses', () => {
  const source = (price?: number) => ({
    date: '2026-12-21',
    closes: price === undefined ? {} : { '513100': price },
  })

  it('needs two sources that agree', () => {
    expect(confirmCloses(['513100'], [source(2.216), source(2.216)])).toEqual({ '513100': 2.216 })
    expect(confirmCloses(['513100'], [source(2.216), source()])).toEqual({})
  })

  it('leaves out the wrong price Yahoo gave on 21 December 2026', () => {
    expect(confirmCloses(['513100'], [source(1.8633), source(2.216)])).toEqual({})
    expect(confirmCloses(['513100'], [source(1.8633), source(2.216), source(2.216)])).toEqual({
      '513100': 2.216,
    })
  })
})

describe('refreshLadder', () => {
  it('fills every market from nothing', async () => {
    const { state, problems } = await refreshLadder({}, NOW, answers())
    expect(problems).toEqual([])
    expect(pendingMarkets(state, NOW)).toEqual([])
    const ladder = buildLadder(state, NOW)
    expect(ladder?.peakDate).toBe('2026-10-06')
    expect(Object.values(ladder?.markets ?? {}).flatMap((market) => market.funds)).toHaveLength(
      FUNDS.length,
    )
  })

  it('asks for nothing when everything is up to date', async () => {
    const { state } = await refreshLadder({}, NOW, answers())
    const outcome = await refreshLadder(state, NOW, async (url) => {
      throw new Error(`Unexpected request to ${url}`)
    })
    expect(outcome).toEqual({ state, changed: false, problems: [] })
  })

  it('still updates the other markets when one market’s sources fail', async () => {
    const get = answers((url, text) => {
      if (url.includes('sinajs')) throw new Error('blocked')
      return text
    })
    const { state, problems } = await refreshLadder({}, NOW, get)
    expect(pendingMarkets(state, NOW)).toEqual(['cn'])
    expect(problems.join()).toContain('sina: Error: blocked')
  })

  it('rejects an index close that the second source contradicts', async () => {
    const get = answers((_, text) => text.replace('28003.51~', '26000.00~'))
    const { state } = await refreshLadder({}, NOW, get)
    expect(state.index).toBeUndefined()
    expect(buildLadder(state, NOW)).toBeNull()
  })

  it('retries only the funds that are missing and keeps the rest', async () => {
    const partial = answers((url, text) =>
      url.includes('sinajs') ? text.replace(/var hq_str_sz159941="[^"]*";/, '') : text,
    )
    const first = await refreshLadder({}, NOW, partial)
    expect(first.state.cn?.closes['159941']).toBeUndefined()
    expect(first.state.cn?.closes['513100']).toBe(2)
    const second = await refreshLadder(first.state, NOW, answers())
    expect(pendingMarkets(second.state, NOW)).toEqual([])
  })
})
