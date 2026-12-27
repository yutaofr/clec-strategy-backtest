import { describe, expect, it } from 'vitest'
import type { LadderState } from '../services/ladder/ladder'
import worker from './index'
import { serveLadder, updateLadder, type LadderStore } from './ladder'

const NOW = new Date('2026-12-26T12:00:00Z')
const FRESH: LadderState = {
  index: {
    date: '2026-12-24',
    peak: 31224.47,
    peakDate: '2026-10-06',
    lowestClose: 25028.98,
    lowestLow: 24910.48,
    lowestLowDate: '2026-11-20',
    recent: [
      { date: '2026-12-23', close: 27865.04 },
      { date: '2026-12-24', close: 28003.51 },
    ],
  },
  us: { date: '2026-12-24', closes: { QQQ: 680.84, QLD: 77.81 } },
  cn: { date: '2026-12-25', closes: {} },
  tw: { date: '2026-12-24', closes: {} },
}

const storeWith = (
  values: Record<string, string>,
): LadderStore & { values: Record<string, string> } => ({
  values,
  get: async (key) => values[key] ?? null,
  put: async (key, value) => {
    values[key] = value
  },
})

const failing = () => {
  const requests: string[] = []
  const get = async (url: string): Promise<string> => {
    requests.push(url)
    throw new Error('offline')
  }
  return { get, requests }
}

describe('ladder endpoint', () => {
  it('answers from storage without contacting any source', async () => {
    const { get, requests } = failing()
    const response = await serveLadder(storeWith({ state: JSON.stringify(FRESH) }), NOW, get)
    const { ladder } = (await response.json()) as { ladder: { next: number } }
    expect(ladder.next).toBe(25)
    expect(requests).toEqual([])
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=60')
  })

  it('never serves old prices, and retries at most every five minutes', async () => {
    const { get, requests } = failing()
    const store = storeWith({ state: JSON.stringify(FRESH) })
    const later = new Date('2026-12-29T12:00:00Z')
    const first = (await (await serveLadder(store, later, get)).json()) as { ladder: unknown }
    expect(first.ladder).toBeNull()
    const attempts = requests.length
    expect(attempts).toBeGreaterThan(0)
    await serveLadder(store, new Date(later.getTime() + 60_000), get)
    expect(requests).toHaveLength(attempts)
    await serveLadder(store, new Date(later.getTime() + 300_000), get)
    expect(requests.length).toBeGreaterThan(attempts)
  })

  it('keeps the stored figures when every source fails', async () => {
    const store = storeWith({ state: JSON.stringify(FRESH) })
    await updateLadder(store, new Date('2026-12-29T12:00:00Z'), failing().get)
    expect(JSON.parse(store.values.state)).toEqual(FRESH)
  })

  it('is reached through the Worker, ahead of the site files', async () => {
    const now = Date.now()
    const store = storeWith({ 'last-attempt': String(now) })
    const response = await worker.fetch(new Request('https://example.com/api/ladder.json'), {
      ASSETS: { fetch: async () => new Response('site') },
      LADDER: store,
    })
    expect(await response.json()).toEqual({ ladder: null })
  })
})
