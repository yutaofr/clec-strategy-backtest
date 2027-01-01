export interface Release {
  version: string
  date: string // YYYY-MM-DD
  changes: string[] // Translation keys
}

/** Newest first. The first entry must match the version in package.json. */
export const RELEASES: Release[] = [
  {
    version: '1.8.5',
    date: '2027-01-01',
    changes: ['rel_1_8_5_data'],
  },
  {
    version: '1.8.4',
    date: '2026-12-31',
    changes: ['rel_1_8_4_ladder'],
  },
  {
    version: '1.8.3',
    date: '2026-12-29',
    changes: ['rel_1_8_3_refresh', 'rel_1_8_3_opening'],
  },
  {
    version: '1.8.2',
    date: '2026-12-29',
    changes: [
      'rel_1_8_2_december',
      'rel_1_8_2_worst_year',
      'rel_1_8_2_sharpe',
      'rel_1_8_2_monte_carlo',
      'rel_1_8_2_inputs',
    ],
  },
  {
    version: '1.8.1',
    date: '2026-12-27',
    changes: ['rel_1_8_1_retry'],
  },
  {
    version: '1.8.0',
    date: '2026-12-27',
    changes: ['rel_1_8_0_page', 'rel_1_8_0_close'],
  },
  {
    version: '1.7.1',
    date: '2026-12-27',
    changes: ['rel_1_7_1_cash_chart'],
  },
  {
    version: '1.7.0',
    date: '2026-12-27',
    changes: ['rel_1_7_0_field', 'rel_1_7_0_order', 'rel_1_7_0_convert', 'rel_1_7_0_notes'],
  },
  {
    version: '1.6.2',
    date: '2026-12-27',
    changes: ['rel_1_6_2_sell'],
  },
  {
    version: '1.6.1',
    date: '2026-12-27',
    changes: ['rel_1_6_1_benchmark', 'rel_1_6_1_return', 'rel_1_6_1_speed'],
  },
  {
    version: '1.6.0',
    date: '2026-12-25',
    changes: ['rel_1_6_0_note', 'rel_1_6_0_data'],
  },
  {
    version: '1.5.1',
    date: '2026-12-25',
    changes: ['rel_1_5_1_scatter', 'rel_1_5_1_mc', 'rel_1_5_1_twr'],
  },
]
