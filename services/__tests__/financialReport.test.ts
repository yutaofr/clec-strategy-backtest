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

  it('discloses the Unit NAV (TWR) basis on every math model that uses it, in all languages', () => {
    const expectedDisclosures: Record<(typeof SUPPORTED_LANGUAGES)[number], string> = {
      en: '(Based on Unit NAV, TWR; excludes deposits, withdrawals and loan principal, but includes loan interest and leverage effects.)',
      fr: '(Calculé sur la valeur liquidative, TWR, hors versements, retraits et capital emprunté, mais intérêts du prêt et effet de levier compris.)',
      'zh-CN':
        '（按单位净值 TWR 计算，已剔除定投、取款和借款本金的进出，但包含贷款利息和杠杆的影响。）',
      'zh-TW':
        '（依單位淨值 TWR 計算，已剔除定投、提款和借款本金的進出，但包含貸款利息和槓桿的影響。）',
    }

    for (const lang of SUPPORTED_LANGUAGES) {
      const dict = dictionaries[lang]
      for (const key of [
        'math_cagr_expl',
        'math_dd_expl',
        'math_sharpe_expl',
        'math_calmar_expl',
        'math_pain_expl',
      ]) {
        expect(dict[key], `${lang}.${key}`).toContain(expectedDisclosures[lang])
      }
      expect(dict.math_twr).toContain('TWR')
      expect(dict.math_twr_formula, `${lang}.math_twr_formula`).toContain('F_t = C_t - W_t')
      expect(dict.math_calmar_formula).toContain('CAGR (TWR)')
      expect(dict.math_sharpe_expl).toContain('1e-9')
    }
  })
})
