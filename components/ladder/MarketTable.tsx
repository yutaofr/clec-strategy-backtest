import React from 'react'
import { useTranslation } from '../../services/i18n'
import type { LadderMarket, LadderResult } from '../../services/ladder/ladder'
import { formatPrice, levelState, type LevelState } from './format'

const ROW_STYLES: Record<LevelState, string> = {
  close: 'bg-slate-50 text-slate-600',
  intraday: 'bg-amber-50/50 text-slate-700',
  next: 'bg-blue-50 font-bold text-slate-900',
  open: 'font-medium text-slate-900',
}

const BADGE_STYLES: Record<LevelState, string> = {
  close: 'bg-slate-100 border-slate-300 text-slate-600',
  intraday: 'bg-amber-100 border-amber-300 text-amber-800',
  next: 'bg-blue-700 border-blue-700 text-white',
  open: 'border-transparent text-slate-600 px-0',
}

interface MarketTableProps {
  market: 'us' | 'tw'
  data: LadderMarket
  ladder: LadderResult
}

export const MarketTable: React.FC<MarketTableProps> = ({ market, data, ladder }) => {
  const { t } = useTranslation()
  const cell = 'py-2.5 px-1.5 text-right whitespace-nowrap'

  return (
    <table className="w-full border-collapse text-[13px] sm:text-sm">
      <thead>
        <tr className="align-bottom text-xs font-semibold text-slate-600 border-b border-slate-200">
          <th scope="col" className="py-2 px-2 text-left">
            {t('ladderLevel')}
          </th>
          {data.funds.map(({ code }) => (
            <th key={code} scope="col" className="py-2 px-1.5 text-right">
              {t(`fund_${code}`)}
              {market === 'tw' && (
                <span className="block font-mono text-[11px] font-medium">{code}</span>
              )}
            </th>
          ))}
          <th scope="col" className="py-2 px-2 text-right">
            {t('ladderStatus')}
          </th>
        </tr>
      </thead>
      <tbody>
        {ladder.levels.map(({ percent, hit }, i) => {
          const state = levelState(percent, hit, ladder.next)
          return (
            <tr
              key={percent}
              className={`border-b border-slate-100 last:border-0 ${ROW_STYLES[state]}`}
            >
              <th
                scope="row"
                className={`py-2.5 px-2 text-left whitespace-nowrap tabular-nums ${
                  state === 'next'
                    ? 'font-bold text-blue-700 shadow-[inset_3px_0_0_#1d4ed8]'
                    : 'font-semibold'
                }`}
              >
                {percent}%
              </th>
              {data.funds.map(({ code, prices }) => (
                <td key={code} className={`${cell} font-mono tabular-nums`}>
                  {prices.length > 0 ? formatPrice(market, prices[i]) : t('ladderMissing')}
                </td>
              ))}
              <td className="py-2 px-2 text-right">
                <span
                  className={`inline-block px-1.5 py-0.5 rounded-md border text-[11px] font-semibold whitespace-nowrap ${BADGE_STYLES[state]}`}
                >
                  {t(`ladder_${state}`)}
                </span>
              </td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}
