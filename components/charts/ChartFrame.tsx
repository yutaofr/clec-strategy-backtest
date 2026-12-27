import React from 'react'
import { useTranslation } from '../../services/i18n'
import { Charts, useCharts } from './useCharts'

interface ChartFrameProps {
  children: (charts: Charts) => React.ReactElement
  /** Shorter failure message, for charts below the first one */
  compact?: boolean
}

/** Draws a chart once the chart library has arrived. The parent sets the height. */
export const ChartFrame: React.FC<ChartFrameProps> = ({ children, compact = false }) => {
  const { t } = useTranslation()
  const charts = useCharts()

  if (charts === 'loading') {
    return (
      <div
        data-testid="chart-loading"
        aria-busy="true"
        className="h-full flex items-center justify-center rounded-xl bg-slate-50 text-xs text-slate-500"
      >
        {t('chart_loading')}
      </div>
    )
  }

  if (charts === 'error' && compact) {
    return (
      <div className="h-full flex flex-wrap items-center justify-center content-center gap-x-2 rounded-xl bg-slate-50 px-4 text-center text-xs text-slate-600">
        <span>{t('chart_unavailable')}</span>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="min-h-[36px] px-1 font-medium text-blue-700 underline underline-offset-2 hover:text-blue-800"
        >
          {t('chart_reload')}
        </button>
      </div>
    )
  }

  if (charts === 'error') {
    return (
      <div
        data-testid="chart-error"
        className="h-full flex flex-col items-center justify-center gap-3 rounded-xl bg-slate-50 px-4 text-center text-xs text-slate-600"
      >
        {t('chart_error')}
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="h-9 px-3.5 rounded-xl border border-slate-200/90 bg-white text-slate-700 hover:border-slate-300 font-medium shadow-subtle transition-colors duration-150"
        >
          {t('chart_reload')}
        </button>
      </div>
    )
  }

  const { ResponsiveContainer } = charts
  return (
    <ResponsiveContainer width="100%" height="100%">
      {children(charts)}
    </ResponsiveContainer>
  )
}
