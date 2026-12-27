import React, { useMemo } from 'react'
import { ShieldCheck } from 'lucide-react'
import { BankruptcyReason } from '../../types'
import { useTranslation } from '../../services/i18n'
import { AXIS_TICK_STYLE, buildRuinChart, formatProbability } from '../../services/monteCarlo/chart'
import { MONTE_CARLO_PATHS, PlanSummary, RuinSummary } from '../../services/monteCarlo/types'
import { ChartFrame } from '../charts/ChartFrame'
import { YearRange } from './YearRange'
import { YearTooltip } from './YearTooltip'

const REASON_KEYS: Record<BankruptcyReason, string> = {
  LTV_EXCEEDED: 'mc_reason_ltv',
  NEGATIVE_CASH: 'mc_reason_cash',
  NEGATIVE_SHARES: 'mc_reason_shares',
}

const PATHS_LABEL = MONTE_CARLO_PATHS.toLocaleString('en-US')

interface RuinTooltipProps {
  active?: boolean
  payload?: { payload: { year: number; ruined: number } }[]
}

const RuinTooltip: React.FC<RuinTooltipProps> = ({ active, payload }) => {
  const { t } = useTranslation()
  const row = payload?.[0]?.payload
  if (!active || !row) return null
  return (
    <YearTooltip
      title={t('mc_year_label').replace('{n}', String(row.year))}
      rows={[
        [
          t('mc_ruin_by_year').replace('{n}', String(row.year)),
          formatProbability(row.ruined / 100),
        ],
      ]}
    />
  )
}

const RuinChart: React.FC<{ ruin: RuinSummary; color: string }> = ({ ruin, color }) => {
  const chart = useMemo(() => buildRuinChart(ruin), [ruin])
  return (
    <div className="h-[220px]" data-testid="mc-ruin-chart">
      <ChartFrame>
        {({ Area, AreaChart, CartesianGrid, Tooltip, XAxis, YAxis }) => (
          <AreaChart data={chart.rows} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
            <XAxis
              dataKey="year"
              tick={AXIS_TICK_STYLE}
              axisLine={{ stroke: '#E2E8F0' }}
              tickLine={false}
              minTickGap={16}
            />
            <YAxis
              domain={chart.domain}
              ticks={chart.ticks}
              interval={0}
              tick={AXIS_TICK_STYLE}
              axisLine={false}
              tickLine={false}
              width={56}
              unit="%"
            />
            <Tooltip content={<RuinTooltip />} />
            <Area
              dataKey="ruined"
              stroke={color}
              strokeWidth={2.5}
              fill={color}
              fillOpacity={0.14}
              isAnimationActive={false}
            />
          </AreaChart>
        )}
      </ChartFrame>
    </div>
  )
}

const Fact: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className="flex flex-col justify-between">
    <dt className="text-xs text-slate-500 leading-snug">{label}</dt>
    <dd className="mt-1 text-sm sm:text-base font-bold tabular-nums text-slate-900">{children}</dd>
  </div>
)

interface RuinDetailsProps {
  summary: PlanSummary
}

export const RuinDetails: React.FC<RuinDetailsProps> = ({ summary }) => {
  const { t } = useTranslation()
  const { ruin, color } = summary

  if (!ruin) {
    return (
      <p
        data-testid="mc-ruin-none"
        className="flex items-start gap-2 rounded-xl border border-slate-200/85 border-l-4 border-l-emerald-600 px-4 py-3 text-xs sm:text-sm text-slate-700"
      >
        <ShieldCheck className="w-4 h-4 mt-0.5 flex-shrink-0 text-emerald-700" />
        {t('mc_ruin_none').replace('{paths}', PATHS_LABEL)}
      </p>
    )
  }

  return (
    <div data-testid="mc-ruin">
      <h4 className="text-sm font-semibold text-slate-900">{t('mc_ruin_title')}</h4>
      <p className="text-xs text-slate-500 mt-1 mb-3">
        {t('mc_ruin_subtitle').replace('{paths}', PATHS_LABEL)}
      </p>

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-5 lg:gap-7">
        <div className="lg:col-span-3 min-w-0">
          <RuinChart ruin={ruin} color={color} />
        </div>

        <div className="lg:col-span-2 space-y-4">
          <dl className="grid grid-cols-3 gap-3 pb-4 border-b border-slate-100">
            <Fact label={t('mc_ruin_count')}>{ruin.count.toLocaleString('en-US')}</Fact>
            <Fact label={t('mc_ruin_median')}>
              {t('mc_year_label').replace('{n}', String(ruin.years.p50))}
            </Fact>
            <Fact label={t('mc_ruin_typical')}>
              <YearRange from={ruin.years.p25} to={ruin.years.p75} />
            </Fact>
          </dl>

          <div>
            <h5 className="text-xs font-semibold text-slate-700">{t('mc_ruin_reasons')}</h5>
            <ul className="mt-2.5 space-y-3">
              {ruin.reasons.map(({ reason, share }) => (
                <li key={reason}>
                  <div className="flex items-baseline justify-between gap-3 text-xs">
                    <span className="font-semibold text-slate-900">{t(REASON_KEYS[reason])}</span>
                    <span className="font-mono font-semibold tabular-nums text-slate-900">
                      {formatProbability(share)}
                    </span>
                  </div>
                  <div className="mt-1.5 h-1.5 rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className="h-full w-full origin-left bg-red-600"
                      style={{ transform: `scaleX(${share})` }}
                    />
                  </div>
                  <p className="mt-1 text-xs text-slate-500 leading-relaxed">
                    {t(`${REASON_KEYS[reason]}_desc`)}
                  </p>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </div>
  )
}
