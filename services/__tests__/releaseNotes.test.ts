import { describe, expect, it } from 'vitest'
import { version } from '../../package.json'
import { dictionaries, SUPPORTED_LANGUAGES } from '../i18n'
import { RELEASES } from '../releaseNotes'

describe('RELEASES', () => {
  it('starts with the current version', () => {
    expect(RELEASES[0].version).toBe(version)
  })

  it('describes every version in every language', () => {
    for (const { version, changes } of RELEASES) {
      expect(changes.length, version).toBeGreaterThan(0)
      for (const language of SUPPORTED_LANGUAGES) {
        for (const key of changes) {
          expect(dictionaries[language][key], `${language} ${key}`).toBeTruthy()
        }
      }
    }
  })
})
