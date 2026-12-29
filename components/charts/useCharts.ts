import { startTransition, useEffect, useState } from 'react'
import { reloadIfOutdated } from '../../services/newVersion'

export type Charts = typeof import('./recharts')
export type ChartsState = Charts | 'loading' | 'error'

let loaded: Charts | null = null
let pending: Promise<Charts> | null = null

/** Fetches the chart library once. A failed attempt can be repeated. */
export const loadCharts = (): Promise<Charts> => {
  pending ??= import('./recharts').then(
    (charts) => (loaded = charts),
    async (error) => {
      await reloadIfOutdated()
      pending = null
      throw error
    },
  )
  return pending
}

/** The chart library arrives after the text, so the page can show results without it. */
export const useCharts = (): ChartsState => {
  const [state, setState] = useState<ChartsState>(() => loaded ?? 'loading')

  useEffect(() => {
    if (state !== 'loading') return
    let isCurrent = true
    // Drawing every chart is slow on a phone; a transition lets taps and scrolling go first
    const update = (next: ChartsState): void => {
      if (isCurrent) startTransition(() => setState(next))
    }
    loadCharts().then(update, () => update('error'))
    return () => {
      isCurrent = false
    }
  }, [state])

  return state
}
