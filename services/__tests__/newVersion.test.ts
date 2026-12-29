import { describe, expect, it } from 'vitest'
import { isOtherVersion } from '../newVersion'

const page = (script: string): string =>
  `<script type="module" crossorigin src="${script}"></script>`

describe('isOtherVersion', () => {
  it('recognises the page this script came from', () => {
    expect(isOtherVersion(page('/assets/index-aaa.js'), '/assets/index-aaa.js')).toBe(false)
  })

  it('recognises a newer page', () => {
    expect(isOtherVersion(page('/assets/index-bbb.js'), '/assets/index-aaa.js')).toBe(true)
  })

  it('ignores answers that are not our page, such as a Wi-Fi sign-in page', () => {
    expect(isOtherVersion('<h1>Sign in</h1>', '/assets/index-aaa.js')).toBe(false)
  })

  it('never reports a new version during development', () => {
    expect(isOtherVersion(page('/assets/index-aaa.js'), '/index.tsx')).toBe(false)
  })
})
