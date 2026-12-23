import React, { useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, Play, Shuffle, X } from 'lucide-react'
import { clsx } from 'clsx'
import { useTranslation } from '../services/i18n'
import { trackEvent } from '../services/analytics'
import { startMonteCarlo } from '../services/monteCarlo/client'
import {
  MONTE_CARLO_DEFAULT_SEED,
  MONTE_CARLO_DEFAULT_YEARS,
  MONTE_CARLO_PATHS,
  MONTE_CARLO_YEARS,
  MonteCarloPlan,
  PlanSummary,
} from '../services/monteCarlo/types'
import { BalanceRangeChart } from './monteCarlo/BalanceRangeChart'
import { RuinDetails } from './monteCarlo/RuinDetails'
import { SummaryTable } from './monteCarlo/SummaryTable'

interface MonteCarloPanelProps {
  plans: MonteCarloPlan[]
}

type RunState =
  | { status: 'idle' }
  | { status: 'running'; progress: number }
  | { status: 'done'; summaries: PlanSummary[] }
  | { status: 'error' }

const IDLE: RunState = { status: 'idle' }

export const MonteCarloPanel: React.FC<MonteCarloPanelProps> = ({ plans }) => {
  const { t } = useTranslation()
  const [years, setYears] = useState<number>(MONTE_CARLO_DEFAULT_YEARS)
  const [seed, setSeed] = useState(MONTE_CARLO_DEFAULT_SEED)
  const [run, setRun] = useState<RunState>(IDLE)
  const [selectedIndex, setSelectedIndex] = useState(0)
  const cancelRef = useRef<() => void>(() => undefined)

  // A result only describes the settings it was computed with: any change drops it
  const settingsKey = useMemo(() => JSON.stringify([plans, years]), [plans, years])
  useEffect(() => {
    setRun(IDLE)
    setSelectedIndex(0)
    return () => cancelRef.current()
  }, [settingsKey])

  const handleStart = (nextSeed: number): void => {
    cancelRef.current()
    setSeed(nextSeed)
    setRun({ status: 'running', progress: 0 })
    trackEvent('monte_carlo_run', { years, planCount: plans.length })
    cancelRef.current = startMonteCarlo(
      {
        plans: plans.map(({ name, color, strategyType, config }) => ({
          name,
          color,
          strategyType,
          config,
        })),
        years,
        paths: MONTE_CARLO_PATHS,
        seed: nextSeed,
      },
      {
        onProgress: (progress) => setRun({ status: 'running', progress }),
        onResult: (summaries) => setRun({ status: 'done', summaries }),
        onError: (message) => {
          console.error('Monte Carlo simulation failed:', message)
          setRun({ status: 'error' })
        },
      },
    )
  }

  const handleCancel = (): void => {
    cancelRef.current()
    setRun(IDLE)
  }

  const selected = run.status === 'done' ? run.summaries[selectedIndex] : undefined
  const secondaryButton =
    'inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl border border-slate-200/90 bg-white text-slate-700 hover:bg-slate-50 hover:border-slate-300 text-xs sm:text-sm font-medium shadow-subtle transition-colors duration-150'

  return (
    <section
      id="monte-carlo"
      aria-labelledby="monte-carlo-title"
      className="mt-7 bg-white p-4 sm:p-6 rounded-2xl border border-slate-200/85 shadow-card space-y-5"
    >
      <div>
        <h3
          id="monte-carlo-title"
          className="text-base font-semibold tracking-[-0.015em] text-slate-900"
        >
          {t('mc_title')}
        </h3>
        <p className="text-xs sm:text-sm text-slate-500 mt-1 leading-relaxed max-w-3xl">
          {t('mc_subtitle').replace('{paths}', MONTE_CARLO_PATHS.toLocaleString('en-US'))}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div
          role="group"
          aria-label={t('mc_years_label')}
          className="inline-flex bg-slate-100/90 p-0.5 rounded-lg border border-slate-200/70 gap-0.5"
        >
          {MONTE_CARLO_YEARS.map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={years === option}
              onClick={() => setYears(option)}
              className={clsx(
                'px-3 py-1.5 rounded-md text-xs font-semibold transition-colors duration-150',
                years === option
                  ? 'bg-white text-slate-900 shadow-subtle'
                  : 'text-slate-600 hover:text-slate-900',
              )}
            >
              {t('mc_year_unit').replace('{n}', String(option))}
            </button>
          ))}
        </div>

        {run.status === 'running' ? (
          <button type="button" onClick={handleCancel} className={secondaryButton}>
            <X className="w-4 h-4" />
            {t('mc_cancel')}
          </button>
        ) : run.status === 'done' ? (
          <button
            type="button"
            title={t('mc_reshuffle_hint')}
            onClick={() => handleStart(seed + 1)}
            className={secondaryButton}
          >
            <Shuffle className="w-4 h-4" />
            {t('mc_reshuffle')}
          </button>
        ) : (
          <button
            type="button"
            data-testid="mc-start"
            onClick={() => handleStart(seed)}
            className="inline-flex items-center gap-2 h-9 px-4 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs sm:text-sm font-semibold shadow-sm transition-colors duration-150"
          >
            <Play className="w-4 h-4 fill-current" />
            {t(run.status === 'error' ? 'mc_retry' : 'mc_run')}
          </button>
        )}

        {run.status === 'idle' && (
          <span className="text-xs text-slate-500">{t('mc_idle_hint')}</span>
        )}
      </div>

      {run.status === 'running' && (
        <div>
          <p className="text-xs text-slate-600 mb-1.5" role="status">
            {t('mc_running')}
          </p>
          <div
            role="progressbar"
            aria-label={t('mc_running')}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(run.progress * 100)}
            className="h-2 rounded-full bg-slate-100 overflow-hidden"
          >
            <div
              className="h-full w-full origin-left bg-blue-700"
              style={{ transform: `scaleX(${run.progress})` }}
            />
          </div>
        </div>
      )}

      {run.status === 'error' && (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
        >
          <AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0" />
          {t('mc_error')}
        </p>
      )}

      {run.status === 'done' && selected && (
        <>
          <SummaryTable summaries={run.summaries} />
          {run.summaries.length > 1 && (
            <label className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs font-semibold text-slate-700">
              {t('mc_view_plan')}
              <select
                data-testid="mc-plan-select"
                value={selectedIndex}
                onChange={(e) => setSelectedIndex(Number(e.target.value))}
                className="max-w-full h-9 px-3 rounded-xl border border-slate-200/90 bg-white text-slate-900 hover:border-slate-300 text-sm font-medium shadow-subtle transition-colors duration-150"
              >
                {run.summaries.map((summary, index) => (
                  <option key={index} value={index}>
                    {summary.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <RuinDetails summary={selected} />
          <div>
            <h4 className="text-sm font-semibold text-slate-900">{t('mc_chart_title')}</h4>
            <p className="text-xs text-slate-500 mt-1 mb-3">{t('mc_chart_subtitle')}</p>
            <BalanceRangeChart summary={selected} />
          </div>
          <p className="text-xs text-slate-500 leading-relaxed">{t('mc_note')}</p>
        </>
      )}
    </section>
  )
}
