import React from 'react'
import { useTranslation } from '../../services/i18n'
import {
  formatDrawdown,
  formatProbability,
  formatShortCurrency,
} from '../../services/monteCarlo/chart'
import { PlanSummary } from '../../services/monteCarlo/types'
import { YearRange } from './YearRange'

const CELL_CLASS = 'px-1.5 sm:px-3 py-3 text-right font-mono tabular-nums'
const DETAIL_CLASS = 'block mt-0.5 font-sans text-xs text-slate-500'

interface SummaryTableProps {
  summaries: PlanSummary[]
}

export const SummaryTable: React.FC<SummaryTableProps> = ({ summaries }) => {
  const { t } = useTranslation()
  const columns = [
    [t('mc_col_ruin'), t('mc_col_ruin_hint')],
    [t('mc_col_loss'), t('mc_col_loss_hint')],
    [t('mc_col_balance'), t('mc_col_balance_hint')],
    [t('mc_col_drawdown'), t('mc_col_drawdown_hint')],
  ]

  return (
    <div>
      <div className="overflow-x-auto custom-scrollbar rounded-xl border border-slate-200/85">
        <table className="w-full text-xs sm:text-[13px] border-collapse" data-testid="mc-table">
          <caption className="sr-only">{t('mc_table_caption')}</caption>
          <thead className="bg-slate-50/80 border-b border-slate-200/80 text-xs font-semibold text-slate-600">
            <tr>
              <th scope="col" className="px-1.5 sm:px-3 py-3 text-left align-top">
                {t('mc_col_plan')}
              </th>
              {columns.map(([title, hint]) => (
                <th key={title} scope="col" className="px-1.5 sm:px-3 py-3 text-right align-top">
                  {title}
                  <span className="hidden sm:block mt-0.5 font-normal text-slate-500 min-w-[7.5rem]">
                    {hint}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-slate-900">
            {summaries.map((summary, index) => (
              <tr key={index} className="hover:bg-slate-50/80 transition-colors duration-150">
                <th
                  scope="row"
                  className="px-1.5 sm:px-3 py-3 text-left font-semibold min-w-[5rem] sm:min-w-[9rem]"
                >
                  <span className="flex items-center gap-2">
                    <span
                      className="w-2.5 h-2.5 rounded-full flex-shrink-0"
                      style={{ backgroundColor: summary.color }}
                    />
                    {summary.name}
                  </span>
                </th>
                <td className={CELL_CLASS}>
                  <span className={summary.ruin ? 'font-semibold text-red-700' : 'font-semibold'}>
                    {formatProbability(summary.ruinProbability)}
                  </span>
                  {summary.ruin && (
                    <span className={DETAIL_CLASS}>
                      <YearRange from={summary.ruin.years.p25} to={summary.ruin.years.p75} />
                    </span>
                  )}
                </td>
                <td className={`${CELL_CLASS} font-semibold`}>
                  {formatProbability(summary.lossProbability)}
                </td>
                <td className={`${CELL_CLASS} sm:whitespace-nowrap`}>
                  <span className="font-semibold">
                    {formatShortCurrency(summary.finalBalance.p50)}
                  </span>
                  <span className={DETAIL_CLASS}>
                    {formatShortCurrency(summary.finalBalance.p5)} –{' '}
                    {formatShortCurrency(summary.finalBalance.p95)}
                  </span>
                </td>
                <td className={CELL_CLASS}>
                  <span className="font-semibold text-red-600">
                    {formatDrawdown(summary.maxDrawdown.p50)}
                  </span>
                  <span className={DETAIL_CLASS}>
                    {t('mc_unlucky')} {formatDrawdown(summary.maxDrawdown.p95)}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {/* Phones have no room for the hints inside the column headers */}
      <dl className="sm:hidden mt-3 space-y-1.5 text-xs text-slate-500">
        {columns.map(([title, hint]) => (
          <div key={title}>
            <dt className="inline font-semibold text-slate-700">{title}</dt>{' '}
            <dd className="inline">{hint}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}
