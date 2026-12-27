import React, { useState } from 'react'
import { useTranslation } from '../../services/i18n'
import type { LadderMarket, LadderResult } from '../../services/ladder/ladder'
import { fill, formatPrice, levelState, type LevelState } from './format'

const BUTTON_STYLES: Record<LevelState, string> = {
  close: 'bg-slate-50 border-slate-200 text-slate-600',
  intraday: 'bg-amber-50 border-amber-300 text-amber-800',
  next: 'bg-blue-50 border-blue-300 text-blue-700',
  open: 'bg-white border-slate-300 text-slate-900',
}

export const MainlandFunds: React.FC<{ data: LadderMarket; ladder: LadderResult }> = ({
  data,
  ladder,
}) => {
  const { t } = useTranslation()
  const { levels, next } = ladder
  const [chosen, setChosen] = useState<number | null>(null)
  const percent = chosen ?? next ?? levels[levels.length - 1].percent
  const index = levels.findIndex((level) => level.percent === percent)
  const refused = data.funds.filter((fund) => fund.belowLimit?.[index])
  const allRefused = refused.length === data.funds.filter((fund) => fund.prices.length > 0).length

  return (
    <>
      <div
        role="group"
        aria-label={t('ladderChooseLevel')}
        className="grid grid-cols-4 sm:grid-cols-7 gap-1.5 mb-3"
      >
        {levels.map((level) => {
          const state = levelState(level.percent, level.hit, next)
          const active = level.percent === percent
          return (
            <button
              key={level.percent}
              type="button"
              aria-pressed={active}
              onClick={() => setChosen(level.percent)}
              className={`min-h-[46px] px-0.5 py-1 rounded-lg border leading-tight transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-1 ${
                active ? 'bg-blue-700 border-blue-700 text-white' : BUTTON_STYLES[state]
              }`}
            >
              <span className="block text-[13px] font-bold">{level.percent}%</span>
              <span className="block text-[10px] sm:text-[11px] font-semibold">
                {t(`ladder_${state}`)}
              </span>
            </button>
          )
        })}
      </div>

      <p className="mb-2 rounded-lg border border-amber-300 border-l-[3px] border-l-amber-700 bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-900">
        {t('ladderPremium')}
      </p>
      <div role="status">
        {refused.length > 0 && (
          <p className="mb-2 rounded-lg border border-red-200 border-l-[3px] border-l-red-600 bg-red-50 px-3 py-2 text-xs font-semibold leading-relaxed text-red-800">
            {fill(t(allRefused ? 'ladderAllBelowLimit' : 'ladderSomeBelowLimit'), {
              level: `${percent}%`,
            })}
          </p>
        )}
      </div>

      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="text-xs font-semibold text-slate-600 border-b border-slate-200">
            <th scope="col" className="py-2 px-1 text-left">
              {t('ladderFund')}
            </th>
            <th scope="col" className="py-2 px-1 text-right">
              {fill(t('ladderPriceAt'), { level: `${percent}%` })}
            </th>
          </tr>
        </thead>
        <tbody>
          {data.funds.map(({ code, prices, belowLimit }) => (
            <tr key={code} className="border-b border-slate-100 last:border-0">
              <th scope="row" className="py-2.5 px-1 text-left font-semibold text-slate-900">
                <span className="inline-block min-w-[4.5em] mr-2">{t(`fund_${code}`)}</span>
                <span className="font-mono text-xs font-normal text-slate-600">{code}</span>
              </th>
              <td className="py-2.5 px-1 text-right whitespace-nowrap">
                {!allRefused && belowLimit?.[index] && (
                  <span className="mr-2 text-[11px] font-semibold text-red-800">
                    {t('ladderBelowLimit')}
                  </span>
                )}
                <span className="font-mono text-[15px] font-semibold text-slate-900">
                  {prices.length > 0 ? formatPrice('cn', prices[index]) : t('ladderMissing')}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  )
}
