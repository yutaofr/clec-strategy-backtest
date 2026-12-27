import React from 'react'
import { useTranslation } from '../../services/i18n'
import type { LadderResult } from '../../services/ladder/ladder'
import { fill, formatDate, formatDrawdown } from './format'

const SCALE_END = 40

const position = (percent: number): string =>
  `${(Math.min(Math.max(percent, 0), SCALE_END) / SCALE_END) * 100}%`

const Fact: React.FC<{ label: string; value: string; note?: string }> = ({
  label,
  value,
  note,
}) => (
  <span>
    {label} <strong className="font-semibold text-slate-900 whitespace-nowrap">{value}</strong>
    {note}
  </span>
)

export const LadderSummary: React.FC<{ ladder: LadderResult }> = ({ ladder }) => {
  const { t, language } = useTranslation()
  const { drawdown, deepestClose, deepestIntraday, levels, next } = ladder
  const touched = levels.filter((level) => level.hit === 'intraday').pop()
  const day = (date: string): string => formatDate(date, language)

  return (
    <section
      aria-label={t('ladderNow')}
      className="bg-white rounded-2xl border border-slate-200/85 shadow-card p-3.5 sm:p-5 grid grid-cols-[minmax(0,1fr)_auto] lg:grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-4 lg:gap-x-8 gap-y-3"
    >
      <div className="min-w-0">
        <p className="text-xs font-medium text-slate-600">{t('ladderNow')}</p>
        <p className="mt-0.5 text-[2rem] lg:text-4xl font-bold tracking-tight leading-tight text-slate-900 whitespace-nowrap">
          {formatDrawdown(drawdown)}
        </p>
        <p className="mt-0.5 text-xs text-slate-600">
          {fill(t('ladderUsClose'), { date: day(ladder.date) })}
        </p>
      </div>

      <div className="lg:order-last bg-blue-50 border border-blue-200 rounded-xl px-3.5 py-2 lg:px-4 lg:py-3 text-right">
        <p className="text-xs font-semibold text-blue-800">{t('ladderNextLevel')}</p>
        {next === null ? (
          <p className="mt-0.5 text-sm font-semibold text-blue-800">{t('ladderAllReached')}</p>
        ) : (
          <p className="mt-0.5 text-2xl lg:text-3xl font-bold tracking-tight leading-tight text-blue-700">
            -{next}%
          </p>
        )}
        {touched && (
          <p className="mt-0.5 text-xs text-slate-700">
            {fill(t('ladderTouched'), { level: `${touched.percent}%` })}
          </p>
        )}
      </div>

      <div className="col-span-2 lg:col-span-1 min-w-0">
        <div aria-hidden="true">
          <div className="relative h-3 rounded-full bg-slate-200">
            <div
              className="absolute inset-y-0 left-0 rounded-l-full bg-blue-300 border-r-2 border-amber-700"
              style={{ width: position(deepestIntraday * 100) }}
            />
            <div
              className="absolute inset-y-0 left-0 rounded-l-full bg-blue-700"
              style={{ width: position(drawdown * 100) }}
            />
            {levels.map(({ percent }) => (
              <span
                key={percent}
                className="absolute inset-y-0 w-px bg-white/80"
                style={{ left: position(percent) }}
              />
            ))}
            {next !== null && (
              <span
                className="absolute top-1/2 w-3.5 h-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white border-[3px] border-blue-700 shadow-subtle"
                style={{ left: position(next) }}
              />
            )}
          </div>
          <div className="relative h-4 mt-1 text-[11px] text-slate-600">
            <span className="absolute left-0">0%</span>
            {next !== null && (
              <span
                className="absolute -translate-x-1/2 font-bold text-blue-700"
                style={{ left: position(next) }}
              >
                {next}%
              </span>
            )}
            <span className="absolute right-0">{SCALE_END}%</span>
          </div>
        </div>

        <p className="mt-1.5 flex flex-wrap gap-x-4 text-[13px] leading-relaxed text-slate-700">
          <Fact
            label={t('ladderDeepest')}
            value={formatDrawdown(deepestIntraday)}
            note={fill(t('ladderDeepestDate'), { date: day(ladder.deepestIntradayDate) })}
          />
          <Fact label={t('ladderDeepestClose')} value={formatDrawdown(deepestClose)} />
        </p>
        <p className="text-xs leading-relaxed text-slate-600">
          {fill(t('ladderPeak'), {
            points: ladder.peak.toLocaleString(language, { minimumFractionDigits: 2 }),
            date: formatDate(ladder.peakDate, language, true),
          })}
        </p>
      </div>
    </section>
  )
}
