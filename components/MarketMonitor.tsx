import React, { useState, useEffect } from 'react'
import { RefreshCw, AlertCircle, Maximize2, X } from 'lucide-react'
import { useTranslation } from '../services/i18n'

export const MarketMonitor: React.FC = () => {
  const { t, language } = useTranslation()
  const [isLoading, setIsLoading] = useState(true)
  const [showWarning, setShowWarning] = useState(true)
  const [key, setKey] = useState(0)

  const MONITOR_URL = 'https://qqq-buyer-monitor.vercel.app/'

  useEffect(() => {
    const hidden = localStorage.getItem('hide_monitor_warning') === 'true'
    if (hidden) {
      setShowWarning(false)
    }
  }, [])

  const handleDismissWarning = () => {
    setShowWarning(false)
    localStorage.setItem('hide_monitor_warning', 'true')
  }

  const handleRefresh = () => {
    setIsLoading(true)
    setKey((prev) => prev + 1)
  }

  return (
    <div className="flex flex-col h-[calc(100dvh-10.5rem)] md:h-[calc(100dvh-6.5rem)] lg:h-[calc(100dvh-7rem)] w-full bg-white rounded-2xl shadow-card border border-slate-200/85 overflow-hidden">
      {/* Header Toolbar */}
      <div className="flex items-center justify-between px-4 sm:px-5 py-3 border-b border-slate-200/80 bg-white flex-shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-2 h-2 rounded-full bg-emerald-500 flex-shrink-0" />
          <h2 className="font-semibold text-sm sm:text-base text-slate-900 truncate">
            {t('liveMonitorTitle') || 'QQQ Market Monitor'}
          </h2>
        </div>

        <div className="flex items-center gap-1.5 flex-shrink-0">
          <button
            type="button"
            onClick={handleRefresh}
            className="p-2 hover:bg-slate-100 rounded-lg text-slate-600 hover:text-slate-900 transition-colors duration-150"
            title={t('refresh')}
            aria-label={t('refresh')}
          >
            <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
          </button>
          <a
            href={MONITOR_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="p-2 hover:bg-slate-100 rounded-lg text-slate-600 hover:text-slate-900 transition-colors duration-150"
            title={t('openInNewTab')}
            aria-label={t('openInNewTab')}
          >
            <Maximize2 className="w-4 h-4" />
          </a>
        </div>
      </div>

      {/* Experimental Disclaimer Banner (Preserves exact text & title for E2E contract) */}
      {showWarning && (
        <div className="bg-amber-50/85 border-b border-amber-200/90 px-4 sm:px-5 py-3.5 flex items-start gap-3 relative flex-shrink-0">
          <AlertCircle className="w-5 h-5 text-amber-700 mt-0.5 flex-shrink-0" />
          <div className="text-amber-950 text-xs sm:text-sm leading-relaxed pr-8 space-y-1">
            <div className="font-semibold text-xs tracking-wide text-amber-800">
              EXPERIMENTAL / DISCLAIMER
            </div>
            {language === 'zh-CN' || language === 'zh-TW' ? (
              <>
                <p className="font-medium text-amber-950">
                  【实验性质声明】此功能属于开发者个人的学习与研究，并非成熟的金融产品。
                </p>
                <p className="text-amber-900/90">
                  请注意，本功能与 CLEC (Nasdaq-100/QQQ Strategy)
                  项目本身并无任何关联。不推荐将其作为投资建议，请勿依赖此数据辅助真实的投资决策。
                </p>
              </>
            ) : (
              <>
                <p className="font-medium text-amber-950">
                  [Experimental Disclaimer] This feature is for personal learning and research only.
                </p>
                <p className="text-amber-900/90">
                  This feature is not affiliated with the core CLEC project and is not investment
                  advice. Use at your own risk.
                </p>
              </>
            )}
          </div>
          <button
            type="button"
            onClick={handleDismissWarning}
            className="absolute top-2.5 right-2.5 p-1.5 rounded-lg hover:bg-amber-100 text-amber-700 hover:text-amber-950 transition-colors duration-150"
            title="Dismiss Warning"
            aria-label="Dismiss Warning"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Embedded Signal Viewport */}
      <div className="relative flex-1 w-full bg-[#0B1120]">
        {isLoading && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#0B1120] text-slate-100 z-10">
            <div className="w-9 h-9 border-2 border-white/15 border-t-blue-400 rounded-full animate-spin mb-3.5" />
            <p className="text-xs sm:text-sm font-medium text-slate-300">
              {t('connectingMonitor') || 'Connecting to secure signal...'}
            </p>
          </div>
        )}
        <iframe
          key={key}
          src={MONITOR_URL}
          className="w-full h-full border-none"
          onLoad={() => setIsLoading(false)}
          title="QQQ Buyer Monitor"
          sandbox="allow-scripts allow-same-origin allow-popups"
        />
      </div>

      {/* Footer Context */}
      <div className="px-4 sm:px-5 py-2.5 border-t border-slate-200/80 bg-slate-50/80 text-xs text-slate-500 flex items-center gap-2 flex-shrink-0">
        <AlertCircle className="w-3.5 h-3.5 flex-shrink-0 text-slate-400" />
        <span className="truncate">
          {t('monitorDisclaimer') ||
            'Real-time signals provided by QQQ-Buyer-Monitor. For execution reference only.'}
        </span>
      </div>
    </div>
  )
}
