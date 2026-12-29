import React, { useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, Play, X } from 'lucide-react'
import { useTranslation } from '../services/i18n'
import { trackEvent } from '../services/analytics'
import { startMonteCarlo } from '../services/monteCarlo/client'
import { reloadIfOutdated, takeResumeTask } from '../services/newVersion'
import {
  MONTE_CARLO_DEFAULT_RUIN_TARGET,
  MONTE_CARLO_DEFAULT_YEARS,
  MONTE_CARLO_PATHS,
  MONTE_CARLO_RUIN_TARGETS,
  MONTE_CARLO_SEED,
  MONTE_CARLO_YEARS,
  MonteCarloPlan,
  PlanLimit,
  PlanSummary,
} from '../services/monteCarlo/types'
import { PlanDetails } from './monteCarlo/PlanDetails'
import { SegmentedControl } from './monteCarlo/SegmentedControl'
import { SummaryTable } from './monteCarlo/SummaryTable'

interface MonteCarloPanelProps {
  plans: MonteCarloPlan[]
}

type RunState =
  | { status: 'idle' }
  | { status: 'running'; progress: number }
  | {
      status: 'done'
      summaries: PlanSummary[]
      limits: (PlanLimit | null)[] // Filled in one plan at a time
      isPending: boolean
    }
  | { status: 'error' }

const IDLE: RunState = { status: 'idle' }

export const MonteCarloPanel: React.FC<MonteCarloPanelProps> = ({ plans }) => {
  const { t } = useTranslation()
  const [resumed] = useState(() => takeResumeTask('monte-carlo'))
  const [years, setYears] = useState<number>(resumed?.years ?? MONTE_CARLO_DEFAULT_YEARS)
  const [target, setTarget] = useState<number>(resumed?.target ?? MONTE_CARLO_DEFAULT_RUIN_TARGET)
  const [run, setRun] = useState<RunState>(IDLE)
  const cancelRef = useRef<() => void>(() => undefined)
  const sectionRef = useRef<HTMLElement>(null)

  // A result only describes the settings it was computed with: any change drops it
  const settingsKey = useMemo(() => JSON.stringify([plans, years]), [plans, years])
  useEffect(() => {
    setRun(IDLE)
    return () => cancelRef.current()
  }, [settingsKey])

  const handleStart = (): void => {
    cancelRef.current()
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
        seed: MONTE_CARLO_SEED,
      },
      {
        onProgress: (progress) => setRun({ status: 'running', progress }),
        onResult: (summaries) =>
          setRun({
            status: 'done',
            summaries,
            limits: [],
            isPending: true,
          }),
        onLimit: (planIndex, limit) =>
          setRun((current) => {
            if (current.status !== 'done') return current
            const limits = [...current.limits]
            limits[planIndex] = limit
            return { ...current, limits }
          }),
        onDone: () =>
          setRun((current) =>
            current.status === 'done' ? { ...current, isPending: false } : current,
          ),
        onError: async (message) => {
          console.error('Monte Carlo simulation failed:', message)
          if (await reloadIfOutdated({ task: 'monte-carlo', years, target })) return
          setRun((current) => (current.status === 'running' ? { status: 'error' } : current))
        },
      },
    )
  }

  useEffect(() => {
    if (!resumed) return
    sectionRef.current?.scrollIntoView()
    handleStart()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const handleCancel = (): void => {
    cancelRef.current()
    setRun(IDLE)
  }

  return (
    <section
      ref={sectionRef}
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
          {t('mc_subtitle')
            .replace('{paths}', MONTE_CARLO_PATHS.toLocaleString('en-US'))
            .replace('{years}', String(years))}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <SegmentedControl
          label={t('mc_years_label')}
          options={MONTE_CARLO_YEARS.map((option) => ({
            value: option,
            label: t('mc_year_unit').replace('{n}', String(option)),
          }))}
          value={years}
          onChange={setYears}
        />

        {run.status === 'done' ? (
          <SegmentedControl
            label={t('mc_target_label')}
            options={MONTE_CARLO_RUIN_TARGETS.map((option) => ({
              value: option,
              label: `${option * 100}%`,
            }))}
            value={target}
            onChange={setTarget}
          />
        ) : run.status === 'running' ? (
          <button
            type="button"
            onClick={handleCancel}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl border border-slate-200/90 bg-white text-slate-700 hover:bg-slate-50 hover:border-slate-300 text-xs sm:text-sm font-medium shadow-subtle transition-colors duration-150"
          >
            <X className="w-4 h-4" />
            {t('mc_cancel')}
          </button>
        ) : (
          <button
            type="button"
            data-testid="mc-start"
            onClick={handleStart}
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

      {run.status === 'done' && (
        <>
          <SummaryTable
            rows={run.summaries.map((summary, index) => ({
              summary,
              limit: run.limits[index],
            }))}
            target={target}
            isPending={run.isPending}
          />
          <PlanDetails summaries={run.summaries} />
        </>
      )}
    </section>
  )
}
