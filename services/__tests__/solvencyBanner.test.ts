import { describe, it, expect } from 'vitest'
import { BankruptcyReason, SimulationResult } from '../../types'
import { dictionaries, SUPPORTED_LANGUAGES } from '../i18n'
import { getBankruptcyDescKey, getBankruptcyReasonLabelKey } from '../solvencyBanner'

const makeResult = (name: string, bankruptcyReason: BankruptcyReason | null): SimulationResult => ({
  strategyName: name,
  color: '#dc2626',
  isLeveraged: bankruptcyReason === 'LTV_EXCEEDED',
  history: [],
  isBankrupt: true,
  bankruptcyDate: '2020-02-01',
  bankruptcyReason,
  metrics: {
    finalBalance: 0,
    cagr: -100,
    maxDrawdown: 100,
    sharpeRatio: 0,
    irr: -100,
    realFinalBalance: 0,
    worstYearReturn: -100,
    maxRecoveryMonths: 0,
    calmarRatio: -100,
    painIndex: 100,
    inflationRate: 0,
  },
})

const NEW_I18N_KEYS = [
  'bankruptcyDescLtv',
  'bankruptcyDescNegativeCash',
  'bankruptcyDescNegativeShares',
  'bankruptcyDescMixed',
  'bankruptcyReasonLtv',
  'bankruptcyReasonNegativeCash',
  'bankruptcyReasonNegativeShares',
] as const

describe('solvencyBanner helpers', () => {
  it('returns specific description key when all bankrupt strategies share one reason', () => {
    expect(getBankruptcyDescKey([makeResult('A', 'LTV_EXCEEDED')])).toBe('bankruptcyDescLtv')
    expect(
      getBankruptcyDescKey([makeResult('A', 'LTV_EXCEEDED'), makeResult('B', 'LTV_EXCEEDED')]),
    ).toBe('bankruptcyDescLtv')

    expect(getBankruptcyDescKey([makeResult('A', 'NEGATIVE_CASH')])).toBe(
      'bankruptcyDescNegativeCash',
    )
    expect(getBankruptcyDescKey([makeResult('A', 'NEGATIVE_SHARES')])).toBe(
      'bankruptcyDescNegativeShares',
    )
  })

  it('returns mixed description key for multiple reasons, null reason, or empty input', () => {
    expect(
      getBankruptcyDescKey([makeResult('A', 'LTV_EXCEEDED'), makeResult('B', 'NEGATIVE_CASH')]),
    ).toBe('bankruptcyDescMixed')
    expect(
      getBankruptcyDescKey([makeResult('A', 'NEGATIVE_CASH'), makeResult('B', 'NEGATIVE_SHARES')]),
    ).toBe('bankruptcyDescMixed')
    expect(getBankruptcyDescKey([makeResult('A', null)])).toBe('bankruptcyDescMixed')
    expect(getBankruptcyDescKey([makeResult('A', 'LTV_EXCEEDED'), makeResult('B', null)])).toBe(
      'bankruptcyDescMixed',
    )
    expect(getBankruptcyDescKey([])).toBe('bankruptcyDescMixed')
  })

  it('maps bankruptcyReason values to localized label keys and returns null otherwise', () => {
    expect(getBankruptcyReasonLabelKey('LTV_EXCEEDED')).toBe('bankruptcyReasonLtv')
    expect(getBankruptcyReasonLabelKey('NEGATIVE_CASH')).toBe('bankruptcyReasonNegativeCash')
    expect(getBankruptcyReasonLabelKey('NEGATIVE_SHARES')).toBe('bankruptcyReasonNegativeShares')
    expect(getBankruptcyReasonLabelKey(null)).toBeNull()
    expect(getBankruptcyReasonLabelKey(undefined)).toBeNull()
  })

  it('provides non-empty translations for all 7 new keys across all supported locales', () => {
    for (const lang of SUPPORTED_LANGUAGES) {
      const dict = dictionaries[lang]
      for (const key of NEW_I18N_KEYS) {
        expect(typeof dict[key], `${lang}.${key} should be a string`).toBe('string')
        expect(dict[key]?.trim().length, `${lang}.${key} should be non-empty`).toBeGreaterThan(0)
      }
      expect(
        dict.bankruptcyDesc?.trim().length,
        `${lang}.bankruptcyDesc preserved`,
      ).toBeGreaterThan(0)
    }
  })
})
