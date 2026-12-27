import React from 'react'
import { useTranslation } from '../../services/i18n'
import type { LadderResult } from '../../services/ladder/ladder'
import { fill, formatDate, formatDrawdown } from './format'

const SCALE_END = 40
const SCALE_TICKS = [0, 5, 10, 15, 20, 25, 30, 35, 40]

const position = (percent: number): string =>
  `${(Math.min(Math.max(percent, 0), SCALE_END) / SCALE_END) * 100}%`

const Fact: React.FC<{ label: string; value: string; note?: string }> = ({
  label,
  value,
  note,
}) => (
  <span>
    {label} <strong className="font-semibold text-slate-900 whitespace-nowrap">{value}</strong>
    {note && (
      <>
        {note.startsWith(' ') ? ' ' : ''}
        <span className="whitespace-nowrap text-slate-600">{note.trimStart()}</span>
      </>
    )}
  </span>
)

export const LadderSummary: React.FC<{ ladder: LadderResult }> = ({ ladder }) => {
  const { t, language } = useTranslation()
  const { drawdown, deepestClose, deepestIntraday, levels, next } = ladder
  const touched = levels.filter((level) => level.hit === 'intraday').pop()
  const day = (date: string): string => formatDate(date, language)
  const peakPoints = ladder.peak.toLocaleString(language, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })

  return (
    <section
      aria-label={t('ladderNow')}
      className="bg-white rounded-2xl border border-slate-200/85 shadow-card p-3.5 sm:p-5"
    >
      <div className="grid grid-cols-[minmax(0,1fr)_auto] lg:flex lg:items-stretch lg:justify-between gap-x-2.5 lg:gap-x-6 gap-y-2">
        <div className="contents lg:flex lg:flex-col lg:justify-center lg:min-w-0">
          <div className="min-w-0 self-center lg:self-auto">
            <p className="text-xs font-medium text-slate-600">{t('ladderNow')}</p>
            <p className="mt-0.5 text-[2rem] lg:text-4xl font-bold tracking-tight leading-tight text-slate-900 whitespace-nowrap tabular-nums">
              {formatDrawdown(drawdown)}
            </p>
          </div>
          <p className="col-span-2 order-2 lg:order-none -mt-1 lg:mt-1 text-xs text-slate-600">
            {fill(t('ladderUsClose'), { date: day(ladder.date) })}
          </p>
        </div>

        <div className="col-span-2 order-3 lg:order-none flex flex-col justify-center bg-slate-50 border border-slate-200/85 rounded-xl px-3 py-2 lg:px-5 lg:py-3">
          <p className="text-xs font-medium text-slate-600">{t('ladderPeakLabel')}</p>
          <div className="mt-0.5 sm:flex sm:items-baseline sm:justify-between sm:gap-4 lg:block">
            <p className="text-lg lg:text-2xl font-bold tracking-tight leading-tight text-slate-900 whitespace-nowrap tabular-nums">
              {fill(t('ladderPeakPoints'), { points: peakPoints })}
            </p>
            <p className="mt-0.5 sm:mt-0 lg:mt-0.5 text-xs text-slate-600">
              {fill(t('ladderPeakDate'), { date: formatDate(ladder.peakDate, language, true) })}
            </p>
          </div>
        </div>

        <div className="order-1 lg:order-none self-center lg:self-stretch flex flex-col justify-center bg-blue-50 border border-blue-200 rounded-xl px-3 py-2 lg:px-5 lg:py-3 text-right">
          <p className="text-xs font-semibold text-blue-800 whitespace-nowrap">
            {t('ladderNextLevel')}
          </p>
          {next === null ? (
            <p className="mt-0.5 text-sm lg:text-base font-bold text-blue-800 whitespace-nowrap">
              {t('ladderAllReached')}
            </p>
          ) : (
            <p className="mt-0.5 text-2xl lg:text-3xl font-bold tracking-tight leading-tight text-blue-700 whitespace-nowrap tabular-nums">
              -{next}%
            </p>
          )}
          {touched && (
            <p className="mt-0.5 text-[11px] lg:text-xs text-slate-700 whitespace-nowrap">
              {fill(t('ladderTouched'), { level: `${touched.percent}%` })}
            </p>
          )}
        </div>
      </div>

      <div className="mt-3 pt-3 border-t border-slate-100">
        <div aria-hidden="true">
          <div className="relative h-3">
            <div className="relative h-full rounded-full bg-slate-200 overflow-hidden">
              {deepestIntraday > 0 && (
                <div
                  className="absolute inset-y-0 left-0 bg-blue-300 border-r-2 border-amber-700"
                  style={{ width: position(deepestIntraday * 100) }}
                />
              )}
              {drawdown > 0 && (
                <div
                  className="absolute inset-y-0 left-0 bg-blue-700"
                  style={{ width: position(drawdown * 100) }}
                />
              )}
              {levels.map(({ percent }) => (
                <span
                  key={percent}
                  className="absolute inset-y-0 w-px bg-white/80"
                  style={{ left: position(percent) }}
                />
              ))}
            </div>
            {next !== null && (
              <span
                className="absolute top-1/2 w-3.5 h-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white border-[3px] border-blue-700 shadow-subtle"
                style={{ left: position(next) }}
              />
            )}
          </div>
          <div className="relative h-4 mt-1.5 text-[11px] tabular-nums text-slate-600">
            {SCALE_TICKS.map((tick) => {
              const isEnd = tick === 0 || tick === SCALE_END
              const align =
                tick === 0 ? 'left-0' : tick === SCALE_END ? 'right-0' : '-translate-x-1/2'
              const tone = tick === next ? ' font-bold text-blue-700' : ''
              return (
                <span
                  key={tick}
                  className={`absolute whitespace-nowrap ${align}${tone}`}
                  style={isEnd ? undefined : { left: position(tick) }}
                >
                  {tick}
                  {isEnd ? '%' : <span className="hidden sm:inline">%</span>}
                </span>
              )
            })}
          </div>
        </div>

        <p className="mt-1.5 flex flex-wrap gap-x-4 gap-y-0.5 text-xs sm:text-[13px] leading-relaxed text-slate-700">
          <Fact
            label={t('ladderDeepest')}
            value={formatDrawdown(deepestIntraday)}
            note={fill(t('ladderDeepestDate'), { date: day(ladder.deepestIntradayDate) })}
          />
          <Fact label={t('ladderDeepestClose')} value={formatDrawdown(deepestClose)} />
        </p>
      </div>
    </section>
  )
}
