import './fonts'
import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import { loadCharts } from './components/charts/useCharts'
import { initAnalytics } from './services/analytics'
import './index.css'

initAnalytics()
// Start this download now, not when the first chart appears. ChartFrame shows any failure.
loadCharts().catch(() => undefined)

const rootElement = document.getElementById('root')
if (!rootElement) {
  throw new Error('Could not find root element to mount to')
}

const root = ReactDOM.createRoot(rootElement)
root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
