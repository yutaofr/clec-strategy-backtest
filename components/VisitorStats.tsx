import React from 'react'
import { Analytics } from '@vercel/analytics/react'
import { shouldRenderVercelAnalytics } from '../services/analytics'

export const VisitorStats: React.FC = () => {
  const rawProvider = import.meta.env.VITE_ANALYTICS_PROVIDER
  const show = shouldRenderVercelAnalytics(
    typeof rawProvider === 'string' ? rawProvider : undefined,
    import.meta.env.VITE_IS_VERCEL_DEPLOY === 'true',
  )
  return show ? <Analytics /> : null
}
