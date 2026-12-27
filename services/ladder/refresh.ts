import { latestSession, type MarketId } from './calendar.js'
import { FUNDS, summarizeIndex, type LadderState } from './ladder.js'
import { agree, fetchCloses, fetchIndexHistory, type FetchText } from './sources.js'

const MARKET_IDS: MarketId[] = ['us', 'cn', 'tw']

/** Minutes after the close before the first attempt, so that closing prices are final. */
const FIRST_ATTEMPT_MINUTES: Record<MarketId, number> = { us: 20, cn: 10, tw: 10 }

const isComplete = (state: LadderState, market: MarketId, date: string): boolean => {
  const quotes = state[market]
  if (!quotes || quotes.date < date) return false
  if (market === 'us' && (!state.index || state.index.date < date)) return false
  return FUNDS.every((fund) => fund.market !== market || quotes.closes[fund.code] !== undefined)
}

/** Markets whose latest close is not stored yet. */
export const pendingMarkets = (state: LadderState, now: Date): MarketId[] =>
  MARKET_IDS.filter(
    (market) =>
      !isComplete(state, market, latestSession(market, now, FIRST_ATTEMPT_MINUTES[market])),
  )

export interface RefreshOutcome {
  state: LadderState
  changed: boolean
  problems: string[]
}

const refreshMarket = async (
  state: LadderState,
  market: MarketId,
  now: Date,
  get: FetchText,
): Promise<{ update: Partial<LadderState>; problems: string[] }> => {
  const date = latestSession(market, now, FIRST_ATTEMPT_MINUTES[market])
  const [{ closes, indexClose, failures }, history] = await Promise.all([
    fetchCloses(get, market, date),
    market === 'us' ? fetchIndexHistory(get, now) : undefined,
  ])
  const problems = failures.map((failure) => `${market} ${failure}`)
  const update: Partial<LadderState> = {}

  if (history) {
    const days = history.filter((day) => day.date <= date)
    const last = days[days.length - 1]
    if (last?.date !== date || indexClose === undefined || !agree(last.close, indexClose)) {
      return { update, problems: [...problems, `us: no confirmed index close for ${date}`] }
    }
    update.index = summarizeIndex(days)
  }

  const known = state[market]
  const merged = known?.date === date ? { ...known.closes, ...closes } : closes
  if (Object.keys(merged).length > 0) update[market] = { date, closes: merged }

  const missing = FUNDS.filter((fund) => fund.market === market && merged[fund.code] === undefined)
  if (missing.length > 0) {
    problems.push(`${market}: no confirmed close for ${missing.map((f) => f.code).join(', ')}`)
  }
  return { update, problems }
}

/** Fetches only what is missing. One market failing never affects the others. */
export const refreshLadder = async (
  state: LadderState,
  now: Date,
  get: FetchText,
): Promise<RefreshOutcome> => {
  const markets = pendingMarkets(state, now)
  const results = await Promise.allSettled(
    markets.map((market) => refreshMarket(state, market, now, get)),
  )
  const next = { ...state }
  const problems: string[] = []
  results.forEach((result, i) => {
    if (result.status === 'fulfilled') {
      Object.assign(next, result.value.update)
      problems.push(...result.value.problems)
    } else {
      problems.push(`${markets[i]}: ${String(result.reason)}`)
    }
  })
  return { state: next, changed: JSON.stringify(next) !== JSON.stringify(state), problems }
}
