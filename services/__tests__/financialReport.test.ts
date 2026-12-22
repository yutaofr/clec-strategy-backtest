import { describe, it, expect } from 'vitest'
import { computeBalanceSheetRow } from '../accounting'
import { dictionaries, SUPPORTED_LANGUAGES } from '../i18n'
import { MarketDataRow, PortfolioState } from '../../types'

describe('computeBalanceSheetRow', () => {
  const sampleMarketRow: MarketDataRow = {
    date: '2024-06-01',
    qqqClose: 450,
    qldClose: 90,
    qqqLow: 440,
    qldLow: 85,
  }

  it('reconciles assets, principal debt, accrued interest, and equity for a surviving MATURITY state', () => {
    const qqqShares = 100
    const qldShares = 50
    const cashBalance = 5000
    const debtBalance = 20000
    const accruedInterest = 1234.56
    const expectedAssets = qqqShares * 450 + qldShares * 90 + cashBalance
    const expectedLiabilities = debtBalance + accruedInterest
    const expectedEquity = expectedAssets - expectedLiabilities

    const state: PortfolioState = {
      date: '2024-06-01',
      shares: { QQQ: qqqShares, QLD: qldShares },
      cashBalance,
      debtBalance,
      accruedInterest,
      totalValue: expectedEquity,
      unitNav: 1,
      units: expectedEquity,
      strategyMemory: {},
      ltv: (expectedLiabilities / expectedAssets) * 100,
      beta: 1.5,
      events: [],
    }

    const row = computeBalanceSheetRow(state, sampleMarketRow)

    expect(row.qqqVal).toBeCloseTo(45000, 9)
    expect(row.qldVal).toBeCloseTo(4500, 9)
    expect(row.totalAssets).toBeCloseTo(expectedAssets, 9)
    expect(row.principalDebt).toBe(debtBalance)
    expect(row.accruedInterest).toBe(accruedInterest)
    expect(row.totalLiabilities).toBe(debtBalance + accruedInterest)
    expect(Math.abs(row.totalAssets - row.totalLiabilities - row.equity)).toBeLessThanOrEqual(
      1e-9 * Math.max(1, row.totalAssets) + 1e-9,
    )
  })

  it('returns zero assets, liabilities, and equity for a bankrupt liquidated state', () => {
    const bankruptState: PortfolioState = {
      date: '2024-06-01',
      shares: { QQQ: 0, QLD: 0 },
      cashBalance: 0,
      debtBalance: 0,
      accruedInterest: 0,
      totalValue: 0,
      unitNav: 0,
      units: 0,
      strategyMemory: {},
      ltv: 0,
      beta: 0,
      events: [],
    }

    const row = computeBalanceSheetRow(bankruptState, sampleMarketRow)

    expect(row.totalAssets).toBe(0)
    expect(row.principalDebt).toBe(0)
    expect(row.accruedInterest).toBe(0)
    expect(row.totalLiabilities).toBe(0)
    expect(row.equity).toBe(0)
  })
})

describe('i18n dictionaries for balance sheet and risk scope disclosure', () => {
  it('defines non-empty loanPrincipal and accruedInterest keys across all supported languages', () => {
    for (const lang of SUPPORTED_LANGUAGES) {
      expect(typeof dictionaries[lang].loanPrincipal).toBe('string')
      expect(dictionaries[lang].loanPrincipal.trim().length).toBeGreaterThan(0)
      expect(typeof dictionaries[lang].accruedInterest).toBe('string')
      expect(dictionaries[lang].accruedInterest.trim().length).toBeGreaterThan(0)
    }
  })

  it('discloses account-equity and cashflow scope on math_dd_expl, math_sharpe_expl, and math_pain_expl across all supported languages', () => {
    const expectedDisclosures: Record<(typeof SUPPORTED_LANGUAGES)[number], string> = {
      en: '(Based on account net equity; includes cash inflows/outflows.)',
      fr: '(Calculé sur la valeur nette du compte, flux de trésorerie inclus.)',
      'zh-CN': '（当前按账户净资产计算，包含定投及取款等现金流影响。）',
      'zh-TW': '（目前依帳戶淨資產計算，包含定投與提款等現金流影響。）',
    }

    for (const lang of SUPPORTED_LANGUAGES) {
      const note = expectedDisclosures[lang]
      expect(dictionaries[lang].math_dd_expl).toContain(note)
      expect(dictionaries[lang].math_sharpe_expl).toContain(note)
      expect(dictionaries[lang].math_pain_expl).toContain(note)
    }
  })
})
