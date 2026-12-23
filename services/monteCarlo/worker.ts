import { MARKET_DATA } from '../../constants'
import { runMonteCarlo } from './runner'
import { buildReturnFactors } from './sampler'
import { MonteCarloRequest, MonteCarloWorkerMessage } from './types'

const post = (message: MonteCarloWorkerMessage): void => self.postMessage(message)

self.onmessage = ({ data }: MessageEvent<MonteCarloRequest>): void => {
  try {
    const summaries = runMonteCarlo(data, buildReturnFactors(MARKET_DATA), (done, total) =>
      post({ type: 'progress', done, total }),
    )
    post({ type: 'result', summaries })
  } catch (error) {
    post({ type: 'error', message: error instanceof Error ? error.message : String(error) })
  }
}
