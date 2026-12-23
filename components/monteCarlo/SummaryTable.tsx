import React from 'react'
import { useTranslation } from '../../services/i18n'
import {
  formatDrawdown,
  formatProbability,
  formatShortCurrency,
} from '../../services/monteCarlo/chart'
import { WithdrawalSource } from '../../services/monteCarlo/limits'
import { PlanLimit, PlanSummary } from '../../services/monteCarlo/types'
import { LimitValue } from './LimitValue'

const HEADER_CLASS = 'px-3 py-3 text-right align-top'
const CELL_CLASS = 'px-3 py-3 text-right font-mono font-semibold tabular-nums whitespace-nowrap'

export interface SummaryRow {
  summary: PlanSummary
  limit: PlanLimit | null | undefined // undefined until it has been worked out
  partialSources: WithdrawalSource[]
}

interface SummaryTableProps {
  rows: SummaryRow[]
  target: number
  isPending: boolean // Limits are still being worked out
}

const PlanName: React.FC<{ row: SummaryRow }> = ({ row: { summary, partialSources } }) => {
  const { t } = useTranslation()
  const assets = partialSources.map((source) => (source === 'CASH' ? t('mc_cash') : source))
  return (
    <span className="flex items-start gap-2 min-w-0">
      <span
        className="w-2.5 h-2.5 mt-1 rounded-full flex-shrink-0"
        style={{ backgroundColor: summary.color }}
      />
      <span className="min-w-0 break-words">
        {summary.name}
        {assets.length > 0 && (
          <span className="block w-fit mt-1 px-2 py-0.5 rounded-md bg-amber-100/80 text-xs font-semibold text-amber-800">
            {t(partialSources.includes('CASH') ? 'mc_uses_only' : 'mc_sells_only').replace(
              '{assets}',
              assets.join(' + '),
            )}
          </span>
        )}
      </span>
    </span>
  )
}

const RuinRisk: React.FC<{ summary: PlanSummary }> = ({ summary }) => (
  <span className={summary.ruin ? 'text-red-700' : 'text-emerald-700'}>
    {formatProbability(summary.ruinProbability)}
  </span>
)

const FinalBalance: React.FC<{ summary: PlanSummary }> = ({ summary: { finalBalance } }) => (
  <>
    {formatShortCurrency(finalBalance.p50, 2)} / {formatShortCurrency(finalBalance.p5, 2)}
  </>
)

const Drawdown: React.FC<{ summary: PlanSummary }> = ({ summary: { maxDrawdown } }) => (
  <span className="text-red-600">
    {formatDrawdown(maxDrawdown.p50)} / {formatDrawdown(maxDrawdown.p95)}
  </span>
)

/** One table on wide screens, one card per plan on phones. */
export const SummaryTable: React.FC<SummaryTableProps> = ({ rows, target, isPending }) => {
  const { t } = useTranslation()
  const range = t('mc_col_range')
  const measures = rows.flatMap(({ limit }) => (limit ? [limit.measure] : []))
  const notes = [
    measures.includes('MONTHLY_WITHDRAWAL') && 'mc_withdrawal_note',
    measures.some((measure) => measure !== 'MONTHLY_WITHDRAWAL') && 'mc_loan_note',
    rows.some((row) => row.partialSources.length > 0) && 'mc_sells_note',
  ].filter((note) => note !== false)

  return (
    <div>
      <div className="hidden sm:block overflow-x-auto custom-scrollbar rounded-xl border border-slate-200/85">
        <table className="w-full text-[13px] border-collapse" data-testid="mc-table">
          <caption className="sr-only">{t('mc_table_caption')}</caption>
          <thead className="bg-slate-50/80 border-b border-slate-200/80 text-xs font-semibold text-slate-600">
            <tr>
              <th scope="col" className="px-3 py-3 text-left align-top">
                {t('mc_col_plan')}
              </th>
              {[
                [t('mc_col_ruin'), ''],
                [t('mc_col_balance'), range],
                [t('mc_col_drawdown'), range],
                [t('mc_col_limit'), t('mc_col_limit_hint')],
              ].map(([title, hint]) => (
                <th key={title} scope="col" className={HEADER_CLASS}>
                  {title}
                  <span className="block mt-0.5 font-normal text-slate-500">{hint}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-slate-900">
            {rows.map((row, index) => (
              <tr key={index} className="hover:bg-slate-50/80 transition-colors duration-150">
                <th scope="row" className="px-3 py-3 text-left font-semibold">
                  <PlanName row={row} />
                </th>
                <td className={CELL_CLASS}>
                  <RuinRisk summary={row.summary} />
                </td>
                <td className={CELL_CLASS}>
                  <FinalBalance summary={row.summary} />
                </td>
                <td className={CELL_CLASS}>
                  <Drawdown summary={row.summary} />
                </td>
                <td className={`${CELL_CLASS} bg-blue-50/40`}>
                  <LimitValue limit={row.limit} isPending={isPending} target={target} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ul className="sm:hidden space-y-2.5" data-testid="mc-cards">
        {rows.map((row, index) => (
          <li key={index} className="rounded-xl border border-slate-200/85 p-3 text-xs">
            <div className="flex items-start justify-between gap-3 text-[13px] font-semibold text-slate-900">
              <PlanName row={row} />
              <span className="flex-shrink-0 tabular-nums">
                <span className="mr-1.5 text-xs font-normal text-slate-500">
                  {t('mc_col_ruin')}
                </span>
                <RuinRisk summary={row.summary} />
              </span>
            </div>
            <dl className="mt-2 text-slate-500">
              {[
                [
                  `${t('mc_col_balance')} (${range.toLowerCase()})`,
                  <FinalBalance summary={row.summary} />,
                ],
                [
                  `${t('mc_col_drawdown')} (${range.toLowerCase()})`,
                  <Drawdown summary={row.summary} />,
                ],
                [
                  t('mc_col_limit'),
                  <LimitValue limit={row.limit} isPending={isPending} target={target} />,
                ],
              ].map(([label, value], line) => (
                <div
                  key={line}
                  className={`flex items-baseline justify-between gap-3 py-1 ${
                    line === 2 ? 'mt-1 pt-2 border-t border-slate-100' : ''
                  }`}
                >
                  <dt>{label}</dt>
                  <dd className="text-right font-mono font-semibold tabular-nums text-slate-900 whitespace-nowrap">
                    {value}
                  </dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>

      {notes.length > 0 && (
        <div className="mt-3 space-y-1 text-xs text-slate-500 leading-relaxed">
          {notes.map((note) => (
            <p key={note}>{t(note)}</p>
          ))}
        </div>
      )}
    </div>
  )
}
