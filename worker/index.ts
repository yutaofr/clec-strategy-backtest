import { LADDER_PATH, serveLadder, updateLadder, type LadderStore } from './ladder.js'

interface Env {
  ASSETS: { fetch: (request: Request) => Promise<Response> }
  LADDER?: LadderStore // Previews have none, so that they cannot touch the live figures
}

const memory = new Map<string, string>()
const temporaryStore: LadderStore = {
  get: async (key) => memory.get(key) ?? null,
  put: async (key, value) => void memory.set(key, value),
}

/**
 * Cloudflare serves existing files directly; only requests that match no file reach this Worker.
 *
 * `public/_headers` gives everything under `/assets/` a one-year cache, 404 responses included.
 * While a new version is rolling out, a browser can ask for a file the answering server does not
 * have yet, and would then remember that 404 for a year. Missing files must never be stored.
 */
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (new URL(request.url).pathname === LADDER_PATH)
      return serveLadder(env.LADDER ?? temporaryStore)

    const response = await env.ASSETS.fetch(request)
    if (response.status !== 404) return response

    const headers = new Headers(response.headers)
    headers.set('Cache-Control', 'no-store')
    return new Response(response.body, { status: 404, headers })
  },

  async scheduled(_event: unknown, env: Env): Promise<void> {
    await updateLadder(env.LADDER ?? temporaryStore)
  },
}
