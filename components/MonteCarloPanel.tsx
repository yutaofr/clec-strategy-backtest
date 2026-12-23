import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { AlertTriangle, Play, Shuffle, X } from 'lucide-react'
import { clsx } from 'clsx'
import { useTranslation } from '../services/i18n'
import { trackEvent } from '../services/analytics'
import { startMonteCarlo } from '../services/monteCarlo/client'
import {
  BalanceChartRow,
  buildBalanceChart,
  formatProbability,
  formatShortCurrency,
} from '../services/monteCarlo/chart'
import {
  MONTE_CARLO_DEFAULT_SEED,
  MONTE_CARLO_DEFAULT_YEARS,
  MONTE_CARLO_PATHS,
  MONTE_CARLO_YEARS,
  MonteCarloPlan,
  PlanSummary,
} from '../services/monteCarlo/types'

interface MonteCarloPanelProps {
  plans: MonteCarloPlan[]
}

type RunState =
  | { status: 'idle' }
  | { status: 'running'; progress: number }
  | { status: 'done'; summaries: PlanSummary[] }
  | { status: 'error' }

const IDLE: RunState = { status: 'idle' }
const AXIS_TICK_STYLE = { fontSize: 11, fill: '#64748B' }

interface BalanceTooltipProps {
  active?: boolean
  payload?: { payload: BalanceChartRow }[]
}

const BalanceTooltip: React.FC<BalanceTooltipProps> = ({ active, payload }) => {
  const { t } = useTranslation()
  const balances = payload?.[0]?.payload.source
  if (!active || !balances) return null

  const rows: [string, number][] = [
    [t('mc_tip_p95'), balances.p95],
    [t('mc_tip_p75'), balances.p75],
    [t('mc_legend_median'), balances.p50],
    [t('mc_tip_p25'), balances.p25],
    [t('mc_tip_p5'), balances.p5],
    [t('mc_legend_invested'), balances.invested],
  ]
  return (
    <div className="bg-white/95 backdrop-blur-md px-3.5 py-2.5 border border-slate-200/90 shadow-elevated rounded-xl text-xs">
      <p className="font-semibold text-slate-900 pb-1.5 mb-1.5 border-b border-slate-100">
        {t('mc_year_label').replace('{n}', String(balances.year))}
      </p>
      {rows.map(([label, value]) => (
        <p key={label} className="flex justify-between gap-5 py-0.5 text-slate-600">
          <span>{label}</span>
          <span className="font-mono tabular-nums text-slate-900">
            {formatShortCurrency(value)}
          </span>
        </p>
      ))}
    </div>
  )
}

const LegendItem: React.FC<{ label: string; children: React.ReactNode }> = ({
  label,
  children,
}) => (
  <li className="inline-flex items-center gap-1.5">
    {children}
    {label}
  </li>
)

const BalanceRangeChart: React.FC<{ summary: PlanSummary }> = ({ summary }) => {
  const { t } = useTranslation()
  const chart = useMemo(() => buildBalanceChart(summary.yearly), [summary])
  const { color } = summary

  return (
    <div data-testid="mc-chart">
      <div className="h-[300px]">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={chart.rows} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
            <XAxis
              dataKey="year"
              tick={AXIS_TICK_STYLE}
              axisLine={{ stroke: '#E2E8F0' }}
              tickLine={false}
              minTickGap={16}
            />
            <YAxis
              scale="log"
              domain={chart.domain}
              ticks={chart.ticks}
              interval={0}
              allowDataOverflow
              tick={AXIS_TICK_STYLE}
              tickFormatter={(value: number) =>
                chart.floorIsZero && value === chart.ticks[0] ? '$0' : formatShortCurrency(value)
              }
              axisLine={false}
              tickLine={false}
              width={56}
            />
            <Tooltip content={<BalanceTooltip />} />
            <Area
              dataKey="outer"
              stroke="none"
              fill={color}
              fillOpacity={0.14}
              activeDot={false}
              isAnimationActive={false}
            />
            <Area
              dataKey="inner"
              stroke="none"
              fill={color}
              fillOpacity={0.24}
              activeDot={false}
              isAnimationActive={false}
            />
            <Line
              dataKey="median"
              stroke={color}
              strokeWidth={2.5}
              dot={false}
              isAnimationActive={false}
            />
            <Line
              dataKey="invested"
              stroke="#475569"
              strokeWidth={1.5}
              strokeDasharray="5 4"
              dot={false}
              isAnimationActive={false}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <ul className="flex flex-wrap justify-center gap-x-5 gap-y-1.5 pt-3 text-xs text-slate-600">
        <LegendItem label={t('mc_legend_outer')}>
          <span className="w-3 h-3 rounded-sm" style={{ backgroundColor: color, opacity: 0.18 }} />
        </LegendItem>
        <LegendItem label={t('mc_legend_inner')}>
          <span className="w-3 h-3 rounded-sm" style={{ backgroundColor: color, opacity: 0.42 }} />
        </LegendItem>
        <LegendItem label={t('mc_legend_median')}>
          <span className="w-4 border-t-[2.5px]" style={{ borderColor: color }} />
        </LegendItem>
        <LegendItem label={t('mc_legend_invested')}>
          <span className="w-4 border-t-2 border-dashed border-slate-600" />
        </LegendItem>
      </ul>
    </div>
  )
}

const ColumnHeader: React.FC<{ title: string; hint: string }> = ({ title, hint }) => (
  <th scope="col" className="px-2 sm:px-3 py-2.5 text-left align-top font-semibold text-slate-700">
    {title}
    <span className="hidden sm:block mt-0.5 font-normal text-slate-500 min-w-[7.5rem]">{hint}</span>
  </th>
)

const SummaryTable: React.FC<{ summaries: PlanSummary[] }> = ({ summaries }) => {
  const { t } = useTranslation()
  const columns = [
    [t('mc_col_ruin'), t('mc_col_ruin_hint')],
    [t('mc_col_loss'), t('mc_col_loss_hint')],
    [t('mc_col_balance'), t('mc_col_balance_hint')],
    [t('mc_col_drawdown'), t('mc_col_drawdown_hint')],
  ]
  return (
    <div>
      <div className="overflow-x-auto rounded-xl border border-slate-200/85">
        <table className="w-full text-xs sm:text-sm" data-testid="mc-table">
          <caption className="sr-only">{t('mc_table_caption')}</caption>
          <thead className="bg-slate-50 text-xs">
            <tr>
              <th
                scope="col"
                className="px-2 sm:px-3 py-2.5 text-left align-top font-semibold text-slate-700"
              >
                {t('mc_col_plan')}
              </th>
              {columns.map(([title, hint]) => (
                <ColumnHeader key={title} title={title} hint={hint} />
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 tabular-nums text-slate-900">
            {summaries.map((summary, index) => (
              <tr key={index}>
                <th
                  scope="row"
                  className="px-2 sm:px-3 py-3 text-left font-medium min-w-[5rem] sm:min-w-[9rem]"
                >
                  <span className="flex items-center gap-2">
                    <span
                      className="w-2 h-2 rounded-full flex-shrink-0"
                      style={{ backgroundColor: summary.color }}
                    />
                    {summary.name}
                  </span>
                </th>
                <td className="px-2 sm:px-3 py-3 font-semibold">
                  {formatProbability(summary.ruinProbability)}
                </td>
                <td className="px-2 sm:px-3 py-3 font-semibold">
                  {formatProbability(summary.lossProbability)}
                </td>
                <td className="px-2 sm:px-3 py-3 sm:whitespace-nowrap">
                  <span className="font-semibold">
                    {formatShortCurrency(summary.finalBalance.p50)}
                  </span>
                  <span className="block text-xs text-slate-500">
                    {formatShortCurrency(summary.finalBalance.p5)} –{' '}
                    {formatShortCurrency(summary.finalBalance.p95)}
                  </span>
                </td>
                <td className="px-2 sm:px-3 py-3 font-semibold">
                  -{summary.maxDrawdown.p50.toFixed(0)}%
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
    'inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold transition-colors duration-150'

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
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold shadow-sm transition-colors duration-150"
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
          <div>
            <div className="flex flex-wrap items-start justify-between gap-3 mb-3">
              <div>
                <h4 className="text-sm font-semibold text-slate-900">{t('mc_chart_title')}</h4>
                <p className="text-xs text-slate-500 mt-1">{t('mc_chart_subtitle')}</p>
              </div>
              {run.summaries.length > 1 && (
                <select
                  aria-label={t('mc_chart_plan')}
                  value={selectedIndex}
                  onChange={(e) => setSelectedIndex(Number(e.target.value))}
                  className="max-w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"
                >
                  {run.summaries.map((summary, index) => (
                    <option key={index} value={index}>
                      {summary.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
            <BalanceRangeChart summary={selected} />
          </div>
          <p className="text-xs text-slate-500 leading-relaxed">{t('mc_note')}</p>
        </>
      )}
    </section>
  )
}
