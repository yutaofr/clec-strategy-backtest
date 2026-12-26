import { expect, it, describe, vi, beforeEach } from 'vitest'
import { generateProfessionalReport } from '../reportService'
import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import { SimulationResult } from '../../types'

// Mock dependencies
vi.mock('jspdf', () => {
  return {
    default: vi.fn().mockImplementation(() => ({
      addFileToVFS: vi.fn(),
      addFont: vi.fn(),
      setFont: vi.fn(),
      setFontSize: vi.fn(),
      setTextColor: vi.fn(),
      setFillColor: vi.fn(),
      rect: vi.fn(),
      text: vi.fn(),
      addPage: vi.fn(),
      addImage: vi.fn(),
      save: vi.fn(),
      splitTextToSize: vi.fn((text: string) => [text]),
      internal: {
        pageSize: {
          getWidth: () => 210,
          getHeight: () => 297,
        },
      },
      lastAutoTable: { finalY: 100 },
    })),
  }
})

vi.mock('jspdf-autotable', () => ({
  default: vi.fn(),
}))

vi.mock('html2canvas', () => ({
  default: vi.fn().mockResolvedValue({
    toDataURL: () => 'data:image/jpeg;base64,xxx',
    width: 100,
    height: 100,
  }),
}))

describe('reportService', () => {
  const mockResults = [
    {
      strategyName: '策略A (Strategy A)',
      isLeveraged: true,
      isBankrupt: false,
      metrics: {
        finalBalance: 1000000,
        cagr: 15.5,
        irr: 16.2,
        maxDrawdown: 10.5,
        sharpeRatio: 1.2,
        calmarRatio: 1.5,
        painIndex: 0.8,
        worstYearReturn: -5.0,
        maxRecoveryMonths: 12,
      },
      history: [
        { date: '2020-01-01', unitNav: 1 },
        { date: '2020-02-01', unitNav: 1.05 },
      ],
      yearlyReturns: [],
      monthlyDrawdowns: [],
      leveragedStates: [],
    },
  ]

  beforeEach(() => {
    vi.clearAllMocks()

    // Mock document.getElementById
    if (typeof document !== 'undefined') {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      vi.spyOn(document, 'getElementById').mockReturnValue({} as any)
    } else {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ;(global as any).document = {
        getElementById: vi.fn().mockReturnValue({}),
      }
    }
  })

  it('should generate a professional report without errors', async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await generateProfessionalReport(mockResults as any)

    // Verify jsPDF was instantiated
    expect(jsPDF).toHaveBeenCalled()

    // Verify fonts were added for both normal and bold
    const docInstance = vi.mocked(jsPDF).mock.results[0].value
    expect(docInstance.addFont).toHaveBeenCalledWith(
      expect.stringContaining('.ttf'),
      'zpix',
      'normal',
    )
    expect(docInstance.addFont).toHaveBeenCalledWith(
      expect.stringContaining('.ttf'),
      'zpix',
      'bold',
    )

    // Verify autoTable was called with correct font in columnStyles
    expect(autoTable).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        columnStyles: expect.objectContaining({
          0: expect.objectContaining({ font: 'zpix' }),
        }),
      }),
    )

    // Verify save was called
    expect(docInstance.save).toHaveBeenCalled()
  })

  describe('TWR basis labels and warnings', () => {
    const [base] = mockResults
    const month = (date: string, unitNav: number) => ({ date, unitNav, totalValue: 1000 })
    const survivor = {
      ...base,
      strategyName: 'Survivor',
      isLeveraged: false,
      history: [month('2020-01-01', 1), month('2020-02-01', 1.1)],
    }
    const leveraged = { ...survivor, strategyName: 'Leveraged', isLeveraged: true }
    const wipedOut = {
      ...survivor,
      strategyName: 'Rescued',
      isLeveraged: true,
      history: [month('2020-01-01', 1), month('2020-02-01', 0), month('2020-03-01', 0)],
    }
    const bankrupt = { ...wipedOut, strategyName: 'Liquidated', isBankrupt: true }

    const render = async (results: unknown[], options?: { growthMode?: 'equity' | 'nav' }) => {
      await generateProfessionalReport(results as SimulationResult[], options)
      const doc = vi.mocked(jsPDF).mock.results[0].value
      const table = vi.mocked(autoTable).mock.calls[0][1]
      const texts: string[] = doc.text.mock.calls.map((call: unknown[]) => String(call[0]))
      const json = doc.splitTextToSize.mock.calls
        .map((call: unknown[]) => String(call[0]))
        .find((text: string) => text.startsWith('['))
      return { table, texts, aiData: JSON.parse(json ?? 'null') }
    }

    it('labels every column with its basis and right-aligns the numeric ones', async () => {
      const { table, texts } = await render([survivor])

      expect(table.head).toEqual([
        [
          'Strategy',
          'Status',
          'Final Balance',
          'CAGR (TWR)',
          'IRR (MWR)',
          'Max DD (TWR)',
          'Sharpe (TWR)',
          'Calmar (TWR)',
          'Pain (TWR)',
        ],
      ])
      expect(table.columnStyles?.[1]).toMatchObject({ halign: 'left' })
      for (let column = 2; column <= 8; column++) {
        expect(table.columnStyles?.[column]).toMatchObject({ halign: 'right' })
      }
      expect(texts.some((line) => line.includes('Unit NAV') && line.includes('IRR'))).toBe(true)
    })

    it('shows survived, wiped out and bankrupt as three different statuses', async () => {
      const { table } = await render([survivor, wipedOut, bankrupt])
      const statuses = (table.body as string[][]).map((row) => row[1])

      expect(statuses).toEqual(['Survived', 'Equity wiped out (Unit NAV = 0)', 'Bankrupt'])
      expect((table.body as string[][]).every((row) => row.length === 9)).toBe(true)
    })

    it('warns about a surviving wipeout by name and date, but not about a bankruptcy', async () => {
      const { texts } = await render([survivor, wipedOut, bankrupt])
      const warnings = texts.filter((line) =>
        line.includes('current balance does not mean the original investment recovered'),
      )

      expect(warnings).toHaveLength(1)
      expect(warnings[0]).toContain('Rescued')
      expect(warnings[0]).toContain('2020-02-01')
      expect(warnings[0]).toContain('Equity wiped out (Unit NAV = 0)')
    })

    it('says when the money ran out for a benchmark, without calling it bankrupt', async () => {
      const spent = {
        ...survivor,
        strategyName: 'Benchmark: QQQ',
        history: [month('2020-01-01', 1), month('2020-02-01', 0)],
        navHistory: [month('2020-01-01', 1), month('2020-02-01', 1.1)],
        depletedDate: '2020-02-01',
      }
      const { table, aiData } = await render([survivor, spent])

      expect((table.body as string[][])[1][1]).toBe('Money ran out 2020-02')
      expect(
        aiData.map((item: { bankrupt: boolean; depletedDate: string | null }) => [
          item.bankrupt,
          item.depletedDate,
        ]),
      ).toEqual([
        [false, null],
        [false, '2020-02-01'],
      ])
    })

    it('adds leverage guidance only when a strategy is leveraged', async () => {
      const isGuidance = (line: string) =>
        ['Leverage', 'IRR', 'Final Balance', 'LTV'].every((word) => line.includes(word))

      expect((await render([survivor, leveraged])).texts.filter(isGuidance)).toHaveLength(1)
      vi.clearAllMocks()
      const plain = await render([survivor])
      expect(plain.texts.filter(isGuidance)).toHaveLength(0)
      expect(plain.texts.some((line) => line.includes('Equity wiped out'))).toBe(false)
    })

    it.each([
      [undefined, 'Portfolio Growth (Account Net Equity)'],
      [{ growthMode: 'equity' as const }, 'Portfolio Growth (Account Net Equity)'],
      [{ growthMode: 'nav' as const }, 'Portfolio Growth (Unit NAV · TWR)'],
    ])('titles the growth chart after the captured view (%o)', async (options, title) => {
      const { texts } = await render([survivor], options)

      expect(texts.filter((line) => line.startsWith('Portfolio Growth'))).toEqual([title])
      expect(texts).toContain('Historical Drawdown (Unit NAV · TWR)')
    })

    it('keeps the AI data a top-level array and tags the basis of all 9 metrics', async () => {
      const { aiData } = await render([survivor, wipedOut, bankrupt])

      expect(Array.isArray(aiData)).toBe(true)
      expect(
        aiData.map((item: { navWipeout: boolean; navWipeoutDate: string | null }) => [
          item.navWipeout,
          item.navWipeoutDate,
        ]),
      ).toEqual([
        [false, null],
        [true, '2020-02-01'],
        [false, null],
      ])
      for (const item of aiData) {
        expect(item.metricBasis).toEqual({
          finalBalance: 'ACCOUNT_EQUITY',
          irr: 'MWR_CASH_FLOW',
          cagr: 'TWR_UNIT_NAV',
          maxDrawdown: 'TWR_UNIT_NAV',
          sharpeRatio: 'TWR_UNIT_NAV',
          calmarRatio: 'TWR_UNIT_NAV',
          painIndex: 'TWR_UNIT_NAV',
          worstYearReturn: 'TWR_UNIT_NAV',
          maxRecoveryMonths: 'TWR_UNIT_NAV',
        })
        expect(Object.keys(item.metricBasis).sort()).toEqual(Object.keys(item.metrics).sort())
      }
    })
  })
})
