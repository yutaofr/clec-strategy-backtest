import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchText } from '../sources'

afterEach(() => vi.unstubAllGlobals())

describe('fetchText', () => {
  it('asks a source again after one failure', async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new Error('timeout'))
      .mockResolvedValueOnce(new Response('prices'))
    vi.stubGlobal('fetch', fetchMock)
    expect(await fetchText('https://example.com/')).toBe('prices')
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('gives up after the second failure', async () => {
    const fetchMock = vi.fn(async () => new Response('', { status: 520 }))
    vi.stubGlobal('fetch', fetchMock)
    await expect(fetchText('https://example.com/')).rejects.toThrow('example.com answered 520')
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})
