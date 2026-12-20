import React, { useMemo, useState } from 'react'
import { SimulationResult } from '../types'
import { AlertTriangle, ArrowUpDown, ChevronDown, ChevronUp, HelpCircle } from 'lucide-react'
import { useTranslation } from '../services/i18n'

type SortKey = keyof SimulationResult['metrics'] | 'strategyName'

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
      const aVal = sortConfig.key === 'strategyName' ? a.strategyName : a.metrics[sortConfig.key]
      const bVal = sortConfig.key === 'strategyName' ? b.strategyName : b.metrics[sortConfig.key]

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

  const columns: { key: SortKey; label: string; align: 'left' | 'right' }[] = [
    { key: 'strategyName', label: t('col_strategy'), align: 'left' },
    { key: 'finalBalance', label: t('col_balance'), align: 'right' },
    { key: 'cagr', label: t('col_cagr'), align: 'right' },
    { key: 'irr', label: t('col_irr'), align: 'right' },
    { key: 'maxDrawdown', label: t('col_maxDD'), align: 'right' },
    { key: 'sharpeRatio', label: t('col_sharpe'), align: 'right' },
    { key: 'calmarRatio', label: t('col_calmar'), align: 'right' },
    { key: 'painIndex', label: t('col_pain'), align: 'right' },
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

      <div className="overflow-x-auto custom-scrollbar">
        <table className="w-full text-sm text-left border-collapse">
          <thead className="bg-slate-50/80 border-b border-slate-200/80 text-xs font-semibold text-slate-600">
            <tr>
              {columns.map((col, idx) => {
                const isActive = sortConfig?.key === col.key
                return (
                  <th
                    key={col.key}
                    onClick={() => handleSort(col.key)}
                    className={`px-4 py-3 cursor-pointer group select-none whitespace-nowrap transition-colors duration-150 hover:text-slate-900 ${
                      col.align === 'right' ? 'text-right' : 'text-left'
                    } ${
                      idx === 0
                        ? 'sticky left-0 z-10 bg-slate-50/95 backdrop-blur-sm border-r border-slate-200/60 sm:border-r-0'
                        : ''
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
                    className={`px-4 py-3.5 font-semibold text-slate-900 whitespace-nowrap sticky left-0 z-10 border-r border-slate-100 sm:border-r-0 ${
                      res.isBankrupt ? 'bg-red-50/95' : isBenchmark ? 'bg-slate-50/95' : 'bg-white'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <span
                        className="w-2.5 h-2.5 rounded-full flex-shrink-0"
                        style={{ backgroundColor: res.color }}
                      />
                      <span className={isBenchmark ? 'text-slate-600 font-medium' : ''}>
                        {res.strategyName}
                      </span>
                      {res.isBankrupt && (
                        <span title={t('bankrupt')} className="text-red-600 flex-shrink-0">
                          <AlertTriangle className="w-4 h-4" />
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-3.5 text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                    ${Math.round(res.metrics.finalBalance).toLocaleString()}
                  </td>
                  <td className="px-4 py-3.5 text-right font-mono font-medium text-emerald-700 tabular-nums whitespace-nowrap">
                    {res.metrics.cagr.toFixed(2)}%
                  </td>
                  <td className="px-4 py-3.5 text-right font-mono font-medium text-blue-700 tabular-nums whitespace-nowrap">
                    {res.metrics.irr.toFixed(2)}%
                  </td>
                  <td className="px-4 py-3.5 text-right font-mono font-medium text-red-600 tabular-nums whitespace-nowrap">
                    {res.metrics.maxDrawdown.toFixed(2)}%
                  </td>
                  <td className="px-4 py-3.5 text-right font-mono text-slate-700 tabular-nums whitespace-nowrap">
                    {res.metrics.sharpeRatio.toFixed(2)}
                  </td>
                  <td className="px-4 py-3.5 text-right font-mono font-medium text-amber-700 tabular-nums whitespace-nowrap">
                    {res.metrics.calmarRatio.toFixed(2)}
                  </td>
                  <td className="px-4 py-3.5 text-right font-mono font-medium text-violet-700 tabular-nums whitespace-nowrap">
                    {res.metrics.painIndex.toFixed(2)}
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
