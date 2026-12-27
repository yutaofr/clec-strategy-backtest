import { buildLadder, type LadderResult } from '../services/ladder/ladder.js'
import { refreshLadder } from '../services/ladder/refresh.js'
import { fetchText } from '../services/ladder/sources.js'

const CLOUDFLARE_URL = 'https://clecbt.dpdns.org/api/ladder.json'

/** Vercel shows the figures Cloudflare calculated, and works them out itself when it cannot. */
export async function GET(): Promise<Response> {
  let ladder: LadderResult | null = null
  try {
    ladder = (JSON.parse(await fetchText(CLOUDFLARE_URL)) as { ladder: LadderResult | null }).ladder
  } catch (error) {
    console.warn(`Cloudflare did not answer: ${String(error)}`)
  }
  if (!ladder) {
    const now = new Date()
    const { state, problems } = await refreshLadder({}, now, fetchText)
    if (problems.length > 0) console.warn(problems.join('\n'))
    ladder = buildLadder(state, now)
  }
  return Response.json(
    { ladder },
    { headers: { 'Cache-Control': 'public, max-age=60, s-maxage=60' } },
  )
}
