import { useEffect, useRef, useState } from 'react'
import type { LadderResult } from '../../services/ladder/ladder'

const LADDER_URL = `${import.meta.env.BASE_URL}api/ladder.json`
const REFRESH_MS = 30 * 60_000
const KEEP_AFTER_FAILURE_MS = 45 * 60_000

export type LadderStatus =
  | { kind: 'loading' }
  | { kind: 'ready'; ladder: LadderResult }
  | { kind: 'outdated' } // The server has no figures for the latest close yet
  | { kind: 'failed' }

/** Keeps the figures current while the page is open, so that a tab left open never shows old ones. */
export const useLadder = (): { status: LadderStatus; reload: () => void } => {
  const [status, setStatus] = useState<LadderStatus>({ kind: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const loadedAt = useRef(0)

  useEffect(() => {
    let active = true
    const load = async (): Promise<void> => {
      try {
        const response = await fetch(LADDER_URL, { signal: AbortSignal.timeout(20_000) })
        if (!response.ok) throw new Error(`Status ${response.status}`)
        const { ladder } = (await response.json()) as { ladder: LadderResult | null }
        if (!active) return
        loadedAt.current = Date.now()
        setStatus(ladder ? { kind: 'ready', ladder } : { kind: 'outdated' })
      } catch {
        if (active && Date.now() - loadedAt.current > KEEP_AFTER_FAILURE_MS) {
          setStatus({ kind: 'failed' })
        }
      }
    }
    const loadIfDue = (): void => {
      if (!document.hidden && Date.now() - loadedAt.current >= REFRESH_MS) void load()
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
