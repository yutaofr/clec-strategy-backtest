export type MarketId = 'us' | 'cn' | 'tw'

interface MarketHours {
  timeZone: string
  closeMinutes: number // Local minutes after midnight
  holidays: string[] // Weekdays without trading
}

/** Last day the holiday lists below cover. A test fails well before this date, as a reminder. */
export const CALENDAR_END = '2027-12-31'

const daysBetween = (from: string, to: string): string[] => {
  const days: string[] = []
  for (let day = from; day <= to; day = addDays(day, 1)) days.push(day)
  return days
}

export const addDays = (day: string, count: number): string =>
  new Date(Date.parse(`${day}T00:00:00Z`) + count * 86_400_000).toISOString().slice(0, 10)

export const MARKETS: Record<MarketId, MarketHours> = {
  // https://www.nyse.com/trade/hours-calendars
  us: {
    timeZone: 'America/New_York',
    closeMinutes: 16 * 60,
    holidays: [
      '2026-12-25',
      '2027-01-01',
      '2027-01-18',
      '2027-02-15',
      '2027-03-26',
      '2027-05-31',
      '2027-06-18',
      '2027-07-05',
      '2027-09-06',
      '2027-11-25',
      '2027-12-24',
    ],
  },
  // https://www.sse.com.cn/disclosure/announcement/general/c/c_20261223_10841920.shtml
  cn: {
    timeZone: 'Asia/Shanghai',
    closeMinutes: 15 * 60,
    holidays: [
      '2027-01-01',
      ...daysBetween('2027-02-05', '2027-02-13'),
      '2027-04-05',
      ...daysBetween('2027-05-01', '2027-05-05'),
      '2027-06-09',
      '2027-09-15',
      ...daysBetween('2027-10-01', '2027-10-07'),
    ],
  },
  // https://www.twse.com.tw/holidaySchedule/holidaySchedule
  tw: {
    timeZone: 'Asia/Taipei',
    closeMinutes: 13 * 60 + 30,
    holidays: [
      '2026-12-25',
      '2027-01-01',
      ...daysBetween('2027-02-02', '2027-02-10'),
      '2027-03-01',
      '2027-04-05',
      '2027-04-06',
      '2027-04-30',
      '2027-06-09',
      '2027-09-15',
      '2027-09-28',
      '2027-10-11',
      '2027-10-25',
      '2027-12-24',
      '2027-12-31',
    ],
  },
}

export const isTradingDay = (market: MarketId, day: string): boolean => {
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay()
  return weekday !== 0 && weekday !== 6 && !MARKETS[market].holidays.includes(day)
}

export const previousTradingDay = (market: MarketId, day: string): string => {
  let previous = addDays(day, -1)
  while (!isTradingDay(market, previous)) previous = addDays(previous, -1)
  return previous
}

/** The latest trading day whose close is at least `delayMinutes` in the past. */
export const latestSession = (market: MarketId, now: Date, delayMinutes: number): string => {
  const { timeZone, closeMinutes } = MARKETS[market]
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(now.getTime() - delayMinutes * 60_000))
  const part = (type: string): string => parts.find((item) => item.type === type)?.value ?? ''
  const today = `${part('year')}-${part('month')}-${part('day')}`
  const minutes = Number(part('hour')) * 60 + Number(part('minute'))
  return isTradingDay(market, today) && minutes >= closeMinutes
    ? today
    : previousTradingDay(market, today)
}
