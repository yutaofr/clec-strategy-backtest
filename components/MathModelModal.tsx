import React, { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { X, Calculator } from 'lucide-react'
import { useTranslation } from '../services/i18n'
import { acquireBodyScrollLock } from '../services/scrollLock'

interface MathModelModalProps {
  onClose: () => void
}

export const MathModelModal: React.FC<MathModelModalProps> = ({ onClose }) => {
  const { t } = useTranslation()

  useEffect(() => {
    const releaseScrollLock = acquireBodyScrollLock()
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      releaseScrollLock()
    }
  }, [onClose])

  const metrics = [
    {
      title: t('math_twr'),
      expl: t('math_twr_expl'),
      formula: t('math_twr_formula'),
    },
    {
      title: t('math_cagr'),
      expl: t('math_cagr_expl'),
      formula: t('math_cagr_formula'),
    },
    {
      title: t('math_irr'),
      expl: t('math_irr_expl'),
      formula: t('math_irr_formula'),
    },
    {
      title: t('math_dd'),
      expl: t('math_dd_expl'),
      formula: t('math_dd_formula'),
    },
    {
      title: t('math_vol'),
      expl: t('math_vol_expl'),
      formula: t('math_vol_formula'),
    },
    {
      title: t('math_sharpe'),
      expl: t('math_sharpe_expl'),
      formula: t('math_sharpe_formula'),
    },
    {
      title: t('math_calmar'),
      expl: t('math_calmar_expl'),
      formula: t('math_calmar_formula'),
    },
    {
      title: t('math_pain'),
      expl: t('math_pain_expl'),
      formula: t('math_pain_formula'),
    },
  ]

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="math-modal-title"
      className="fixed inset-0 z-[110] bg-slate-950/50 backdrop-blur-[3px] flex items-end sm:items-center justify-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="bg-white w-full sm:max-w-4xl max-h-[90dvh] rounded-t-2xl sm:rounded-2xl shadow-elevated border border-slate-200/80 flex flex-col overflow-hidden animate-modal-in"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 sm:px-6 py-4 border-b border-slate-200/80 flex justify-between items-center bg-white flex-shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center">
              <Calculator className="w-4 h-4" />
            </div>
            <h2 id="math-modal-title" className="text-base sm:text-lg font-bold text-slate-900">
              {t('math_title')}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('close')}
            className="p-2 min-w-[40px] min-h-[40px] flex items-center justify-center hover:bg-slate-100 rounded-lg transition-colors duration-150 text-slate-500 hover:text-slate-900"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-5 sm:p-6 overflow-y-auto overscroll-contain custom-scrollbar grid grid-cols-1 md:grid-cols-2 gap-4 bg-canvas">
          {metrics.map((item) => (
            <div
              key={item.title}
              className="bg-white p-4 rounded-xl border border-slate-200/85 shadow-subtle flex flex-col justify-between gap-3"
            >
              <div>
                <h3 className="font-semibold text-sm text-slate-900">{item.title}</h3>
                <p className="text-xs text-slate-600 leading-relaxed mt-1.5">{item.expl}</p>
              </div>
              <div className="bg-slate-900 text-slate-100 px-3.5 py-2.5 rounded-lg border-l-2 border-l-blue-500 font-mono text-[11px] sm:text-xs break-words overflow-x-auto tabular-nums">
                {item.formula}
              </div>
            </div>
          ))}
        </div>

        {/* Footer */}
        <div className="px-5 sm:px-6 pt-3.5 pb-[calc(0.875rem+env(safe-area-inset-bottom,0px))] border-t border-slate-200/80 bg-white flex justify-end flex-shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-sm font-semibold transition-colors duration-150"
          >
            {t('done')}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
