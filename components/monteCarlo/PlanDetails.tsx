import React, { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { useTranslation } from '../../services/i18n'
import { formatProbability } from '../../services/monteCarlo/chart'
import { PlanSummary } from '../../services/monteCarlo/types'
import { BalanceRangeChart } from './BalanceRangeChart'
import { RuinDetails } from './RuinDetails'

interface PlanDetailsProps {
  summaries: PlanSummary[]
}

/** Closed by default. The charts are built only once it is opened. */
export const PlanDetails: React.FC<PlanDetailsProps> = ({ summaries }) => {
  const { t } = useTranslation()
  const [isOpen, setIsOpen] = useState(false)
  const [selectedIndex, setSelectedIndex] = useState(0)
  const selected = summaries[selectedIndex]

  return (
    <div className="rounded-xl border border-slate-200/85">
      <button
        type="button"
        data-testid="mc-details"
        aria-expanded={isOpen}
        onClick={() => setIsOpen(!isOpen)}
        className="w-full flex items-center gap-3 px-4 py-3 rounded-xl text-left text-xs sm:text-[13px] hover:bg-slate-50 transition-colors duration-150"
      >
        <span className="flex-1 min-w-0">
          <span className="mr-2 font-semibold text-slate-900">{t('mc_details')}</span>
          <span className="text-slate-500">{t('mc_details_hint')}</span>
        </span>
        <ChevronDown
          className={`w-4 h-4 flex-shrink-0 text-slate-500 transition-transform duration-150 ${
            isOpen ? 'rotate-180' : ''
          }`}
        />
      </button>

      {isOpen && (
        <div className="px-4 pb-4 pt-4 space-y-6 border-t border-slate-100">
          {summaries.length > 1 && (
            <label className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-xs font-semibold text-slate-600">
              {t('mc_view_plan')}
              <select
                data-testid="mc-plan-select"
                value={selectedIndex}
                onChange={(e) => setSelectedIndex(Number(e.target.value))}
                className="max-w-full h-9 px-3 rounded-xl border border-slate-200/90 bg-white text-slate-900 hover:border-slate-300 text-base sm:text-sm font-medium shadow-subtle transition-colors duration-150"
              >
                {summaries.map((summary, index) => (
                  <option key={index} value={index}>
                    {summary.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <RuinDetails summary={selected} />
          <div>
            <h4 className="text-sm font-semibold text-slate-900">
              {t('mc_loss')}{' '}
              <span className="ml-1 font-mono tabular-nums">
                {formatProbability(selected.lossProbability)}
              </span>
            </h4>
            <p className="text-xs text-slate-500 mt-1">{t('mc_loss_desc')}</p>
          </div>
          <div>
            <h4 className="text-sm font-semibold text-slate-900">{t('mc_chart_title')}</h4>
            <p className="text-xs text-slate-500 mt-1 mb-3">{t('mc_chart_subtitle')}</p>
            <BalanceRangeChart summary={selected} />
          </div>
          <p className="text-xs text-slate-500 leading-relaxed">{t('mc_note')}</p>
        </div>
      )}
    </div>
  )
}
