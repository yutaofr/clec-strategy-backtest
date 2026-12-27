import { describe, expect, it } from 'vitest'
import { addDays, CALENDAR_END, isTradingDay, latestSession } from '../calendar'

describe('trading calendar', () => {
  it('uses each market’s own closing time', () => {
    const now = new Date('2026-12-28T06:00:00Z') // Monday 14:00 in Taipei and Shanghai, 1:00 in New York
    expect(latestSession('tw', now, 0)).toBe('2026-12-28')
    expect(latestSession('cn', now, 0)).toBe('2026-12-25')
    expect(latestSession('us', now, 0)).toBe('2026-12-24') // 25 December was a holiday
  })

  it('waits for the delay after the close', () => {
    expect(latestSession('tw', new Date('2026-12-28T06:29:00Z'), 60)).toBe('2026-12-24')
    expect(latestSession('tw', new Date('2026-12-28T06:30:00Z'), 60)).toBe('2026-12-28')
  })

  it('follows US daylight saving time', () => {
    expect(latestSession('us', new Date('2027-01-05T20:30:00Z'), 0)).toBe('2027-01-04')
    expect(latestSession('us', new Date('2027-07-06T20:30:00Z'), 0)).toBe('2027-07-06')
  })

  it('treats long holidays as days without trading', () => {
    expect(latestSession('cn', new Date('2027-10-07T12:00:00Z'), 60)).toBe('2027-09-30')
    expect(latestSession('tw', new Date('2027-02-10T12:00:00Z'), 60)).toBe('2027-02-01')
    expect(isTradingDay('cn', '2027-09-26')).toBe(false)
  })

  it('has holidays for at least the next 30 days', () => {
    const today = new Date().toISOString().slice(0, 10)
    expect(
      addDays(today, 30) <= CALENDAR_END,
      'Add next year’s holidays in services/ladder/calendar.ts',
    ).toBe(true)
  })
})
