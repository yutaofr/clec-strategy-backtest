import { buildLadder, type LadderResult, type LadderState } from '../services/ladder/ladder.js'
import { pendingMarkets, refreshLadder } from '../services/ladder/refresh.js'
import { fetchText, type FetchText } from '../services/ladder/sources.js'

export const LADDER_PATH = '/api/ladder.json'
const STATE_KEY = 'state'
const ATTEMPT_KEY = 'last-attempt'
const RETRY_AFTER_MS = 5 * 60_000

export interface LadderStore {
  get: (key: string) => Promise<string | null>
  put: (key: string, value: string) => Promise<void>
}

const readState = async (store: LadderStore): Promise<LadderState> =>
  JSON.parse((await store.get(STATE_KEY)) ?? '{}') as LadderState

const refreshStored = async (
  store: LadderStore,
  state: LadderState,
  now: Date,
  get: FetchText,
): Promise<LadderState> => {
  await store.put(ATTEMPT_KEY, String(now.getTime()))
  const outcome = await refreshLadder(state, now, get)
  if (outcome.problems.length > 0) console.warn(outcome.problems.join('\n'))
  if (outcome.changed) await store.put(STATE_KEY, JSON.stringify(outcome.state))
  return outcome.state
}

/** Runs after each close and before each opening; costs one read when nothing is missing. */
export const updateLadder = async (
  store: LadderStore,
  now: Date = new Date(),
  get: FetchText = fetchText,
): Promise<void> => {
  const state = await readState(store)
  if (pendingMarkets(state, now).length > 0) await refreshStored(store, state, now, get)
}

const isIncomplete = (ladder: LadderResult | null): boolean =>
  !ladder || Object.values(ladder.markets).some((market) => !market.fresh)

export const serveLadder = async (
  store: LadderStore,
  now: Date = new Date(),
  get: FetchText = fetchText,
): Promise<Response> => {
  let state = await readState(store)
  let ladder = buildLadder(state, now)
  if (isIncomplete(ladder)) {
    // The scheduled run was missed or failed: a visitor may trigger one more attempt
    const lastAttempt = Number((await store.get(ATTEMPT_KEY)) ?? 0)
    if (now.getTime() - lastAttempt >= RETRY_AFTER_MS) {
      state = await refreshStored(store, state, now, get)
      ladder = buildLadder(state, now)
    }
  }
  return Response.json({ ladder }, { headers: { 'Cache-Control': 'public, max-age=60' } })
}
