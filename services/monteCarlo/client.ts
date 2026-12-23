import { MonteCarloRequest, MonteCarloWorkerMessage, PlanLimit, PlanSummary } from './types'

export interface MonteCarloHandlers {
  onProgress: (fraction: number) => void
  onResult: (summaries: PlanSummary[]) => void
  onLimit: (planIndex: number, limit: PlanLimit | null) => void
  /** After the result: no more limits will come, whether or not all of them could be found */
  onDone: () => void
  /** Before the result: there is nothing to show */
  onError: (message: string) => void
}

const createMonteCarloWorker = (): Worker =>
  new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })

/**
 * Runs one simulation in its own Web Worker, so the page stays responsive.
 * Returns a cancel function; after it is called no handler fires again.
 */
export const startMonteCarlo = (
  request: MonteCarloRequest,
  { onProgress, onResult, onLimit, onDone, onError }: MonteCarloHandlers,
  createWorker: () => Worker = createMonteCarloWorker,
): (() => void) => {
  let active = true
  let hasResult = false
  let worker: Worker | null = null

  const stop = (): void => {
    active = false
    worker?.terminate()
  }

  const fail = (message: string): void => {
    if (!active) return
    stop()
    if (hasResult) onDone()
    else onError(message)
  }

  try {
    worker = createWorker()
    worker.onmessage = ({ data }: MessageEvent<MonteCarloWorkerMessage>) => {
      if (!active) return
      if (data.type === 'progress') {
        onProgress(data.done / data.total)
      } else if (data.type === 'result') {
        hasResult = true
        onResult(data.summaries)
      } else if (data.type === 'limit') {
        onLimit(data.planIndex, data.limit)
      } else if (data.type === 'done') {
        stop()
        onDone()
      } else {
        fail(data.message)
      }
    }
    worker.onerror = (event) => fail(event.message || 'Worker failed to start')
    worker.postMessage(request)
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error))
  }

  return stop
}
