import React, { useMemo, useState } from 'react'
import { SimulationResult } from '../types'
import {
  AlertTriangle,
  ArrowUpDown,
  ChevronDown,
  ChevronUp,
  HelpCircle,
  Info,
  ShieldCheck,
} from 'lucide-react'
import { useTranslation } from '../services/i18n'
import { toMonthKey } from '../services/marketDataWindow'
import { getNavWipeoutDate, hasSurvivingNavWipeout } from '../services/solvencyBanner'

type SortKey = keyof SimulationResult['metrics'] | 'strategyName' | 'isBankrupt'

// Columns that pledge leverage amplifies most
const LEVERAGE_SENSITIVE_COLUMNS: ReadonlySet<SortKey> = new Set([
  'cagr',
  'sharpeRatio',
  'calmarRatio',
])

const getStatusRank = (result: SimulationResult): number => {
  if (result.isBankrupt) return 3
  if (hasSurvivingNavWipeout(result)) return 2
  return result.depletedDate ? 1 : 0
}

interface PerformanceTableProps {
  results: SimulationResult[]
  onOpenMathModal: () => void
}

export const PerformanceTable: React.FC<PerformanceTableProps> = ({ results, onOpenMathModal }) => {
  const { t } = useTranslation()
  const [sortConfig, setSortConfig] = useState<{
    key: SortKey
    direction: 'asc' | 'desc'
  } | null>(null)

  const handleSort = (key: SortKey) => {
    let direction: 'asc' | 'desc' = 'desc'
    if (sortConfig && sortConfig.key === key && sortConfig.direction === 'desc') {
      direction = 'asc'
    }
    setSortConfig({ key, direction })
  }

  const sortedResults = useMemo(() => {
    if (!sortConfig) return results
    return [...results].sort((a, b) => {
      let aVal: string | number
      let bVal: string | number

      if (sortConfig.key === 'strategyName') {
        aVal = a.strategyName
        bVal = b.strategyName
      } else if (sortConfig.key === 'isBankrupt') {
        aVal = getStatusRank(a)
        bVal = getStatusRank(b)
      } else {
        aVal = a.metrics[sortConfig.key]
        bVal = b.metrics[sortConfig.key]
      }

      if (aVal < bVal) return sortConfig.direction === 'asc' ? -1 : 1
      if (aVal > bVal) return sortConfig.direction === 'asc' ? 1 : -1
      return 0
    })
  }, [results, sortConfig])

  const SortIcon = ({ column }: { column: SortKey }) => {
    if (!sortConfig || sortConfig.key !== column) {
      return (
        <ArrowUpDown className="w-3 h-3 ml-1 text-slate-400 opacity-40 group-hover:opacity-100 transition-opacity duration-150 flex-shrink-0" />
      )
    }
    return sortConfig.direction === 'asc' ? (
      <ChevronUp className="w-3.5 h-3.5 ml-1 text-blue-700 flex-shrink-0" />
    ) : (
      <ChevronDown className="w-3.5 h-3.5 ml-1 text-blue-700 flex-shrink-0" />
    )
  }

  const hasLeverage = results.some((r) => r.isLeveraged)

  // Unit NAV (TWR) columns sit left of the divider; account cash-flow columns (IRR, $) sit right
  const columns: { key: SortKey; label: string; align: 'left' | 'right' }[] = [
    { key: 'strategyName', label: t('col_strategy'), align: 'left' },
    { key: 'isBankrupt', label: t('col_status'), align: 'left' },
    { key: 'maxDrawdown', label: t('col_maxDD'), align: 'right' },
    { key: 'maxRecoveryMonths', label: t('col_recovery'), align: 'right' },
    { key: 'painIndex', label: t('col_pain'), align: 'right' },
    { key: 'worstYearReturn', label: t('col_worstYear'), align: 'right' },
    { key: 'calmarRatio', label: t('col_calmar'), align: 'right' },
    { key: 'sharpeRatio', label: t('col_sharpe'), align: 'right' },
    { key: 'cagr', label: t('col_cagr'), align: 'right' },
    { key: 'irr', label: t('col_irr'), align: 'right' },
    { key: 'finalBalance', label: t('col_balance'), align: 'right' },
  ]

  return (
    <section className="bg-white rounded-2xl border border-slate-200/85 shadow-card overflow-hidden">
      <div className="px-4 sm:px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <h3 className="text-base font-semibold tracking-[-0.015em] text-slate-900 truncate">
            {t('perfComparison')}
          </h3>
          <button
            type="button"
            onClick={onOpenMathModal}
            className="text-slate-400 hover:text-blue-700 hover:bg-blue-50 p-1.5 rounded-lg transition-colors duration-150"
            title={t('math_title')}
            aria-label={t('math_title')}
          >
            <HelpCircle className="w-4 h-4" />
          </button>
        </div>
        <span className="text-xs font-mono text-slate-500 tabular-nums flex-shrink-0">
          {results.length} {t('profiles')}
        </span>
      </div>

      <p
        data-testid="table-basis-legend"
        className="px-4 sm:px-6 py-2.5 border-b border-slate-100 text-xs text-slate-500 leading-relaxed"
      >
        {t('tableBasisLegend')}
      </p>

      {hasLeverage && (
        <p
          data-testid="leverage-twr-hint"
          className="flex items-start gap-2 px-4 sm:px-6 py-2.5 border-b border-amber-200/70 bg-amber-50/70 text-xs text-amber-900 leading-relaxed"
        >
          <AlertTriangle className="w-3.5 h-3.5 mt-0.5 flex-shrink-0 text-amber-700" />
          <span>{t('leverageTwrTableHint')}</span>
        </p>
      )}

      <div className="overflow-x-auto custom-scrollbar">
        <table className="w-full text-[13px] text-left border-collapse">
          <thead className="bg-slate-50/80 border-b border-slate-200/80 text-xs font-semibold text-slate-600">
            <tr>
              {columns.map((col, idx) => {
                const isActive = sortConfig?.key === col.key
                return (
                  <th
                    key={col.key}
                    onClick={() => handleSort(col.key)}
                    title={
                      hasLeverage && LEVERAGE_SENSITIVE_COLUMNS.has(col.key)
                        ? t('leverageTwrCardHint')
                        : undefined
                    }
                    className={`px-2.5 py-3 cursor-pointer group select-none whitespace-nowrap transition-colors duration-150 hover:text-slate-900 ${
                      col.align === 'right' ? 'text-right' : 'text-left'
                    } ${
                      idx === 0
                        ? 'sticky left-0 z-10 bg-slate-50/95 backdrop-blur-sm border-r border-slate-200/60 sm:border-r-0 pl-4'
                        : ''
                    } ${idx === columns.length - 1 ? 'pr-4' : ''} ${
                      col.key === 'irr' ? 'border-l border-slate-200/70' : ''
                    } ${isActive ? 'text-blue-700' : ''}`}
                  >
                    <div
                      className={`inline-flex items-center ${
                        col.align === 'right' ? 'justify-end' : 'justify-start'
                      }`}
                    >
                      <span>{col.label}</span>
                      <SortIcon column={col.key} />
                    </div>
                  </th>
                )
              })}
            </tr>
          </thead>

          <tbody className="divide-y divide-slate-100">
            {sortedResults.map((res) => {
              const isBenchmark = res.strategyName.toLowerCase().includes('benchmark')
              return (
                <tr
                  key={res.strategyName}
                  className={`transition-colors duration-150 ${
                    res.isBankrupt
                      ? 'bg-red-50/70 hover:bg-red-50'
                      : isBenchmark
                        ? 'bg-slate-50/40 hover:bg-slate-50/90'
                        : 'bg-white hover:bg-slate-50/80'
                  }`}
                >
                  <td
                    className={`pl-4 pr-2.5 py-3 font-semibold text-slate-900 whitespace-nowrap sticky left-0 z-10 border-r border-slate-100 sm:border-r-0 ${
                      res.isBankrupt ? 'bg-red-50/95' : isBenchmark ? 'bg-slate-50/95' : 'bg-white'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className="w-2.5 h-2.5 rounded-full flex-shrink-0"
                        style={{ backgroundColor: res.color }}
                      />
                      <span className={isBenchmark ? 'text-slate-600 font-medium' : ''}>
                        {res.strategyName}
                      </span>
                    </div>
                  </td>

                  <td className="px-2.5 py-3 whitespace-nowrap">
                    {res.isBankrupt ? (
                      <span
                        title={res.bankruptcyDate || t('bankrupt')}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-red-700 bg-red-100/80 px-2 py-0.5 rounded-md font-mono tabular-nums"
                      >
                        <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0" />
                        <span>{res.bankruptcyDate || t('bankrupt')}</span>
                      </span>
                    ) : hasSurvivingNavWipeout(res) ? (
                      <span
                        title={getNavWipeoutDate(res) ?? undefined}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-amber-800 bg-amber-100/80 px-2 py-0.5 rounded-md"
                      >
                        <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0" />
                        <span>{t('statusNavWipedOut')}</span>
                      </span>
                    ) : res.depletedDate ? (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-700 bg-slate-200/70 px-2 py-0.5 rounded-md">
                        <Info className="w-3.5 h-3.5 flex-shrink-0" />
                        <span>
                          {t('statusDepleted').replace('{month}', toMonthKey(res.depletedDate))}
                        </span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                        <ShieldCheck className="w-3.5 h-3.5 flex-shrink-0" />
                        <span>{t('statusSurvived')}</span>
                      </span>
                    )}
                  </td>

                  <td className="px-2.5 py-3 text-right font-mono font-semibold text-red-600 tabular-nums whitespace-nowrap">
                    {res.metrics.maxDrawdown.toFixed(2)}%
                  </td>
                  <td className="px-2.5 py-3 text-right font-mono font-medium text-slate-900 tabular-nums whitespace-nowrap">
                    {res.metrics.maxRecoveryMonths} {t('recoveryMonths')}
                  </td>
                  <td className="px-2.5 py-3 text-right font-mono font-medium text-violet-700 tabular-nums whitespace-nowrap">
                    {res.metrics.painIndex.toFixed(2)}
                  </td>
                  <td
                    className={`px-2.5 py-3 text-right font-mono font-medium tabular-nums whitespace-nowrap ${
                      res.metrics.worstYearReturn < 0 ? 'text-red-600' : 'text-slate-700'
                    }`}
                  >
                    {res.metrics.worstYearReturn.toFixed(2)}%
                  </td>
                  <td className="px-2.5 py-3 text-right font-mono font-medium text-amber-700 tabular-nums whitespace-nowrap">
                    {res.metrics.calmarRatio.toFixed(2)}
                  </td>
                  <td className="px-2.5 py-3 text-right font-mono text-slate-700 tabular-nums whitespace-nowrap">
                    {res.metrics.sharpeRatio.toFixed(2)}
                  </td>
                  <td className="px-2.5 py-3 text-right font-mono text-slate-600 tabular-nums whitespace-nowrap">
                    {res.metrics.cagr.toFixed(2)}%
                  </td>
                  <td className="px-2.5 py-3 text-right font-mono text-slate-600 tabular-nums whitespace-nowrap border-l border-slate-100">
                    {res.metrics.irr.toFixed(2)}%
                  </td>
                  <td className="pl-2.5 pr-4 py-3 text-right font-mono text-slate-600 tabular-nums whitespace-nowrap">
                    ${Math.round(res.metrics.finalBalance).toLocaleString()}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </section>
  )
}
