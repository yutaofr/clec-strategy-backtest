import React, { useEffect, useMemo, useState } from 'react'
import { clsx } from 'clsx'
import { SimulationResult } from '../types'
import {
  TrendingUp,
  Percent,
  Activity,
  Scale,
  HelpCircle,
  Zap,
  ShieldAlert,
  Clock,
  FileDown,
  ZoomIn,
  RefreshCw,
  BoxSelect,
  MousePointer2,
} from 'lucide-react'
import { useTranslation } from '../services/i18n'
import { trackEvent } from '../services/analytics'
import { getNavHistory } from '../services/navHistory'
import { getCashExposure } from '../services/cashExposure'
import { getUnitNavRankable } from '../services/solvencyBanner'
import { formatUnitNavTick, getCleanAxisConfig } from '../services/chartAxis'
import { calculateAnnualReturns, computeDrawdownSeries } from '../services/financeMath'
import { BenchmarkDepletionNote } from './BenchmarkDepletionNote'
import { MathModelModal } from './MathModelModal'
import { MetricCard } from './MetricCard'
import { ChartFrame } from './charts/ChartFrame'
import { useCharts } from './charts/useCharts'
import { reloadIfOutdated, takeResumeTask } from '../services/newVersion'
import { ChartTooltip } from './ChartTooltip'
import { PerformanceTable } from './PerformanceTable'
import { RiskReturnCard } from './riskReturn/RiskReturnCard'
import { SolvencyBanner } from './SolvencyBanner'

type GrowthMode = 'equity' | 'nav'

interface ResultsDashboardProps {
  results: SimulationResult[]
  backtestStartMonth?: string
  backtestEndMonth?: string
}

const formatCompactCurrencyTick = (val: number): string => {
  if (val === 0) return '$0'
  const abs = Math.abs(val)
  const sign = val < 0 ? '-' : ''
  if (abs >= 1_000_000) {
    return `${sign}$${Number((abs / 1_000_000).toFixed(2))}M`
  }
  if (abs >= 1_000) {
    return `${sign}$${Number((abs / 1_000).toFixed(1))}k`
  }
  return `${sign}$${val}`
}

const SectionHeading: React.FC<{ title: string; note?: string }> = ({ title, note }) => (
  <div className="mb-3.5">
    <div className="flex items-center gap-3">
      <h3 className="text-sm font-semibold text-slate-800 sm:whitespace-nowrap">{title}</h3>
      <div className="h-px flex-1 bg-slate-200/80" />
    </div>
    {note && <p className="text-xs text-slate-500 mt-1">{note}</p>}
  </div>
)

const ResultsDashboardView: React.FC<ResultsDashboardProps> = ({
  results,
  backtestStartMonth,
  backtestEndMonth,
}) => {
  const { t } = useTranslation()
  const charts = useCharts()
  const isLargeSet = results.length > 50

  const chartResults = useMemo(() => {
    if (!isLargeSet) return results

    const benchmarks = results.filter((r) => r.strategyName.toLowerCase().includes('benchmark'))
    const strategies = results.filter((r) => !r.strategyName.toLowerCase().includes('benchmark'))
    const topCAGR = [...strategies].sort((a, b) => b.metrics.cagr - a.metrics.cagr).slice(0, 10)
    const worstMDD = [...strategies]
      .filter((s) => !topCAGR.find((item) => item.strategyName === s.strategyName))
      .sort((a, b) => b.metrics.maxDrawdown - a.metrics.maxDrawdown)
      .slice(0, 5)

    const combined = [...benchmarks, ...topCAGR, ...worstMDD]
    return Array.from(new Map(combined.map((item) => [item.strategyName, item])).values())
  }, [results, isLargeSet])

  // Dynamic height calculation based on profile count to prevent chart compression
  const calculateChartHeight = (baseHeight: number) => {
    const threshold = 5
    const multiplier = 20
    if (results.length <= threshold) return baseHeight
    return baseHeight + (results.length - threshold) * multiplier
  }

  const [showMath, setShowMath] = useState(false)
  // The PDF captures the charts, so an early click waits for them
  const [reportState, setReportState] = useState<'idle' | 'waiting' | 'generating'>('idle')
  const [reportNote, setReportNote] = useState<'pdf_charts_error' | 'pdf_error' | null>(null)
  const isPreparingReport = reportState !== 'idle'

  // Portfolio Growth Chart: account equity ($) or Unit NAV (TWR)
  const [growthMode, setGrowthMode] = useState<GrowthMode>('equity')

  // Zoom State for Portfolio Growth Chart
  const [zoomState, setZoomState] = useState<{ left: string | null; right: string | null }>({
    left: null,
    right: null,
  })
  const [refAreaLeft, setRefAreaLeft] = useState<string | null>(null)
  const [refAreaRight, setRefAreaRight] = useState<string | null>(null)
  const [isSelectionMode, setIsSelectionMode] = useState(false)

  const handleZoom = () => {
    if (refAreaLeft === refAreaRight || refAreaRight === null) {
      setRefAreaLeft(null)
      setRefAreaRight(null)
      return
    }

    let left = refAreaLeft!
    let right = refAreaRight!
    if (left > right) [left, right] = [right, left]

    const firstResult = results[0]
    if (!firstResult) return
    const history = firstResult.history
    const indexL = history.findIndex((h) => h.date === left)
    const indexR = history.findIndex((h) => h.date === right)
    const gap = Math.abs(indexR - indexL)
    const minGap = isSelectionMode ? 2 : 12

    if (gap >= minGap) {
      setZoomState({ left, right })
    }

    setRefAreaLeft(null)
    setRefAreaRight(null)
  }

  const handleZoomOut = () => {
    setZoomState({ left: null, right: null })
  }

  const nonBenchmarkResults = results.filter(
    (r) => !r.strategyName.toLowerCase().includes('benchmark'),
  )
  const activeResults = nonBenchmarkResults.filter((r) => !r.isBankrupt)
  const safeResults =
    activeResults.length > 0
      ? activeResults
      : nonBenchmarkResults.length > 0
        ? nonBenchmarkResults
        : results

  const dataMaxVal = results.reduce(
    (max, res) => Math.max(max, ...res.history.map((h) => h.totalValue)),
    0,
  )

  const dataMaxNav = results.reduce(
    (max, res) => Math.max(max, ...getNavHistory(res).map((h) => h.unitNav)),
    0,
  )

  const growthConfig = useMemo(
    () =>
      growthMode === 'nav'
        ? getCleanAxisConfig(0, Math.max(1, dataMaxNav))
        : getCleanAxisConfig(0, dataMaxVal),
    [growthMode, dataMaxNav, dataMaxVal],
  )

  if (typeof window !== 'undefined') {
    ;(window as unknown as { __CHART_GLOBAL_MAX: number }).__CHART_GLOBAL_MAX = dataMaxVal
  }

  const chartData = useMemo(() => {
    if (!results || results.length === 0 || !results[0]) return []
    return results[0].history.map((_, idx) => {
      const row: Record<string, string | number> = { date: results[0].history[idx].date }
      results.forEach((res) => {
        row[res.strategyName] =
          (growthMode === 'nav'
            ? getNavHistory(res)[idx]?.unitNav
            : res.history[idx]?.totalValue) ?? 0
      })
      row['_yAnchor'] = growthConfig.maxBound
      return row
    })
  }, [results, growthConfig, growthMode])

  const visibleChartData = useMemo(() => {
    return !zoomState.left || !zoomState.right
      ? chartData
      : chartData.filter(
          (d) => (d.date as string) >= zoomState.left! && (d.date as string) <= zoomState.right!,
        )
  }, [chartData, zoomState])

  const currentGrowthConfig = useMemo(() => {
    if (!zoomState.left || !zoomState.right) return growthConfig

    let max = -Infinity
    let min = Infinity
    visibleChartData.forEach((row) => {
      results.forEach((res) => {
        const val = Number(row[res.strategyName] || 0)
        if (val > max) max = val
        if (val < min) min = val
      })
    })
    return getCleanAxisConfig(min, max)
  }, [visibleChartData, results, growthConfig, zoomState])

  const annualReturnsData = useMemo(() => {
    const yearMap: Record<string, Record<string, number | string>> = {}
    chartResults.forEach((res) => {
      calculateAnnualReturns(getNavHistory(res)).forEach(({ year, return: annualReturn }) => {
        if (!yearMap[year]) yearMap[year] = { year }
        yearMap[year][res.strategyName] = annualReturn
      })
    })
    return Object.values(yearMap).sort((a, b) => (a.year as string).localeCompare(b.year as string))
  }, [chartResults])

  const drawdownData = useMemo(() => {
    if (!results || results.length === 0 || !results[0]) return []
    const data: Record<string, string | number>[] = results[0].history.map((h) => ({
      date: h.date,
    }))
    results.forEach((res) => {
      computeDrawdownSeries(getNavHistory(res)).forEach((drawdown, idx) => {
        data[idx][res.strategyName] = drawdown
      })
    })
    return data
  }, [results])

  const drawdownTicks = useMemo(() => {
    const deepest = results.reduce(
      (min, res) => Math.min(min, ...computeDrawdownSeries(getNavHistory(res))),
      0,
    )
    return getCleanAxisConfig(0, Math.abs(deepest))
      .ticks.filter((tickVal) => tickVal <= 100)
      .map((tickVal) => -tickVal)
      .reverse()
  }, [results])

  const leveragedProfiles = useMemo(() => results.filter((r) => r.isLeveraged), [results])

  const ltvData = useMemo(() => {
    if (!results || results.length === 0 || !results[0] || leveragedProfiles.length === 0) return []
    const data = results[0].history.map((h) => ({ date: h.date }))
    leveragedProfiles.forEach((res) => {
      res.history.forEach((h, idx) => {
        ;(data[idx] as Record<string, string | number>)[res.strategyName] = h.ltv
      })
    })
    return data
  }, [results, leveragedProfiles])

  const betaData = useMemo(() => {
    if (!results || results.length === 0 || !results[0]) return []
    const data = results[0].history.map((h) => ({ date: h.date }))
    results.forEach((res) => {
      res.history.forEach((h, idx) => {
        ;(data[idx] as Record<string, string | number>)[res.strategyName] = h.beta
      })
    })
    return data
  }, [results])

  const cashCharts = useMemo(
    () =>
      results
        .map((res) => {
          const data = getCashExposure(res.history)
          const maxCash = Math.max(...data.map((d) => d.cashPct))
          const hasDebt = data.some((d) => d.debtAmount > 0)
          return { res, data, hasCash: maxCash > 0.5, hasDebt }
        })
        .filter((item) => item.hasCash),
    [results],
  )

  const handleOpenMathModal = () => {
    trackEvent('math_modal_opened')
    setShowMath(true)
  }

  const generateReport = async (): Promise<void> => {
    setReportState('generating')
    setReportNote(null)
    trackEvent('pdf_export_started', {
      profileCount: results.length,
      hasLeveragedProfile: leveragedProfiles.length > 0,
    })
    try {
      const { generateProfessionalReport } = await import('../services/reportService')
      await generateProfessionalReport(results, { growthMode })
      trackEvent('pdf_export_completed', { profileCount: results.length })
    } catch (err) {
      trackEvent('pdf_export_failed', { profileCount: results.length })
      console.error(err)
      if (await reloadIfOutdated({ task: 'pdf', growthMode })) return
      setReportNote('pdf_error')
    }
    setReportState('idle')
  }

  const handleDownloadReport = (): void => {
    if (charts === 'error') setReportNote('pdf_charts_error')
    else if (charts === 'loading') setReportState('waiting')
    else void generateReport()
  }

  useEffect(() => {
    if (reportState !== 'waiting' || charts === 'loading') return
    if (charts === 'error') {
      setReportState('idle')
      setReportNote('pdf_charts_error')
    } else {
      void generateReport()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reportState, charts])

  useEffect(() => {
    const resumed = takeResumeTask('pdf')
    if (!resumed) return
    setGrowthMode(resumed.growthMode)
    setReportState('waiting')
  }, [])

  if (!results || results.length === 0) return null

  const unitNavResults = getUnitNavRankable(safeResults)
  const bestBalance = [...safeResults].sort(
    (a, b) => b.metrics.finalBalance - a.metrics.finalBalance,
  )[0]
  const bestCAGR = [...unitNavResults].sort((a, b) => b.metrics.cagr - a.metrics.cagr)[0]
  const bestIRR = [...safeResults].sort((a, b) => b.metrics.irr - a.metrics.irr)[0]
  const bestDrawdown = [...unitNavResults].sort(
    (a, b) => a.metrics.maxDrawdown - b.metrics.maxDrawdown,
  )[0]
  const bestSharpe = [...unitNavResults].sort(
    (a, b) => b.metrics.sharpeRatio - a.metrics.sharpeRatio,
  )[0]
  const bestRecoveryMonths = [...unitNavResults].sort(
    (a, b) => a.metrics.maxRecoveryMonths - b.metrics.maxRecoveryMonths,
  )[0]
  const bestPainIndex = [...unitNavResults].sort(
    (a, b) => a.metrics.painIndex - b.metrics.painIndex,
  )[0]
  const bestCalmar = [...unitNavResults].sort(
    (a, b) => b.metrics.calmarRatio - a.metrics.calmarRatio,
  )[0]

  const getLeverageCardHint = (winner: SimulationResult): string | undefined =>
    winner.isLeveraged ? t('leverageTwrCardHint') : undefined
  const growthModeOptions: { mode: GrowthMode; label: string }[] = [
    { mode: 'equity', label: t('growthModeEquity') },
    { mode: 'nav', label: t('growthModeUnitNav') },
  ]

  const axisTickStyle = { fontSize: 11, fill: '#64748B' }
  const legendStyle = { fontSize: '12px', paddingTop: '10px' }

  return (
    <div className="space-y-7">
      {/* One announcement for the page; each chart shows its own message */}
      <p className="sr-only" aria-live="polite">
        {charts === 'error' && t('chart_error')}
      </p>
      {showMath && <MathModelModal onClose={() => setShowMath(false)} />}

      {/* Executive Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-1">
        <div className="min-w-0">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h2 className="text-xl sm:text-2xl font-bold tracking-[-0.03em] text-slate-900">
              {t('simulationResults')}
            </h2>
            {backtestStartMonth && backtestEndMonth && (
              <span className="font-mono text-xs text-slate-500 tabular-nums">
                {backtestStartMonth} - {backtestEndMonth}
              </span>
            )}
          </div>
          <p className="text-sm text-slate-600 mt-1 leading-relaxed">{t('riskFirstSubtitle')}</p>
          <p className="text-xs text-slate-500 mt-1 leading-relaxed">{t('qldDataSourceNote')}</p>
        </div>

        <div className="flex-shrink-0">
          <div className="flex items-center gap-2.5 flex-wrap">
            <button
              type="button"
              onClick={handleOpenMathModal}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl border border-slate-200/90 bg-white text-slate-700 hover:bg-slate-50 hover:border-slate-300 text-xs sm:text-sm font-medium shadow-subtle transition-colors duration-150"
            >
              <HelpCircle className="w-4 h-4 text-slate-500" />
              <span>{t('math_title')}</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadReport}
              disabled={isPreparingReport}
              aria-busy={isPreparingReport}
              className={clsx(
                'inline-flex items-center gap-2 h-9 px-4 rounded-xl text-xs sm:text-sm font-semibold transition-colors duration-150',
                isPreparingReport && 'bg-slate-200 text-slate-600 cursor-not-allowed',
                charts === 'error'
                  ? 'bg-slate-100 text-slate-600 border border-slate-200/90 cursor-not-allowed'
                  : !isPreparingReport && 'bg-blue-700 text-white hover:bg-blue-800 shadow-sm',
              )}
            >
              <FileDown className={clsx('w-4 h-4', isPreparingReport && 'animate-bounce')} />
              <span>{isPreparingReport ? t('pdf_preparing') : t('downloadReport')}</span>
            </button>
          </div>
          <p
            role="status"
            data-testid="pdf-note"
            className="text-xs text-slate-600 lg:text-right [&:not(:empty)]:mt-2"
          >
            {reportNote && t(reportNote)}
          </p>
        </div>
      </div>

      {/* #1 Priority: Solvency & Bankruptcy Survival Verdict */}
      <div>
        <SolvencyBanner results={results} />
        <BenchmarkDepletionNote results={results} />
      </div>

      {/* #2 Priority: Risk & Drawdown Resilience Metrics */}
      <section>
        <SectionHeading title={t('perspective_risk')} note={t('twrRiskSectionNote')} />
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <MetricCard
            title={t('lowestDrawdown')}
            value={`${bestDrawdown.metrics.maxDrawdown.toFixed(2)}%`}
            icon={<ShieldAlert className="w-4 h-4" />}
            winnerName={bestDrawdown.strategyName}
            winnerColor={bestDrawdown.color}
            highlight
          />
          <MetricCard
            title={t('maxRecoveryTime')}
            value={`${bestRecoveryMonths.metrics.maxRecoveryMonths} ${t('recoveryMonths')}`}
            icon={<Clock className="w-4 h-4" />}
            winnerName={bestRecoveryMonths.strategyName}
            winnerColor={bestRecoveryMonths.color}
            highlight
          />
          <MetricCard
            title={t('painIndex')}
            value={bestPainIndex.metrics.painIndex.toFixed(2)}
            icon={<Percent className="w-4 h-4" />}
            winnerName={bestPainIndex.strategyName}
            winnerColor={bestPainIndex.color}
            highlight
          />
        </div>
      </section>

      {/* #3 Priority: Lead Stress Chart - Historical Drawdown */}
      <div
        id="drawdown-chart"
        className="bg-white p-4 sm:p-6 rounded-2xl border border-slate-200/85 shadow-card"
      >
        <div className="mb-4">
          <h3 className="text-base font-semibold tracking-[-0.015em] text-slate-900">
            {t('historicalDrawdown')}
          </h3>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">{t('drawdownBasisSubtitle')}</p>
        </div>
        <div style={{ height: `${calculateChartHeight(340)}px` }}>
          <ChartFrame>
            {({ CartesianGrid, Legend, Line, LineChart, Tooltip, XAxis, YAxis }) => (
              <LineChart data={drawdownData} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                <XAxis
                  dataKey="date"
                  tick={axisTickStyle}
                  tickFormatter={(val) => val.substring(0, 4)}
                  axisLine={{ stroke: '#E2E8F0' }}
                  tickLine={false}
                  minTickGap={24}
                />
                <YAxis
                  tick={axisTickStyle}
                  axisLine={false}
                  tickLine={false}
                  width={48}
                  unit="%"
                  domain={[
                    (dataMin: number) =>
                      Math.max(-100, -getCleanAxisConfig(0, Math.abs(dataMin)).maxBound),
                    0,
                  ]}
                  ticks={drawdownTicks}
                  interval={0}
                />
                <Tooltip content={<ChartTooltip formatType="percent" />} />
                <Legend wrapperStyle={legendStyle} iconType="plainline" />
                {chartResults.map((res) => {
                  const isBenchmark = res.strategyName.toLowerCase().includes('benchmark')
                  return (
                    <Line
                      key={res.strategyName}
                      type="monotone"
                      dataKey={res.strategyName}
                      stroke={isBenchmark ? '#94A3B8' : res.color}
                      strokeWidth={isBenchmark ? 1.5 : 2.2}
                      strokeDasharray={isBenchmark ? '5 4' : undefined}
                      dot={false}
                      activeDot={{ r: 3.5, strokeWidth: 2, stroke: '#FFFFFF' }}
                      isAnimationActive={false}
                    />
                  )
                })}
              </LineChart>
            )}
          </ChartFrame>
        </div>
      </div>

      {/* #4 Priority: Risk-First Comparison Table */}
      <PerformanceTable results={results} onOpenMathModal={handleOpenMathModal} />

      {/* #5 Priority: Leverage, Risk Exposure & Liquidity Cushion Diagnostics */}
      <div className="space-y-6">
        <SectionHeading title={t('sectionRiskDiagnostics')} />

        {/* LTV Chart - Highest leverage diagnostic when asset pledge is active */}
        {leveragedProfiles.length > 0 && (
          <div
            id="ltv-chart"
            className="bg-white p-4 sm:p-6 rounded-2xl border border-slate-200/85 shadow-card"
          >
            <div className="mb-4">
              <h3 className="text-base font-semibold tracking-[-0.015em] text-slate-900">
                {t('ltvChartTitle')}
              </h3>
              <p className="text-xs sm:text-sm text-slate-500 mt-1">{t('ltvChartDesc')}</p>
            </div>
            <div style={{ height: `${calculateChartHeight(300)}px` }}>
              <ChartFrame compact>
                {({ CartesianGrid, Legend, Line, LineChart, Tooltip, XAxis, YAxis }) => (
                  <LineChart data={ltvData} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                    <XAxis
                      dataKey="date"
                      tick={axisTickStyle}
                      tickFormatter={(val) => val.substring(0, 4)}
                      axisLine={{ stroke: '#E2E8F0' }}
                      tickLine={false}
                      minTickGap={24}
                    />
                    <YAxis
                      tick={axisTickStyle}
                      axisLine={false}
                      tickLine={false}
                      width={48}
                      unit="%"
                      domain={[
                        0,
                        (dataMax: number) =>
                          Math.min(100, getCleanAxisConfig(0, Math.max(10, dataMax), 5).maxBound),
                      ]}
                      ticks={(() => {
                        const dataMax = results.reduce(
                          (max, res) => Math.max(max, ...res.history.map((h) => h.ltv)),
                          0,
                        )
                        const config = getCleanAxisConfig(0, Math.max(10, dataMax), 5)
                        return config.ticks.filter((tickVal) => tickVal <= 100)
                      })()}
                      interval={0}
                      allowDataOverflow={false}
                    />
                    <Tooltip content={<ChartTooltip formatType="percent" />} />
                    <Legend wrapperStyle={legendStyle} iconType="circle" />
                    {chartResults.map((res) => (
                      <Line
                        key={res.strategyName}
                        type="monotone"
                        dataKey={res.strategyName}
                        stroke={res.color}
                        strokeWidth={2}
                        dot={false}
                        activeDot={{ r: 3.5, strokeWidth: 2, stroke: '#FFFFFF' }}
                        name={`${res.strategyName} LTV`}
                        isAnimationActive={false}
                      />
                    ))}
                  </LineChart>
                )}
              </ChartFrame>
            </div>
          </div>
        )}

        {/* Portfolio Beta Exposure */}
        <div
          id="beta-chart"
          className="bg-white p-4 sm:p-6 rounded-2xl border border-slate-200/85 shadow-card"
        >
          <div className="mb-4">
            <h3 className="text-base font-semibold tracking-[-0.015em] text-slate-900">
              {t('betaChartTitle')}
            </h3>
            <p className="text-xs sm:text-sm text-slate-500 mt-1">{t('betaChartDesc')}</p>
          </div>
          <div style={{ height: `${calculateChartHeight(300)}px` }}>
            <ChartFrame compact>
              {({
                CartesianGrid,
                Legend,
                Line,
                LineChart,
                ReferenceLine,
                Tooltip,
                XAxis,
                YAxis,
              }) => (
                <LineChart data={betaData} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                  <XAxis
                    dataKey="date"
                    tick={axisTickStyle}
                    tickFormatter={(val) => val.substring(0, 4)}
                    axisLine={{ stroke: '#E2E8F0' }}
                    tickLine={false}
                    minTickGap={24}
                  />
                  <YAxis
                    tick={axisTickStyle}
                    axisLine={false}
                    tickLine={false}
                    width={44}
                    domain={[
                      0,
                      (dataMax: number) => getCleanAxisConfig(0, Math.max(1, dataMax), 5).maxBound,
                    ]}
                    ticks={(() => {
                      const dataMax = results.reduce(
                        (max, res) => Math.max(max, ...res.history.map((h) => h.beta)),
                        0,
                      )
                      return getCleanAxisConfig(0, Math.max(1, dataMax), 5).ticks
                    })()}
                    interval={0}
                  />
                  <ReferenceLine y={1} stroke="#CBD5E1" strokeDasharray="4 4" />
                  <Tooltip content={<ChartTooltip formatType="number" />} />
                  <Legend wrapperStyle={legendStyle} iconType="plainline" />
                  {chartResults.map((res) => {
                    const isBenchmark = res.strategyName.toLowerCase().includes('benchmark')
                    return (
                      <Line
                        key={res.strategyName}
                        type="monotone"
                        dataKey={res.strategyName}
                        stroke={isBenchmark ? '#94A3B8' : res.color}
                        strokeWidth={isBenchmark ? 1.5 : 2}
                        strokeDasharray={isBenchmark ? '5 4' : undefined}
                        dot={false}
                        activeDot={{ r: 3.5, strokeWidth: 2, stroke: '#FFFFFF' }}
                        name={`${res.strategyName} Beta`}
                        isAnimationActive={false}
                      />
                    )
                  })}
                </LineChart>
              )}
            </ChartFrame>
          </div>
        </div>

        {/* Cash Cushion / Liquidity Buffer Grid */}
        {cashCharts.length > 0 && (
          <section className="space-y-4">
            <div>
              <h3 className="text-base font-semibold tracking-[-0.015em] text-slate-900">
                {t('cashAllocationAnalysis')}
              </h3>
              <p className="text-xs sm:text-sm text-slate-500 mt-0.5">{t('cashAnalysisDesc')}</p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 sm:gap-5">
              {cashCharts.map(({ res, data, hasDebt }) => (
                <div
                  key={res.strategyName}
                  className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200/85 shadow-card flex flex-col"
                >
                  <div className="flex items-center gap-2 mb-3">
                    <span
                      className="w-2.5 h-2.5 rounded-full flex-shrink-0"
                      style={{ backgroundColor: res.color }}
                    />
                    <h4 className="font-semibold text-sm text-slate-900 truncate">
                      {res.strategyName}
                    </h4>
                  </div>
                  <div className="h-[200px] w-full">
                    <ChartFrame compact>
                      {({ Area, CartesianGrid, ComposedChart, Line, Tooltip, XAxis, YAxis }) => (
                        <ComposedChart
                          data={data}
                          margin={{ top: 4, right: 4, left: -12, bottom: 0 }}
                        >
                          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#F1F5F9" />
                          <XAxis
                            dataKey="date"
                            tick={{ fontSize: 10, fill: '#64748B' }}
                            tickFormatter={(val) => val.substring(0, 4)}
                            axisLine={{ stroke: '#E2E8F0' }}
                            tickLine={false}
                            minTickGap={45}
                          />
                          <YAxis
                            yAxisId="left"
                            domain={[0, 100]}
                            ticks={[0, 25, 50, 75, 100]}
                            tick={{ fontSize: 10, fill: '#64748B' }}
                            axisLine={false}
                            tickLine={false}
                            unit="%"
                          />
                          <YAxis
                            yAxisId="right"
                            orientation="right"
                            tick={{ fontSize: 10, fill: '#059669' }}
                            axisLine={false}
                            tickLine={false}
                            width={46}
                            tickFormatter={formatCompactCurrencyTick}
                          />
                          <Tooltip content={<ChartTooltip formatType="auto" />} />
                          <Area
                            yAxisId="left"
                            type="monotone"
                            dataKey="equityPct"
                            stackId="1"
                            stroke={res.color}
                            fill={res.color}
                            fillOpacity={0.38}
                            name={t('equityPct')}
                            isAnimationActive={false}
                          />
                          <Area
                            yAxisId="left"
                            type="monotone"
                            dataKey="cashPct"
                            stackId="1"
                            stroke="#059669"
                            fill="#10B981"
                            fillOpacity={0.42}
                            name={t('cashPct')}
                            isAnimationActive={false}
                          />
                          <Line
                            yAxisId="right"
                            type="monotone"
                            dataKey="cashAmount"
                            stroke="#047857"
                            strokeWidth={2}
                            dot={false}
                            name={t('cashAmount')}
                            isAnimationActive={false}
                          />
                          {hasDebt && (
                            <Line
                              yAxisId="right"
                              type="monotone"
                              dataKey="debtAmount"
                              stroke="#DC2626"
                              strokeWidth={2}
                              strokeDasharray="4 3"
                              dot={false}
                              name={t('debtAmount')}
                              isAnimationActive={false}
                            />
                          )}
                        </ComposedChart>
                      )}
                    </ChartFrame>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Worst Year / Annual Returns Distribution */}
        <div className="bg-white p-4 sm:p-6 rounded-2xl border border-slate-200/85 shadow-card">
          <div className="mb-4">
            <h3 className="text-base font-semibold tracking-[-0.015em] text-slate-900">
              {t('worstYear')}
            </h3>
            <p className="text-xs sm:text-sm text-slate-500 mt-1">
              {t('annualReturnsBasisSubtitle')}
            </p>
          </div>
          <div style={{ height: `${calculateChartHeight(300)}px` }}>
            <ChartFrame compact>
              {({ Bar, BarChart, CartesianGrid, Legend, ReferenceLine, Tooltip, XAxis, YAxis }) => (
                <BarChart
                  data={annualReturnsData}
                  margin={{ top: 8, right: 12, left: 0, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                  <XAxis
                    dataKey="year"
                    tick={axisTickStyle}
                    axisLine={{ stroke: '#E2E8F0' }}
                    tickLine={false}
                  />
                  <YAxis
                    tick={axisTickStyle}
                    axisLine={false}
                    tickLine={false}
                    width={48}
                    unit="%"
                  />
                  <ReferenceLine y={0} stroke="#CBD5E1" strokeWidth={1.2} />
                  <Tooltip content={<ChartTooltip formatType="percent" />} />
                  <Legend wrapperStyle={legendStyle} iconType="circle" />
                  {chartResults.map((res) => (
                    <Bar
                      key={res.strategyName}
                      dataKey={res.strategyName}
                      fill={res.color}
                      radius={[4, 4, 0, 0]}
                      isAnimationActive={false}
                    />
                  ))}
                </BarChart>
              )}
            </ChartFrame>
          </div>
        </div>

        {/* Risk-Reward Efficiency Perspective */}
        <section>
          <SectionHeading title={t('perspective_ratio')} note={t('twrRatioSectionNote')} />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <MetricCard
              title={t('bestSharpe')}
              value={bestSharpe.metrics.sharpeRatio.toFixed(2)}
              subValue={getLeverageCardHint(bestSharpe)}
              icon={<Activity className="w-4 h-4" />}
              winnerName={bestSharpe.strategyName}
              winnerColor={bestSharpe.color}
            />
            <MetricCard
              title={t('calmarRatio')}
              value={bestCalmar.metrics.calmarRatio.toFixed(2)}
              subValue={getLeverageCardHint(bestCalmar)}
              icon={<Scale className="w-4 h-4" />}
              winnerName={bestCalmar.strategyName}
              winnerColor={bestCalmar.color}
            />
          </div>
          <RiskReturnCard results={results} />
        </section>
      </div>

      {/* Secondary Section: Historical Return Reference (Explicitly Non-Predictive) */}
      <div className="space-y-6 pt-2">
        <SectionHeading
          title={t('sectionHistoricalReference')}
          note={t('historicalReferenceNote')}
        />

        {/* Portfolio Growth Chart (CRITICAL: Last direct > div must stay dynamic height container) */}
        <div
          id="portfolio-growth-chart"
          className="bg-white p-4 sm:p-6 rounded-2xl border border-slate-200/85 shadow-card"
        >
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 mb-4">
            <div className="flex flex-wrap items-center gap-2.5">
              <h3 className="text-base font-semibold tracking-[-0.015em] text-slate-900">
                {growthMode === 'nav' ? t('portfolioGrowthUnitNav') : t('portfolioGrowth')}
              </h3>
              {isSelectionMode && (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700">
                  <BoxSelect className="w-3.5 h-3.5" />
                  {t('selectionModeActive')}
                </span>
              )}
              {(zoomState.left || zoomState.right) && (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-blue-700">
                  <ZoomIn className="w-3.5 h-3.5" />
                  {t('zoomed')}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <p className="text-xs text-slate-500 hidden md:block mr-1">{t('dragToZoom')}</p>
              <div
                role="group"
                aria-label={t('portfolioGrowth')}
                className="inline-flex p-0.5 rounded-lg border border-slate-200/90 bg-slate-100/80"
              >
                {growthModeOptions.map(({ mode, label }) => (
                  <button
                    key={mode}
                    type="button"
                    data-testid={`growth-mode-${mode}`}
                    aria-pressed={growthMode === mode}
                    // The PDF export captures this chart and titles it by view
                    disabled={isPreparingReport}
                    onClick={() => setGrowthMode(mode)}
                    className={clsx(
                      'px-2.5 py-1 text-xs font-semibold rounded-md transition-colors duration-150',
                      growthMode === mode
                        ? 'bg-white text-slate-900 shadow-subtle'
                        : 'text-slate-600 hover:text-slate-900',
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setIsSelectionMode(!isSelectionMode)}
                className={clsx(
                  'inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors duration-150',
                  isSelectionMode
                    ? 'bg-amber-600 text-white border-amber-600 hover:bg-amber-700'
                    : 'bg-white text-slate-700 border-slate-200/90 hover:bg-slate-50 hover:border-slate-300',
                )}
                title={t('selectionMode')}
              >
                {isSelectionMode ? (
                  <BoxSelect className="w-3.5 h-3.5" />
                ) : (
                  <MousePointer2 className="w-3.5 h-3.5" />
                )}
                <span>{t('selectionMode')}</span>
              </button>

              {(zoomState.left || zoomState.right) && (
                <button
                  type="button"
                  onClick={handleZoomOut}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200/80 rounded-lg border border-slate-200/80 transition-colors duration-150"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>{t('resetZoom')}</span>
                </button>
              )}
            </div>
          </div>

          <div style={{ height: `${calculateChartHeight(400)}px` }}>
            <ChartFrame compact>
              {({
                CartesianGrid,
                Legend,
                Line,
                LineChart,
                ReferenceArea,
                Tooltip,
                XAxis,
                YAxis,
              }) => (
                <LineChart
                  data={visibleChartData}
                  margin={{ top: 8, right: 12, left: 4, bottom: 4 }}
                  // eslint-disable-next-line @typescript-eslint/no-explicit-any
                  onMouseDown={(e: any) => e && setRefAreaLeft(e.activeLabel || null)}
                  // eslint-disable-next-line @typescript-eslint/no-explicit-any
                  onMouseMove={(e: any) => refAreaLeft && setRefAreaRight(e.activeLabel || null)}
                  onMouseUp={handleZoom}
                  {...({
                    // eslint-disable-next-line @typescript-eslint/no-explicit-any
                    onTouchStart: (e: any) => e && setRefAreaLeft(e.activeLabel || null),
                    // eslint-disable-next-line @typescript-eslint/no-explicit-any
                    onTouchMove: (e: any) => refAreaLeft && setRefAreaRight(e.activeLabel || null),
                    onTouchEnd: handleZoom,
                    // eslint-disable-next-line @typescript-eslint/no-explicit-any
                  } as any)}
                  style={{ cursor: isSelectionMode ? 'crosshair' : 'default' }}
                >
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                  <XAxis
                    dataKey="date"
                    tick={axisTickStyle}
                    tickFormatter={(val) => val.substring(0, 4)}
                    axisLine={{ stroke: '#E2E8F0' }}
                    tickLine={false}
                    minTickGap={24}
                  />
                  <YAxis
                    tick={axisTickStyle}
                    axisLine={false}
                    tickLine={false}
                    width={62}
                    tickFormatter={(val: number) =>
                      growthMode === 'nav'
                        ? formatUnitNavTick(val, currentGrowthConfig.step)
                        : formatCompactCurrencyTick(val)
                    }
                    domain={[currentGrowthConfig.minBound, currentGrowthConfig.maxBound]}
                    ticks={currentGrowthConfig.ticks}
                    interval={0}
                    allowDataOverflow={true}
                  />
                  <Tooltip
                    content={
                      <ChartTooltip formatType={growthMode === 'nav' ? 'nav' : 'currency'} />
                    }
                  />
                  <Legend wrapperStyle={legendStyle} />
                  <Line
                    dataKey="_yAnchor"
                    stroke="none"
                    dot={false}
                    activeDot={false}
                    legendType="none"
                    connectNulls
                    isAnimationActive={false}
                  />
                  {refAreaLeft && refAreaRight && (
                    <ReferenceArea
                      x1={refAreaLeft}
                      x2={refAreaRight}
                      strokeOpacity={0.35}
                      fill="#2563EB"
                      fillOpacity={0.1}
                    />
                  )}
                  {chartResults.map((res) => {
                    const isBenchmark = res.strategyName.toLowerCase().includes('benchmark')
                    return (
                      <Line
                        key={res.strategyName}
                        type="monotone"
                        dataKey={res.strategyName}
                        legendType="plainline"
                        stroke={isBenchmark ? '#94A3B8' : res.color}
                        strokeWidth={isBenchmark ? 1.5 : 2.2}
                        strokeDasharray={isBenchmark ? '5 4' : undefined}
                        dot={false}
                        activeDot={{ r: 4, strokeWidth: 2, stroke: '#FFFFFF' }}
                        isAnimationActive={false}
                      />
                    )
                  })}
                </LineChart>
              )}
            </ChartFrame>
          </div>

          {isLargeSet && (
            <p className="text-xs text-slate-500 mt-3 text-center">{t('largeSetWarning')}</p>
          )}
        </div>

        {/* Historical Absolute Return Metrics (De-emphasized reference) */}
        <section>
          <SectionHeading title={t('perspective_return')} />
          <p
            data-testid="cagr-basis-notice"
            className="mb-3.5 rounded-xl border border-blue-200/80 bg-blue-50/60 px-4 py-3 text-xs sm:text-sm text-slate-700 leading-relaxed"
          >
            {t('cagrBasisChangeNotice')}
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <MetricCard
              title={t('bestBalance')}
              value={`$${Math.round(bestBalance.metrics.finalBalance).toLocaleString()}`}
              icon={<TrendingUp className="w-4 h-4" />}
              winnerName={bestBalance.strategyName}
              winnerColor={bestBalance.color}
            />
            <MetricCard
              title={t('bestCagr')}
              value={`${bestCAGR.metrics.cagr.toFixed(2)}%`}
              subValue={getLeverageCardHint(bestCAGR)}
              icon={<Zap className="w-4 h-4" />}
              winnerName={bestCAGR.strategyName}
              winnerColor={bestCAGR.color}
            />
            <MetricCard
              title={t('bestIrr')}
              value={`${bestIRR.metrics.irr.toFixed(2)}%`}
              icon={<Zap className="w-4 h-4" />}
              winnerName={bestIRR.strategyName}
              winnerColor={bestIRR.color}
            />
          </div>
        </section>
      </div>
    </div>
  )
}

/** Editing a profile leaves the results unchanged, so it must not redraw them */
export const ResultsDashboard = React.memo(ResultsDashboardView)
