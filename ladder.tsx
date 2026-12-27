import './fonts'
import React from 'react'
import ReactDOM from 'react-dom/client'
import { LadderPage } from './components/ladder/LadderPage'
import { VisitorStats } from './components/VisitorStats'
import { initAnalytics } from './services/analytics'
import { LanguageProvider } from './services/i18n'
import './index.css'

initAnalytics()

const rootElement = document.getElementById('root')
if (!rootElement) {
  throw new Error('Could not find root element to mount to')
}

ReactDOM.createRoot(rootElement).render(
  <React.StrictMode>
    <LanguageProvider>
      <LadderPage />
      <VisitorStats />
    </LanguageProvider>
  </React.StrictMode>,
)
