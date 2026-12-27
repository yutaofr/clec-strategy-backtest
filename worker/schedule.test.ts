import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { latestSession, type MarketId } from '../services/ladder/calendar'
import { GRACE_MINUTES } from '../services/ladder/ladder'
import { pendingMarkets } from '../services/ladder/refresh'

const expand = (field: string): number[] =>
  field.split(',').flatMap((part) => {
    const [from, to = from] = part.split('-').map(Number)
    return Array.from({ length: to - from + 1 }, (_, i) => from + i)
  })

const config = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8')
const RUNS = [...config.matchAll(/"([\d,-]+) ([\d,-]+) \* \* MON-FRI"/g)].flatMap(
  ([, minutes, hours]) =>
    expand(hours).flatMap((hour) => expand(minutes).map((minute) => hour * 60 + minute)),
)

const runsOn = (day: string): Date[] =>
  RUNS.map((minutes) => new Date(Date.parse(`${day}T00:00:00Z`) + minutes * 60_000))

const isPending = (market: MarketId, now: Date): boolean => pendingMarkets({}, now).includes(market)

describe('update schedule', () => {
  it.each<[MarketId, string, string]>([
    ['us', '2027-01-06', '21:00'],
    ['us', '2027-07-07', '20:00'],
    ['cn', '2027-07-07', '07:00'],
    ['tw', '2027-07-07', '05:30'],
  ])('tries %s twice on %s before its prices would be hidden', (market, day, closeUtc) => {
    const close = Date.parse(`${day}T${closeUtc}:00Z`)
    const attempts = runsOn(day).filter((run) => {
      const minutesAfter = (run.getTime() - close) / 60_000
      return minutesAfter >= 20 && minutesAfter < GRACE_MINUTES
    })
    expect(attempts.length).toBeGreaterThanOrEqual(2)
    expect(attempts.every((run) => isPending(market, run))).toBe(true)
  })

  it.each<[MarketId, string, string]>([
    ['us', '2027-01-06', '21:00'],
    ['us', '2027-07-07', '20:00'],
    ['cn', '2027-07-07', '07:00'],
    ['tw', '2027-07-07', '05:30'],
  ])('never takes a price from %s before the close on %s', (market, day, closeUtc) => {
    const close = Date.parse(`${day}T${closeUtc}:00Z`)
    const early = runsOn(day).filter((run) => run.getTime() < close)
    expect(early.length).toBeGreaterThan(0)
    expect(early.every((run) => latestSession(market, run, 0) < day)).toBe(true)
  })

  it.each([
    ['us', '2027-01-06', '14:30'],
    ['us', '2027-07-07', '13:30'],
    ['cn', '2027-07-07', '01:30'],
    ['tw', '2027-07-07', '01:00'],
  ])('checks once more shortly before %s opens on %s', (_market, day, openUtc) => {
    const open = Date.parse(`${day}T${openUtc}:00Z`)
    const minutesBefore = runsOn(day).map((run) => (open - run.getTime()) / 60_000)
    expect(minutesBefore.some((minutes) => minutes >= 30 && minutes <= 90)).toBe(true)
  })
})
