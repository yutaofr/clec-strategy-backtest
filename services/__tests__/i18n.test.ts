import { describe, it, expect } from 'vitest'
import { detectInitialLanguage, dictionaries } from '../i18n'

describe('detectInitialLanguage', () => {
  it('always prioritizes valid savedLanguage over browser locale', () => {
    expect(
      detectInitialLanguage({
        savedLanguage: 'fr',
        languages: ['zh-TW', 'en-US'],
        language: 'zh-TW',
      }),
    ).toBe('fr')

    expect(
      detectInitialLanguage({
        savedLanguage: 'en',
        languages: ['zh-TW'],
        language: 'zh-TW',
      }),
    ).toBe('en')

    expect(
      detectInitialLanguage({
        savedLanguage: 'zh-CN',
        languages: ['fr-FR'],
        language: 'fr-FR',
      }),
    ).toBe('zh-CN')

    expect(
      detectInitialLanguage({
        savedLanguage: 'zh-TW',
        languages: ['en-US'],
        language: 'en-US',
      }),
    ).toBe('zh-TW')
  })

  it('ignores invalid or empty savedLanguage and detects from browser locale', () => {
    expect(
      detectInitialLanguage({
        savedLanguage: 'de',
        languages: ['zh-TW'],
      }),
    ).toBe('zh-TW')

    expect(
      detectInitialLanguage({
        savedLanguage: '',
        languages: ['fr-FR'],
      }),
    ).toBe('fr')
  })

  it('maps Traditional Chinese variants to zh-TW', () => {
    expect(detectInitialLanguage({ savedLanguage: null, languages: ['zh-TW'] })).toBe('zh-TW')
    expect(detectInitialLanguage({ savedLanguage: null, languages: ['zh-HK'] })).toBe('zh-TW')
    expect(detectInitialLanguage({ savedLanguage: null, languages: ['zh-MO'] })).toBe('zh-TW')
    expect(detectInitialLanguage({ savedLanguage: null, languages: ['zh-Hant'] })).toBe('zh-TW')
    expect(detectInitialLanguage({ savedLanguage: null, languages: ['zh-Hant-TW'] })).toBe('zh-TW')
    expect(detectInitialLanguage({ savedLanguage: null, languages: ['zh-Hant-HK'] })).toBe('zh-TW')
    expect(detectInitialLanguage({ savedLanguage: null, languages: ['zh_TW'] })).toBe('zh-TW')
    expect(detectInitialLanguage({ savedLanguage: null, languages: ['  ZH-hant-tw  '] })).toBe(
      'zh-TW',
    )
  })

  it('maps Simplified Chinese variants to zh-CN', () => {
    expect(detectInitialLanguage({ savedLanguage: null, languages: ['zh-CN'] })).toBe('zh-CN')
    expect(detectInitialLanguage({ savedLanguage: null, languages: ['zh-SG'] })).toBe('zh-CN')
    expect(detectInitialLanguage({ savedLanguage: null, languages: ['zh-Hans'] })).toBe('zh-CN')
    expect(detectInitialLanguage({ savedLanguage: null, languages: ['zh-Hans-CN'] })).toBe('zh-CN')
    expect(detectInitialLanguage({ savedLanguage: null, languages: ['zh-Hans-SG'] })).toBe('zh-CN')
    expect(detectInitialLanguage({ savedLanguage: null, languages: ['zh_CN'] })).toBe('zh-CN')
  })

  it('maps French variants to fr', () => {
    expect(detectInitialLanguage({ savedLanguage: null, languages: ['fr'] })).toBe('fr')
    expect(detectInitialLanguage({ savedLanguage: null, languages: ['fr-FR'] })).toBe('fr')
    expect(detectInitialLanguage({ savedLanguage: null, languages: ['fr-CA'] })).toBe('fr')
    expect(detectInitialLanguage({ savedLanguage: null, languages: ['fr-BE'] })).toBe('fr')
  })

  it('respects priority order in navigator.languages and falls back to en', () => {
    expect(detectInitialLanguage({ savedLanguage: null, languages: ['ja-JP', 'zh-TW'] })).toBe(
      'zh-TW',
    )
    expect(detectInitialLanguage({ savedLanguage: null, languages: ['en-US', 'zh-TW'] })).toBe('en')
    expect(detectInitialLanguage({ savedLanguage: null, languages: ['de-DE', 'fr-CA'] })).toBe('fr')
    expect(detectInitialLanguage({ savedLanguage: null, languages: ['ja-JP', 'de-DE'] })).toBe('en')
    expect(detectInitialLanguage({ savedLanguage: null, languages: ['zh'] })).toBe('en')
    expect(detectInitialLanguage({ savedLanguage: null, languages: [], language: null })).toBe('en')
  })

  it('falls back to navigator.language when navigator.languages is empty', () => {
    expect(detectInitialLanguage({ savedLanguage: null, languages: [], language: 'zh-TW' })).toBe(
      'zh-TW',
    )
    expect(detectInitialLanguage({ savedLanguage: null, languages: [], language: 'zh-SG' })).toBe(
      'zh-CN',
    )
    expect(detectInitialLanguage({ savedLanguage: null, languages: [], language: 'fr-CH' })).toBe(
      'fr',
    )
    expect(detectInitialLanguage({ savedLanguage: null, languages: [], language: 'ko-KR' })).toBe(
      'en',
    )
  })
})

describe('wording', () => {
  it('names markets, never countries or regions', () => {
    const places =
      /taiwan|taïwan|台湾|台灣|\bchin(a|e|ese)\b|chinois|mainland|国内|國內|中国|中國|大陆|大陸/i
    for (const [language, texts] of Object.entries(dictionaries)) {
      for (const [key, text] of Object.entries(texts)) {
        expect(text, `${language} ${key}`).not.toMatch(places)
      }
    }
  })
})
