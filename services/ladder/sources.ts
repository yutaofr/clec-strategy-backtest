import { FUNDS, type IndexDay, type MarketCloses } from './ladder.js'
import type { MarketId } from './calendar.js'

/** Returns the response body as text, or throws. */
export type FetchText = (
  url: string,
  options?: { gbk?: boolean; referer?: string },
) => Promise<string>

const INDEX = 'NDX'
const TWO_SOURCES_TOLERANCE = 0.001

const codesOf = (market: MarketId): string[] =>
  FUNDS.filter((fund) => fund.market === market).map((fund) => fund.code)

const ATTEMPTS = 2
const ATTEMPT_TIMEOUT_MS = 7_000

/** A source that stalls once usually answers the next request at once. */
export const fetchText: FetchText = async (url, options) => {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fetchOnce(url, options)
    } catch (error) {
      if (attempt === ATTEMPTS) throw error
    }
  }
}

const fetchOnce: FetchText = async (url, { gbk = false, referer } = {}) => {
  const response = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0', ...(referer ? { Referer: referer } : {}) },
    signal: AbortSignal.timeout(ATTEMPT_TIMEOUT_MS),
  })
  if (!response.ok) throw new Error(`${new URL(url).hostname} answered ${response.status}`)
  return new TextDecoder(gbk ? 'gbk' : 'utf-8').decode(await response.arrayBuffer())
}

// ---------------------------------------------------------------- Yahoo

interface YahooChart {
  chart: {
    result: {
      meta: { gmtoffset: number }
      timestamp: number[]
      indicators: { quote: { close: (number | null)[]; low: (number | null)[] }[] }
    }[]
  }
}

export const parseYahoo = (text: string): IndexDay[] => {
  const { meta, timestamp, indicators } = (JSON.parse(text) as YahooChart).chart.result[0]
  const { close, low } = indicators.quote[0]
  return timestamp.flatMap((seconds, i) => {
    const [dayClose, dayLow] = [close[i], low[i]]
    if (dayClose === null || dayLow === null) return []
    const date = new Date((seconds + meta.gmtoffset) * 1000).toISOString().slice(0, 10)
    return [{ date, close: dayClose, low: dayLow }]
  })
}

const yahoo = async (get: FetchText, symbol: string, period: string): Promise<IndexDay[]> => {
  const path = `/v8/finance/chart/${encodeURIComponent(symbol)}?${period}&interval=1d`
  return parseYahoo(await get(`https://query1.finance.yahoo.com${path}`))
}

/** A little more than the 36 months needed. */
export const fetchIndexHistory = (get: FetchText, now: Date): Promise<IndexDay[]> => {
  const end = Math.floor(now.getTime() / 1000)
  return yahoo(get, '^NDX', `period1=${end - 1110 * 86_400}&period2=${end}`)
}

const yahooCloses = async (
  get: FetchText,
  codes: string[],
  suffix: string,
  date: string,
): Promise<MarketCloses> => {
  const closes: Record<string, number> = {}
  await Promise.all(
    codes.map(async (code) => {
      const day = (await yahoo(get, code + suffix, 'range=5d')).find((item) => item.date === date)
      if (day) closes[code] = day.close
    }),
  )
  return { date, closes }
}

// ---------------------------------------------------------------- Tencent and Sina

/** Lines look like `v_sh513100="1~name~513100~2.249~…";` or `var hq_str_sh513100="name,2.252,…";`. */
const quotedLines = (text: string): { symbol: string; body: string }[] =>
  [...text.matchAll(/(?:v|hq_str)_([A-Za-z0-9_]+)="([^"]*)"/g)].map(([, symbol, body]) => ({
    symbol,
    body,
  }))

const collect = (
  date: string,
  items: { code: string; date: string; close: number }[],
): MarketCloses => ({
  date,
  closes: Object.fromEntries(
    items
      .filter((item) => item.date === date && item.close > 0)
      .map(({ code, close }) => [code, close]),
  ),
})

const aShareSymbol = (code: string): string => (code.startsWith('5') ? 'sh' : 'sz') + code

export const parseTencent = (text: string, date: string): MarketCloses =>
  collect(
    date,
    quotedLines(text).map(({ symbol, body }) => {
      const fields = body.split('~')
      const day = (fields[30] ?? '').replace(/\D/g, '').slice(0, 8)
      return {
        code: symbol.slice(2),
        date: `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6, 8)}`,
        close: Number(fields[3]),
      }
    }),
  )

const tencent = async (get: FetchText, symbols: string[], date: string): Promise<MarketCloses> =>
  parseTencent(await get(`https://qt.gtimg.cn/q=${symbols.join(',')}`, { gbk: true }), date)

export const parseSinaAShare = (text: string, date: string): MarketCloses =>
  collect(
    date,
    quotedLines(text).map(({ symbol, body }) => {
      const fields = body.split(',')
      return { code: symbol.slice(2), date: fields[30], close: Number(fields[3]) }
    }),
  )

const sinaAShare = async (get: FetchText, date: string): Promise<MarketCloses> => {
  const symbols = codesOf('cn').map(aShareSymbol)
  const url = `https://hq.sinajs.cn/list=${symbols.join(',')}`
  const text = await get(url, { gbk: true, referer: 'https://finance.sina.com.cn/' })
  return parseSinaAShare(text, date)
}

// ---------------------------------------------------------------- TWSE

export const parseTwseDaily = (text: string, date: string): number | null => {
  const { data = [] } = JSON.parse(text) as { data?: string[][] }
  const [year, month, day] = date.split('-')
  const row = data.find((item) => item[0] === `${Number(year) - 1911}/${month}/${day}`)
  const close = Number(row?.[6].replace(/,/g, ''))
  return close > 0 ? close : null
}

const twseDaily = async (get: FetchText, date: string): Promise<MarketCloses> => {
  const closes: Record<string, number> = {}
  await Promise.all(
    codesOf('tw').map(async (code) => {
      const query = `date=${date.replace(/-/g, '')}&stockNo=${code}&response=json`
      const url = `https://www.twse.com.tw/rwd/zh/afterTrading/STOCK_DAY?${query}`
      const close = parseTwseDaily(await get(url), date)
      if (close !== null) closes[code] = close
    }),
  )
  return { date, closes }
}

export const parseTwseLive = (text: string, date: string): MarketCloses => {
  const { msgArray = [] } = JSON.parse(text) as {
    msgArray?: { c: string; d: string; z: string }[]
  }
  return collect(
    date,
    msgArray.map(({ c, d, z }) => ({
      code: c,
      date: `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`,
      close: Number(z),
    })),
  )
}

const twseLive = async (get: FetchText, date: string): Promise<MarketCloses> => {
  const channels = codesOf('tw').map((code) => `tse_${code}.tw`)
  const query = `ex_ch=${encodeURIComponent(channels.join('|'))}&json=1`
  return parseTwseLive(
    await get(`https://mis.twse.com.tw/stock/api/getStockInfo.jsp?${query}`),
    date,
  )
}

// ---------------------------------------------------------------- Two sources must agree

export const agree = (a: number, b: number): boolean => Math.abs(a / b - 1) <= TWO_SOURCES_TOLERANCE

/** Keeps a price only when a second source confirms it. Earlier sources take priority. */
export const confirmCloses = (codes: string[], sources: MarketCloses[]): Record<string, number> => {
  const confirmed: Record<string, number> = {}
  for (const code of codes) {
    const prices = sources.flatMap((source) => source.closes[code] ?? [])
    const price = prices.find((a, i) => prices.some((b, j) => i !== j && agree(a, b)))
    if (price !== undefined) confirmed[code] = price
  }
  return confirmed
}

/** Closing prices of one trading day, plus the names of sources that failed. */
export const fetchCloses = async (
  get: FetchText,
  market: MarketId,
  date: string,
): Promise<MarketCloses & { indexClose?: number; failures: string[] }> => {
  const codes = codesOf(market)
  const usCodes = [INDEX, ...codes]
  const requests: Record<MarketId, Record<string, () => Promise<MarketCloses>>> = {
    us: {
      yahoo: () => yahooCloses(get, codes, '', date),
      tencent: () =>
        tencent(
          get,
          usCodes.map((code) => `us${code}`),
          date,
        ),
    },
    cn: {
      tencent: () => tencent(get, codes.map(aShareSymbol), date),
      sina: () => sinaAShare(get, date),
    },
    tw: {
      twse: () => twseDaily(get, date),
      twseLive: () => twseLive(get, date),
      yahoo: () => yahooCloses(get, codes, '.TW', date),
    },
  }

  const names = Object.keys(requests[market])
  const settled = await Promise.allSettled(names.map((name) => requests[market][name]()))
  const sources: MarketCloses[] = []
  const failures: string[] = []
  settled.forEach((result, i) => {
    if (result.status === 'fulfilled') sources.push(result.value)
    else failures.push(`${names[i]}: ${String(result.reason)}`)
  })
  return {
    date,
    closes: confirmCloses(codes, sources),
    indexClose: sources.find((source) => source.closes[INDEX])?.closes[INDEX],
    failures,
  }
}
