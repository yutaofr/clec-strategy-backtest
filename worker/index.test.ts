import { describe, expect, it } from 'vitest'
import worker from './index'

const ONE_YEAR = 'public, max-age=31536000, immutable'

const respond = (status: number, body: string | null): Promise<Response> =>
  worker.fetch(new Request('https://example.com/assets/index-old.js'), {
    ASSETS: {
      fetch: async () =>
        new Response(body, {
          status,
          headers: { 'Cache-Control': ONE_YEAR, 'Content-Type': 'text/html' },
        }),
    },
  })

describe('Cloudflare Worker for requests that match no file', () => {
  it('keeps the 404 page but forbids storing it', async () => {
    const response = await respond(404, 'not found page')

    expect(response.status).toBe(404)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect(response.headers.get('Content-Type')).toBe('text/html')
    expect(await response.text()).toBe('not found page')
  })

  it.each([
    [200, 'file'],
    [304, null],
  ])('leaves a %i response unchanged', async (status, body) => {
    const response = await respond(status, body)

    expect(response.status).toBe(status)
    expect(response.headers.get('Cache-Control')).toBe(ONE_YEAR)
  })
})
