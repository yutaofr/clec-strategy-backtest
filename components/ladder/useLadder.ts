import { useEffect, useRef, useState } from 'react'
import type { LadderResult } from '../../services/ladder/ladder'

const LADDER_URL = `${import.meta.env.BASE_URL}api/ladder.json`
const REFRESH_MS = 30 * 60_000
const REFRESH_INCOMPLETE_MS = 60_000 // Some closes are still missing: the server may have them soon
const KEEP_AFTER_FAILURE_MS = 45 * 60_000

export type LadderStatus =
  | { kind: 'loading' }
  | { kind: 'ready'; ladder: LadderResult }
  | { kind: 'outdated' } // The server has no figures for the latest close yet
  | { kind: 'failed' }

/**
 * Some mobile networks in Asia now and then lose a request on its way to the server. An answer
 * normally takes a second, so ask again after a few seconds and use whichever answer comes first.
 */
const ATTEMPT_STARTS_MS = [0, 4_000, 10_000]
const GIVE_UP_MS = 20_000

const requestLadder = async (signal: AbortSignal): Promise<LadderResult | null> => {
  const response = await fetch(LADDER_URL, { signal })
  if (!response.ok) throw new Error(`Status ${response.status}`)
  return ((await response.json()) as { ladder: LadderResult | null }).ladder
}

const fetchLadder = async (): Promise<LadderResult | null> => {
  const done = new AbortController()
  const giveUp = window.setTimeout(() => done.abort(), GIVE_UP_MS)
  const attempts = ATTEMPT_STARTS_MS.map(async (delay) => {
    if (delay > 0) await new Promise((resolve) => window.setTimeout(resolve, delay))
    done.signal.throwIfAborted()
    return requestLadder(done.signal)
  })
  try {
    return await Promise.any(attempts)
  } finally {
    window.clearTimeout(giveUp)
    done.abort()
  }
}

const isComplete = (ladder: LadderResult | null): boolean =>
  ladder !== null && Object.values(ladder.markets).every((market) => market.fresh)

/** Keeps the figures current while the page is open, so that a tab left open never shows old ones. */
export const useLadder = (): { status: LadderStatus; reload: () => void } => {
  const [status, setStatus] = useState<LadderStatus>({ kind: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const loadedAt = useRef(0)
  const refreshAfter = useRef(0)

  useEffect(() => {
    let active = true
    const load = async (): Promise<void> => {
      try {
        const ladder = await fetchLadder()
        if (!active) return
        loadedAt.current = Date.now()
        refreshAfter.current = isComplete(ladder) ? REFRESH_MS : REFRESH_INCOMPLETE_MS
        setStatus(ladder ? { kind: 'ready', ladder } : { kind: 'outdated' })
      } catch {
        if (active && Date.now() - loadedAt.current > KEEP_AFTER_FAILURE_MS) {
          setStatus({ kind: 'failed' })
        }
      }
    }
    const loadIfDue = (): void => {
      if (!document.hidden && Date.now() - loadedAt.current >= refreshAfter.current) void load()
    }

    void load()
    const timer = window.setInterval(loadIfDue, 60_000)
    document.addEventListener('visibilitychange', loadIfDue)
    return () => {
      active = false
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', loadIfDue)
    }
  }, [attempt])

  const reload = (): void => {
    setStatus({ kind: 'loading' })
    setAttempt((count) => count + 1)
  }
  return { status, reload }
}
