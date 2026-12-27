interface Env {
  ASSETS: { fetch: (request: Request) => Promise<Response> }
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
    const response = await env.ASSETS.fetch(request)
    if (response.status !== 404) return response

    const headers = new Headers(response.headers)
    headers.set('Cache-Control', 'no-store')
    return new Response(response.body, { status: 404, headers })
  },
}
