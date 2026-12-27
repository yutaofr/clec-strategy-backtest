import React, { useMemo, useState } from 'react'
import { AlertTriangle, X } from 'lucide-react'
import { clsx } from 'clsx'
import { SimulationResult } from '../../types'
import { buildRiskReturnSet, ReturnMetric, RiskMetric } from '../../services/riskReturn'
import { useTranslation } from '../../services/i18n'
import { ChartFrame } from '../charts/ChartFrame'
import { PointSwatch } from './PointMark'
import { RiskReturnMenu } from './RiskReturnMenu'
import { ActivePoints, RiskReturnPlot } from './RiskReturnPlot'
import { RiskReturnReadout } from './RiskReturnReadout'

const LEGEND_LIMIT = 20
const WIPED_OUT_LIMIT = 4
const MIN_MONTHS = 3

interface RiskReturnCardProps {
  results: SimulationResult[]
}

export const RiskReturnCard: React.FC<RiskReturnCardProps> = ({ results }) => {
  const { t } = useTranslation()
  const [returnMetric, setReturnMetric] = useState<ReturnMetric>('twr')
  const [riskMetric, setRiskMetric] = useState<RiskMetric>('volatility')
  const [showLine, setShowLine] = useState(true)
  const [active, setActive] = useState<ActivePoints | null>(null)
  const [showAllWipedOut, setShowAllWipedOut] = useState(false)

  const { points, wipedOut } = useMemo(() => buildRiskReturnSet(results), [results])
  const benchmarks = points.filter((p) => p.isBenchmark)
  const configCount = points.length - benchmarks.length

  const hasEnoughMonths = (results[0]?.history.length ?? 0) >= MIN_MONTHS
  const emptyMessage = !hasEnoughMonths ? t('rr_short') : points.length === 0 ? t('rr_none') : null

  const pinnedPoints = active?.pinned ? points.filter((p) => active.ids.includes(p.id)) : []
  const visibleWipedOut = showAllWipedOut ? wipedOut : wipedOut.slice(0, WIPED_OUT_LIMIT)
  const hiddenWipedOutCount = wipedOut.length - WIPED_OUT_LIMIT

  const subtitle = t(returnMetric === 'irr' ? 'rr_subtitle_irr' : 'rr_subtitle')
    .replace('{return}', t(`rr_${returnMetric}`))
    .replace('{risk}', t(`rr_${riskMetric}`))
  const countLabel = (name: string, count: number) =>
    t('rr_count').replace('{name}', name).replace('{n}', String(count))

  return (
    <div
      id="risk-return-chart"
      className="mt-4 bg-white p-4 sm:p-6 rounded-2xl border border-slate-200/85 shadow-card"
    >
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 mb-4">
        <div className="min-w-0">
          <h3 className="text-base font-semibold tracking-[-0.015em] text-slate-900">
            {t('rr_title')}
          </h3>
          {!emptyMessage && (
            <p className="text-xs sm:text-sm text-slate-500 mt-1" data-testid="rr-subtitle">
              {subtitle}
            </p>
          )}
        </div>
        {!emptyMessage && (
          <RiskReturnMenu
            returnMetric={returnMetric}
            riskMetric={riskMetric}
            showLine={showLine}
            onReturnMetricChange={setReturnMetric}
            onRiskMetricChange={setRiskMetric}
            onShowLineChange={setShowLine}
          />
        )}
      </div>

      {emptyMessage ? (
        <p className="py-8 text-center text-sm text-slate-500">{emptyMessage}</p>
      ) : (
        <>
          <div className="h-[300px] sm:h-[380px]">
            <ChartFrame compact>
              {() => (
                <RiskReturnPlot
                  points={points}
                  returnMetric={returnMetric}
                  riskMetric={riskMetric}
                  showLine={showLine}
                  active={active}
                  onActiveChange={setActive}
                />
              )}
            </ChartFrame>
          </div>

          {pinnedPoints.length > 0 ? (
            <div
              data-testid="rr-pinned"
              className="mt-3 flex items-start gap-2 bg-slate-50/90 border border-slate-200/80 rounded-xl px-3.5 py-2.5"
            >
              <div className="flex-1 min-w-0">
                <RiskReturnReadout
                  points={pinnedPoints}
                  returnMetric={returnMetric}
                  riskMetric={riskMetric}
                />
              </div>
              <button
                type="button"
                onClick={() => setActive(null)}
                aria-label={t('rr_clear')}
                className="p-1.5 -mr-1.5 -mt-1 rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <p className="mt-2 hidden [@media(hover:none)]:block text-center text-xs text-slate-500">
              {t('rr_tap')}
            </p>
          )}

          <div className="mt-3 flex flex-wrap justify-center gap-1.5 text-xs text-slate-700">
            {points.length <= LEGEND_LIMIT ? (
              points.map((point) => (
                <button
                  key={point.id}
                  type="button"
                  data-testid="rr-legend"
                  onPointerEnter={(e) => {
                    if (e.pointerType === 'mouse') setActive({ ids: [point.id], pinned: false })
                  }}
                  onPointerLeave={(e) => {
                    if (e.pointerType === 'mouse') setActive(null)
                  }}
                  onPointerUp={(e) => {
                    if (e.pointerType !== 'mouse') setActive({ ids: [point.id], pinned: true })
                  }}
                  onFocus={(e) => {
                    if (e.currentTarget.matches(':focus-visible')) {
                      setActive({ ids: [point.id], pinned: false })
                    }
                  }}
                  onBlur={() => setActive((current) => (current?.pinned ? current : null))}
                  className={clsx(
                    'inline-flex items-center gap-1.5 min-h-[32px] max-w-full px-2.5 rounded-lg border transition-colors duration-150',
                    active?.ids.includes(point.id)
                      ? 'border-slate-300 bg-slate-100'
                      : 'border-slate-200/80 bg-white',
                  )}
                >
                  <PointSwatch color={point.color} isBenchmark={point.isBenchmark} />
                  <span className="truncate">{point.name}</span>
                </button>
              ))
            ) : (
              <>
                <span className="inline-flex items-center gap-1.5 px-2">
                  <PointSwatch color="#64748B" isBenchmark={false} />
                  {countLabel(t('rr_config'), configCount)}
                </span>
                {benchmarks.map((point) => (
                  <span key={point.id} className="inline-flex items-center gap-1.5 px-2">
                    <PointSwatch color={point.color} isBenchmark />
                    {point.name}
                  </span>
                ))}
              </>
            )}
          </div>
        </>
      )}

      {hasEnoughMonths && wipedOut.length > 0 && (
        <div
          data-testid="rr-wiped-out"
          className="mt-4 bg-red-50/70 border border-red-200/70 rounded-xl px-3.5 py-2.5 text-xs"
        >
          <p className="flex items-start gap-1.5 font-semibold text-red-700">
            <AlertTriangle className="w-3.5 h-3.5 mt-px flex-shrink-0" />
            <span>{t('rr_wiped')}</span>
          </p>
          <ul className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-slate-700">
            {visibleWipedOut.map((result) => (
              <li key={result.strategyName} className="inline-flex items-center gap-1.5 min-w-0">
                <PointSwatch
                  color={result.color}
                  isBenchmark={result.strategyName.toLowerCase().includes('benchmark')}
                />
                <span className="break-words min-w-0">{result.strategyName}</span>
              </li>
            ))}
            {hiddenWipedOutCount > 0 && (
              <li>
                <button
                  type="button"
                  aria-expanded={showAllWipedOut}
                  onClick={() => setShowAllWipedOut(!showAllWipedOut)}
                  className="font-semibold text-red-700 hover:underline"
                >
                  {showAllWipedOut
                    ? t('rr_less')
                    : t('rr_more').replace('{n}', String(hiddenWipedOutCount))}
                </button>
              </li>
            )}
          </ul>
        </div>
      )}
    </div>
  )
}
