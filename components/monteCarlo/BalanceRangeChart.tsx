import React, { useMemo } from 'react'
import { useTranslation } from '../../services/i18n'
import {
  AXIS_TICK_STYLE,
  BalanceChartRow,
  buildBalanceChart,
  formatShortCurrency,
} from '../../services/monteCarlo/chart'
import { PlanSummary } from '../../services/monteCarlo/types'
import { ChartFrame } from '../charts/ChartFrame'
import { YearTooltip } from './YearTooltip'

interface BalanceTooltipProps {
  active?: boolean
  payload?: { payload: BalanceChartRow }[]
}

const BalanceTooltip: React.FC<BalanceTooltipProps> = ({ active, payload }) => {
  const { t } = useTranslation()
  const balances = payload?.[0]?.payload.source
  if (!active || !balances) return null

  return (
    <YearTooltip
      title={t('mc_year_label').replace('{n}', String(balances.year))}
      rows={[
        [t('mc_tip_p95'), formatShortCurrency(balances.p95)],
        [t('mc_tip_p75'), formatShortCurrency(balances.p75)],
        [t('mc_legend_median'), formatShortCurrency(balances.p50)],
        [t('mc_tip_p25'), formatShortCurrency(balances.p25)],
        [t('mc_tip_p5'), formatShortCurrency(balances.p5)],
        [t('mc_legend_invested'), formatShortCurrency(balances.invested)],
      ]}
    />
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

export const BalanceRangeChart: React.FC<{ summary: PlanSummary }> = ({ summary }) => {
  const { t } = useTranslation()
  const chart = useMemo(() => buildBalanceChart(summary.yearly), [summary])
  const { color } = summary

  return (
    <div data-testid="mc-chart">
      <div className="h-[300px]">
        <ChartFrame>
          {({ Area, CartesianGrid, ComposedChart, Line, Tooltip, XAxis, YAxis }) => (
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
          )}
        </ChartFrame>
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
