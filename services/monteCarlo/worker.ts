import { MARKET_DATA } from '../../constants'
import { findPlanLimit } from './limits'
import { runMonteCarlo } from './runner'
import { buildReturnFactors } from './sampler'
import { MonteCarloRequest, MonteCarloWorkerMessage } from './types'

const post = (message: MonteCarloWorkerMessage): void => self.postMessage(message)

self.onmessage = ({ data }: MessageEvent<MonteCarloRequest>): void => {
  try {
    const factors = buildReturnFactors(MARKET_DATA)
    const summaries = runMonteCarlo(data, factors, (done, total) =>
      post({ type: 'progress', done, total }),
    )
    post({ type: 'result', summaries })
    // The limits take longer, so they follow one plan at a time
    data.plans.forEach((plan, planIndex) =>
      post({ type: 'limit', planIndex, limit: findPlanLimit(plan, data, factors) }),
    )
    post({ type: 'done' })
  } catch (error) {
    post({ type: 'error', message: error instanceof Error ? error.message : String(error) })
  }
}
