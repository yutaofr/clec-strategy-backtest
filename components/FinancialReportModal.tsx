import React, { useEffect, useState } from 'react'
import { SimulationResult } from '../types'
import { MARKET_DATA } from '../constants'
import { useTranslation } from '../services/i18n'
import { computeBalanceSheetRow } from '../services/accounting'
import { acquireBodyScrollLock } from '../services/scrollLock'
import { X, FileText, PieChart } from 'lucide-react'

interface FinancialReportModalProps {
  result: SimulationResult
  onClose: () => void
}

export const FinancialReportModal: React.FC<FinancialReportModalProps> = ({ result, onClose }) => {
  const { t } = useTranslation()
  const [activeTab, setActiveTab] = useState<'JOURNAL' | 'BALANCE'>('BALANCE')

  useEffect(() => {
    const releaseScrollLock = acquireBodyScrollLock()
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      releaseScrollLock()
    }
  }, [onClose])

  const fmt = (num: number) =>
    `$${num.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`
  const fmtDec = (num: number) =>
    `$${num.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

  const latestState = result.history[result.history.length - 1]

  // Filter history for Balance Sheet (Every 6 months: June & Dec)
  const balanceSheetHistory = result.history.filter((_, idx) => {
    const month = parseInt(result.history[idx].date.substring(5, 7))
    return month === 6 || month === 12 || idx === result.history.length - 1
  })

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="financial-report-title"
      className="fixed inset-0 z-[100] bg-slate-950/50 backdrop-blur-[3px] flex items-end sm:items-center justify-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="bg-white w-full sm:max-w-5xl h-[92dvh] sm:h-[88dvh] rounded-t-2xl sm:rounded-2xl shadow-elevated border border-slate-200/80 flex flex-col overflow-hidden animate-modal-in"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 sm:px-6 py-4 border-b border-slate-200/80 flex items-center justify-between gap-3 bg-white flex-shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <span
              className="w-3.5 h-3.5 rounded-full flex-shrink-0"
              style={{ backgroundColor: result.color }}
            />
            <div className="min-w-0">
              <h2
                id="financial-report-title"
                className="text-base sm:text-lg font-bold text-slate-900 truncate"
              >
                {t('reportTitle')}
              </h2>
              <p className="text-xs font-medium text-slate-500 truncate">{result.strategyName}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={t('close')}
            className="p-2 min-w-[40px] min-h-[40px] flex items-center justify-center hover:bg-slate-100 rounded-lg transition-colors duration-150 text-slate-500 hover:text-slate-900"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Summary Strip + Segmented Tabs */}
        <div className="px-4 sm:px-6 py-3 border-b border-slate-200/80 bg-slate-50/70 flex flex-col md:flex-row md:items-center justify-between gap-3 flex-shrink-0">
          {latestState && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-5 gap-y-2 text-xs">
              <div>
                <div className="text-slate-500">{t('finalEquity')}</div>
                <div className="font-mono font-semibold text-slate-900 text-sm tabular-nums">
                  {fmt(latestState.totalValue)}
                </div>
              </div>
              <div>
                <div className="text-slate-500">{t('finalCash')}</div>
                <div className="font-mono font-semibold text-emerald-700 text-sm tabular-nums">
                  {fmt(latestState.cashBalance)}
                </div>
              </div>
              <div>
                <div className="text-slate-500">{t('finalDebt')}</div>
                <div className="font-mono font-semibold text-red-600 text-sm tabular-nums">
                  {fmt(latestState.debtBalance + latestState.accruedInterest)}
                </div>
              </div>
              <div>
                <div className="text-slate-500">{t('finalLtv')}</div>
                <div
                  className={`font-mono font-semibold text-sm tabular-nums ${
                    latestState.ltv > 60 ? 'text-red-600' : 'text-slate-900'
                  }`}
                >
                  {latestState.ltv.toFixed(1)}%
                </div>
              </div>
            </div>
          )}

          <div className="inline-flex bg-slate-200/70 p-1 rounded-xl gap-1 self-start md:self-auto w-full sm:w-auto">
            <button
              type="button"
              onClick={() => setActiveTab('BALANCE')}
              className={`flex-1 sm:flex-initial py-1.5 px-3.5 text-xs font-semibold rounded-lg transition-colors duration-150 inline-flex items-center justify-center gap-1.5 ${
                activeTab === 'BALANCE'
                  ? 'bg-white text-blue-700 shadow-subtle'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <PieChart className="w-3.5 h-3.5" />
              <span>{t('tabBalanceSheet')}</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('JOURNAL')}
              className={`flex-1 sm:flex-initial py-1.5 px-3.5 text-xs font-semibold rounded-lg transition-colors duration-150 inline-flex items-center justify-center gap-1.5 ${
                activeTab === 'JOURNAL'
                  ? 'bg-white text-blue-700 shadow-subtle'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>{t('tabJournal')}</span>
            </button>
          </div>
        </div>

        {/* Content Area */}
        <div className="flex-1 overflow-auto overscroll-contain custom-scrollbar bg-canvas px-4 pt-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] sm:px-6 sm:pt-6 sm:pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))]">
          {activeTab === 'BALANCE' && (
            <div className="space-y-4">
              {balanceSheetHistory.map((state) => {
                const marketRow = MARKET_DATA.find((m) => m.date === state.date)
                const row = computeBalanceSheetRow(state, marketRow)

                return (
                  <div
                    key={state.date}
                    className="bg-white rounded-xl shadow-subtle border border-slate-200/85 overflow-hidden"
                  >
                    <div className="bg-slate-50/80 px-4 py-2.5 border-b border-slate-200/75 flex flex-wrap justify-between items-center gap-x-4 gap-y-1">
                      <span className="font-semibold text-sm text-slate-900 font-mono tabular-nums">
                        {state.date}
                      </span>
                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs font-medium text-slate-600 tabular-nums">
                        <span>
                          {t('unitNavLabel')}:{' '}
                          <span className="font-mono font-semibold text-slate-900">
                            {state.unitNav.toFixed(4)}
                          </span>
                        </span>
                        <span>
                          {t('marginLtv')}:{' '}
                          <span
                            className={`font-mono font-semibold ${
                              state.ltv > 60 ? 'text-red-600' : 'text-emerald-700'
                            }`}
                          >
                            {state.ltv.toFixed(1)}%
                          </span>
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-slate-100">
                      {/* Assets */}
                      <div className="p-4">
                        <h4 className="text-xs font-semibold text-slate-500 mb-3 pb-1.5 border-b border-slate-100">
                          {t('assets')}
                        </h4>
                        <div className="space-y-2 text-sm">
                          <div className="flex justify-between gap-2">
                            <span className="text-slate-600">
                              QQQ ({state.shares.QQQ.toFixed(1)} {t('shares')})
                            </span>
                            <span className="font-mono font-medium text-slate-900 tabular-nums">
                              {fmt(row.qqqVal)}
                            </span>
                          </div>
                          <div className="flex justify-between gap-2">
                            <span className="text-slate-600">
                              QLD ({state.shares.QLD.toFixed(1)} {t('shares')})
                            </span>
                            <span className="font-mono font-medium text-slate-900 tabular-nums">
                              {fmt(row.qldVal)}
                            </span>
                          </div>
                          <div className="flex justify-between gap-2">
                            <span className="text-slate-600">{t('cash')}</span>
                            <span className="font-mono font-medium text-emerald-700 tabular-nums">
                              {fmt(state.cashBalance)}
                            </span>
                          </div>
                          <div className="flex justify-between gap-2 pt-2.5 border-t border-slate-100 font-semibold text-slate-900">
                            <span>{t('totalAssets')}</span>
                            <span className="font-mono tabular-nums">{fmt(row.totalAssets)}</span>
                          </div>
                        </div>
                      </div>

                      {/* Liabilities & Equity */}
                      <div className="p-4 flex flex-col justify-between gap-4">
                        <div>
                          <h4 className="text-xs font-semibold text-slate-500 mb-3 pb-1.5 border-b border-slate-100">
                            {t('liabilities')}
                          </h4>
                          <div className="space-y-2 text-sm">
                            <div className="flex justify-between gap-2">
                              <span className="text-slate-600">{t('loanPrincipal')}</span>
                              <span className="font-mono font-medium text-slate-900 tabular-nums">
                                {fmt(row.principalDebt)}
                              </span>
                            </div>
                            {row.accruedInterest > 0 && (
                              <div className="flex justify-between gap-2">
                                <span className="text-slate-600">{t('accruedInterest')}</span>
                                <span className="font-mono font-medium text-amber-700 tabular-nums">
                                  {fmt(row.accruedInterest)}
                                </span>
                              </div>
                            )}
                            <div className="flex justify-between gap-2 pt-2.5 border-t border-slate-100 font-semibold text-slate-900">
                              <span>{t('totalDebt')}</span>
                              <span className="font-mono font-medium text-red-600 tabular-nums">
                                {fmt(row.totalLiabilities)}
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="flex justify-between items-baseline px-3.5 py-2.5 bg-blue-50/70 rounded-xl border border-blue-100">
                          <span className="text-xs font-semibold text-blue-900">{t('equity')}</span>
                          <span className="font-mono font-bold text-blue-900 text-base sm:text-lg tabular-nums">
                            {fmt(row.equity)}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          )}

          {activeTab === 'JOURNAL' && (
            <div className="bg-white rounded-xl shadow-subtle border border-slate-200/85 overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left border-collapse">
                  <thead className="bg-slate-50/90 text-xs text-slate-600 font-semibold border-b border-slate-200/80 sticky top-0 z-10">
                    <tr>
                      <th className="px-4 py-3 whitespace-nowrap w-32">{t('date')}</th>
                      <th className="px-4 py-3 text-right whitespace-nowrap w-32">{t('cash')}</th>
                      <th className="px-4 py-3 text-right whitespace-nowrap w-32">
                        {t('totalDebt')}
                      </th>
                      <th className="px-4 py-3 min-w-[260px]">{t('event')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {result.history.map((state, idx) => {
                      const totalDebt = state.debtBalance + state.accruedInterest
                      return (
                        <tr
                          key={idx}
                          className="hover:bg-slate-50/70 transition-colors duration-150"
                        >
                          <td className="px-4 py-3 font-mono text-xs text-slate-600 align-top whitespace-nowrap tabular-nums">
                            {state.date}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs text-emerald-700 align-top whitespace-nowrap tabular-nums">
                            {fmt(state.cashBalance)}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs text-red-600 align-top whitespace-nowrap tabular-nums">
                            {totalDebt > 0 ? fmt(totalDebt) : '-'}
                          </td>
                          <td className="px-4 py-3 align-top">
                            <div className="space-y-1.5">
                              {state.events && state.events.length > 0 ? (
                                state.events.map((evt, eIdx) => (
                                  <div key={eIdx} className="flex items-start gap-2 text-xs">
                                    {evt.type === 'TRADE' && (
                                      <span className="bg-slate-100 text-slate-700 px-1.5 py-0.5 rounded font-mono font-semibold text-[10px] min-w-[44px] text-center flex-shrink-0">
                                        TRADE
                                      </span>
                                    )}
                                    {evt.type === 'INTEREST_INC' && (
                                      <span className="bg-emerald-50 text-emerald-700 px-1.5 py-0.5 rounded font-mono font-semibold text-[10px] min-w-[44px] text-center flex-shrink-0">
                                        YIELD
                                      </span>
                                    )}
                                    {evt.type === 'INTEREST_EXP' && (
                                      <span className="bg-amber-50 text-amber-800 px-1.5 py-0.5 rounded font-mono font-semibold text-[10px] min-w-[44px] text-center flex-shrink-0">
                                        INT
                                      </span>
                                    )}
                                    {evt.type === 'DEBT_INC' && (
                                      <span className="bg-red-50 text-red-700 px-1.5 py-0.5 rounded font-mono font-semibold text-[10px] min-w-[44px] text-center flex-shrink-0">
                                        DEBT
                                      </span>
                                    )}
                                    {evt.type === 'DEPOSIT' && (
                                      <span className="bg-blue-50 text-blue-700 px-1.5 py-0.5 rounded font-mono font-semibold text-[10px] min-w-[44px] text-center flex-shrink-0">
                                        DEP
                                      </span>
                                    )}
                                    {evt.type === 'WITHDRAW' && (
                                      <span className="bg-violet-50 text-violet-700 px-1.5 py-0.5 rounded font-mono font-semibold text-[10px] min-w-[44px] text-center flex-shrink-0">
                                        W/D
                                      </span>
                                    )}
                                    {evt.type === 'INFO' && (
                                      <span className="bg-red-600 text-white px-1.5 py-0.5 rounded font-mono font-semibold text-[10px] min-w-[44px] text-center flex-shrink-0">
                                        ALERT
                                      </span>
                                    )}

                                    <span className="text-slate-700 leading-relaxed">
                                      {evt.description}
                                      {evt.amount !== undefined && Math.abs(evt.amount) > 0.01 && (
                                        <span
                                          className={`font-mono ml-1.5 font-semibold tabular-nums ${
                                            evt.amount > 0 ? 'text-emerald-700' : 'text-red-600'
                                          }`}
                                        >
                                          {evt.amount > 0 ? '+' : ''}
                                          {fmtDec(evt.amount)}
                                        </span>
                                      )}
                                    </span>
                                  </div>
                                ))
                              ) : (
                                <span className="text-slate-400 text-xs">-</span>
                              )}
                            </div>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
