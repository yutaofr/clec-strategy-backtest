import { describe, it, expect } from 'vitest'
import { BankruptcyReason, SimulationResult } from '../../types'
import { dictionaries, Language, SUPPORTED_LANGUAGES } from '../i18n'
import {
  getBankruptcyDescKey,
  getBankruptcyReasonLabelKey,
  getNavWipeoutDate,
  getUnitNavRankable,
  hasSurvivingNavWipeout,
} from '../solvencyBanner'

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

const makeSurvivor = (navs: number[]): SimulationResult => ({
  ...makeResult('Survivor', null),
  isBankrupt: false,
  bankruptcyDate: null,
  history: navs.map((unitNav, i) => ({
    date: `2020-0${i + 1}-01`,
    shares: { QQQ: 0, QLD: 0 },
    cashBalance: 100,
    debtBalance: 0,
    accruedInterest: 0,
    totalValue: 100,
    unitNav,
    units: unitNav > 0 ? 100 / unitNav : 0,
    strategyMemory: {},
    ltv: 0,
    beta: 0,
    events: [],
  })),
})

const TWR_I18N_KEYS = [
  'twrRiskSectionNote',
  'twrRatioSectionNote',
  'tableBasisLegend',
  'drawdownBasisSubtitle',
  'annualReturnsBasisSubtitle',
  'growthModeEquity',
  'growthModeUnitNav',
  'portfolioGrowthUnitNav',
  'unitNavLabel',
  'cagrBasisChangeNotice',
  'solvencyWipeoutAlert',
  'solvencyWipeoutDesc',
  'solvencyWipeoutSubNotice',
  'statusNavWipedOut',
  'leverageTwrCardHint',
  'leverageTwrTableHint',
  'math_twr',
  'math_twr_expl',
  'math_twr_formula',
] as const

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
      expect(dict.bankruptcyDesc, `${lang}.bankruptcyDesc removed`).toBeUndefined()
    }
  })

  it('detects a Unit NAV wipeout only on surviving runs and reports its first date', () => {
    const normal = makeSurvivor([1, 1.2, 0.8])
    expect(hasSurvivingNavWipeout(normal)).toBe(false)
    expect(getNavWipeoutDate(normal)).toBeNull()

    const wiped = makeSurvivor([1, 0.4, 0, 0])
    expect(hasSurvivingNavWipeout(wiped)).toBe(true)
    expect(getNavWipeoutDate(wiped)).toBe('2020-03-01')

    // Bankrupt runs are reported by the bankruptcy alert instead
    const bankrupt = { ...wiped, isBankrupt: true, bankruptcyDate: '2020-03-01' }
    expect(hasSurvivingNavWipeout(bankrupt)).toBe(false)
    expect(getNavWipeoutDate(bankrupt)).toBeNull()
  })

  it('provides all Unit NAV copy in every locale', () => {
    for (const lang of SUPPORTED_LANGUAGES) {
      for (const key of TWR_I18N_KEYS) {
        expect(dictionaries[lang][key]?.trim().length ?? 0, `${lang}.${key}`).toBeGreaterThan(0)
      }
      expect(dictionaries[lang].bestCagr).toContain('CAGR')
    }
  })

  it('keeps every locale on the same set of keys', () => {
    const englishKeys = Object.keys(dictionaries.en).sort()
    for (const lang of SUPPORTED_LANGUAGES) {
      expect(Object.keys(dictionaries[lang]).sort(), lang).toEqual(englishKeys)
    }
  })

  it('keeps wiped-out runs out of best-of rankings, unless nothing else is left', () => {
    const normal = makeSurvivor([1, 0.9, 1.1])
    const wiped = makeSurvivor([1, 1, 0])

    expect(getUnitNavRankable([wiped, normal])).toEqual([normal])
    expect(getUnitNavRankable([wiped])).toEqual([wiped])
    expect(getUnitNavRankable([])).toEqual([])
  })

  it('describes wipeouts neutrally and states the balance is not a recovery', () => {
    const labels: Record<Language, string> = {
      en: 'Equity wiped out (Unit NAV = 0)',
      fr: 'Fonds propres épuisés (VL = 0)',
      'zh-CN': '曾穿仓（单位净值已归零）',
      'zh-TW': '曾穿倉（單位淨值已歸零）',
    }
    const notRecovered: Record<Language, string> = {
      en: 'current balance does not mean the original investment recovered',
      fr: 'le solde actuel ne signifie pas que l’investissement initial a été récupéré',
      'zh-CN': '当前余额不代表原有投资已恢复',
      'zh-TW': '目前餘額不代表原有投資已恢復',
    }
    for (const lang of SUPPORTED_LANGUAGES) {
      const dict = dictionaries[lang]
      expect(dict.statusNavWipedOut).toBe(labels[lang])
      expect(dict.solvencyWipeoutDesc.toLowerCase()).toContain(notRecovered[lang].toLowerCase())
      expect(dict.solvencyWipeoutSubNotice.toLowerCase()).toContain(
        notRecovered[lang].toLowerCase(),
      )
      expect(Object.keys(dict).filter((key) => /recovered/i.test(key))).toEqual([])
    }
  })

  it('explains the CAGR basis change and points leveraged users to IRR, balance and LTV', () => {
    for (const lang of SUPPORTED_LANGUAGES) {
      const dict = dictionaries[lang]
      expect(dict.cagrBasisChangeNotice).toMatch(/CAGR/)
      expect(dict.cagrBasisChangeNotice).toMatch(/TWR/)
      for (const key of ['leverageTwrCardHint', 'leverageTwrTableHint'] as const) {
        expect(dict[key]).toMatch(/IRR|TRI/)
        expect(dict[key]).toMatch(/LTV/)
      }
    }
  })

  it('says withdrawals exceeded holdings for negative-share bankruptcies', () => {
    expect(dictionaries.en.bankruptcyDescNegativeShares).toContain('cover withdrawals')
    expect(dictionaries.fr.bankruptcyDescNegativeShares).toContain('couvrir les retraits')
    expect(dictionaries['zh-CN'].bankruptcyDescNegativeShares).toContain('不足以支付取款')
    expect(dictionaries['zh-TW'].bankruptcyDescNegativeShares).toContain('不足以支付提款')
  })
})
