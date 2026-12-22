import React from 'react'
import { SimulationResult } from '../types'
import { AlertTriangle, ShieldCheck } from 'lucide-react'
import { useTranslation } from '../services/i18n'
import {
  getBankruptcyDescKey,
  getBankruptcyReasonLabelKey,
  getNavWipeoutDate,
  hasSurvivingNavWipeout,
} from '../services/solvencyBanner'

interface SolvencyBannerProps {
  results: SimulationResult[]
}

export const SolvencyBanner: React.FC<SolvencyBannerProps> = ({ results }) => {
  const { t } = useTranslation()

  const nonBenchmarkResults = results.filter(
    (r) => !r.strategyName.toLowerCase().includes('benchmark'),
  )
  const evaluated = nonBenchmarkResults.length > 0 ? nonBenchmarkResults : results
  const bankruptStrategies = results.filter((r) => r.isBankrupt)
  const survivedCount = evaluated.filter((r) => !r.isBankrupt).length
  const totalCount = evaluated.length
  const hasBankruptcy = bankruptStrategies.length > 0
  const wipedOutStrategies = results.filter(hasSurvivingNavWipeout)

  const worstDrawdown = Math.max(...evaluated.map((r) => r.metrics.maxDrawdown))
  const longestRecovery = Math.max(...evaluated.map((r) => r.metrics.maxRecoveryMonths))
  const leveraged = results.filter((r) => r.isLeveraged)
  const hasLeverage = leveraged.length > 0

  const peakLtv = hasLeverage
    ? Math.max(...leveraged.flatMap((r) => r.history.map((h) => h.ltv)))
    : 0
  const peakBeta = Math.max(...evaluated.flatMap((r) => r.history.map((h) => h.beta)))

  const wipedOutPills = (
    <div className="flex flex-wrap gap-2 mt-3">
      {wipedOutStrategies.map((s) => (
        <span
          key={s.strategyName}
          className="inline-flex items-center gap-1.5 bg-white border border-amber-300 text-amber-900 px-2.5 py-1 rounded-lg text-xs font-semibold font-mono tabular-nums"
        >
          <span
            className="w-2 h-2 rounded-full flex-shrink-0"
            style={{ backgroundColor: s.color }}
          />
          {s.strategyName} ({getNavWipeoutDate(s)} · {t('statusNavWipedOut')})
        </span>
      ))}
    </div>
  )

  if (hasBankruptcy) {
    return (
      <section
        data-testid="solvency-banner"
        className="bg-red-50/90 border border-red-200/90 border-l-4 border-l-red-600 rounded-2xl p-4 sm:p-5 shadow-card animate-surface-in"
      >
        <div className="flex flex-col xl:flex-row xl:items-start justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-red-100 text-red-700 flex items-center justify-center flex-shrink-0 mt-0.5">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <h3 className="text-red-950 font-bold text-base">{t('bankruptcyAlert')}</h3>
                <span className="text-xs font-mono font-semibold text-red-700 tabular-nums">
                  {survivedCount}/{totalCount} {t('solvencySurvivedCount')} /{' '}
                  {bankruptStrategies.length} {t('solvencyLiquidatedCount')}
                </span>
              </div>
              <p className="text-red-900/90 text-xs sm:text-sm mt-1 leading-relaxed">
                {t(getBankruptcyDescKey(bankruptStrategies))}
              </p>
              <div className="flex flex-wrap gap-2 mt-3">
                {bankruptStrategies.map((s) => {
                  const reasonKey = getBankruptcyReasonLabelKey(s.bankruptcyReason)
                  return (
                    <span
                      key={s.strategyName}
                      className="inline-flex items-center gap-1.5 bg-white border border-red-200 text-red-800 px-2.5 py-1 rounded-lg text-xs font-semibold font-mono tabular-nums"
                    >
                      <span
                        className="w-2 h-2 rounded-full flex-shrink-0"
                        style={{ backgroundColor: s.color }}
                      />
                      {s.strategyName} ({s.bankruptcyDate}
                      {reasonKey ? ` · ${t(reasonKey)}` : ''})
                    </span>
                  )
                })}
              </div>
              {wipedOutStrategies.length > 0 && (
                <div
                  data-testid="solvency-wipeout-notice"
                  className="mt-4 bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-3"
                >
                  <p className="text-amber-900 text-xs sm:text-sm leading-relaxed">
                    {t('solvencyWipeoutSubNotice')}
                  </p>
                  {wipedOutPills}
                </div>
              )}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3 sm:gap-5 pt-3.5 xl:pt-0 border-t xl:border-t-0 xl:border-l border-red-200/80 xl:pl-6 flex-shrink-0">
            <div className="flex flex-col justify-between">
              <div className="text-xs text-red-800/80 leading-snug">
                {t('worstDrawdownAcrossAll')}
              </div>
              <div className="text-base sm:text-lg font-bold font-mono text-red-700 tabular-nums mt-1">
                -{worstDrawdown.toFixed(1)}%
              </div>
            </div>
            <div className="flex flex-col justify-between">
              <div className="text-xs text-red-800/80 leading-snug">{t('longestUnderwater')}</div>
              <div className="text-base sm:text-lg font-bold font-mono text-red-950 tabular-nums mt-1">
                {longestRecovery} {t('recoveryMonths')}
              </div>
            </div>
            <div className="flex flex-col justify-between">
              <div className="text-xs text-red-800/80 leading-snug">
                {hasLeverage ? t('peakLtvObserved') : t('peakBetaObserved')}
              </div>
              <div className="text-base sm:text-lg font-bold font-mono text-red-950 tabular-nums mt-1">
                {hasLeverage ? `${peakLtv.toFixed(1)}%` : `${peakBeta.toFixed(2)}x`}
              </div>
            </div>
          </div>
        </div>
      </section>
    )
  }

  const hasWipeout = wipedOutStrategies.length > 0

  return (
    <section
      data-testid="solvency-banner"
      className={`border border-l-4 rounded-2xl p-4 sm:p-5 shadow-card ${
        hasWipeout
          ? 'bg-amber-50/80 border-amber-200/90 border-l-amber-500'
          : 'bg-white border-slate-200/85 border-l-emerald-600'
      }`}
    >
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div className="flex items-start gap-3 min-w-0">
          <div
            className={`w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 mt-0.5 ${
              hasWipeout ? 'bg-amber-100 text-amber-700' : 'bg-emerald-50 text-emerald-700'
            }`}
          >
            {hasWipeout ? (
              <AlertTriangle className="w-5 h-5" />
            ) : (
              <ShieldCheck className="w-5 h-5" />
            )}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
              <h3 className="text-slate-900 font-bold text-base">
                {hasWipeout ? t('solvencyWipeoutAlert') : t('solvencyTitle')}
              </h3>
              <span
                className={`text-xs font-mono font-semibold tabular-nums ${
                  hasWipeout ? 'text-amber-800' : 'text-emerald-700'
                }`}
              >
                {survivedCount}/{totalCount} {t('solvencySurvivedCount')} / 0{' '}
                {t('solvencyLiquidatedCount')}
              </span>
            </div>
            <p className="text-slate-600 text-xs sm:text-sm mt-1 leading-relaxed">
              {hasWipeout ? t('solvencyWipeoutDesc') : t('solvencyAllSurvived')}
            </p>
            {hasWipeout && wipedOutPills}
          </div>
        </div>

        <div className="grid grid-cols-3 gap-3 sm:gap-5 pt-3.5 xl:pt-0 border-t xl:border-t-0 xl:border-l border-slate-200/80 xl:pl-6 flex-shrink-0">
          <div className="flex flex-col justify-between">
            <div className="text-xs text-slate-500 leading-snug">{t('worstDrawdownAcrossAll')}</div>
            <div className="text-base sm:text-lg font-bold font-mono text-red-600 tabular-nums mt-1">
              -{worstDrawdown.toFixed(1)}%
            </div>
          </div>
          <div className="flex flex-col justify-between">
            <div className="text-xs text-slate-500 leading-snug">{t('longestUnderwater')}</div>
            <div className="text-base sm:text-lg font-bold font-mono text-slate-900 tabular-nums mt-1">
              {longestRecovery} {t('recoveryMonths')}
            </div>
          </div>
          <div className="flex flex-col justify-between">
            <div className="text-xs text-slate-500 leading-snug">
              {hasLeverage ? t('peakLtvObserved') : t('peakBetaObserved')}
            </div>
            <div
              className={`text-base sm:text-lg font-bold font-mono tabular-nums mt-1 ${
                hasLeverage && peakLtv > 60 ? 'text-amber-700' : 'text-slate-900'
              }`}
            >
              {hasLeverage ? `${peakLtv.toFixed(1)}%` : `${peakBeta.toFixed(2)}x`}
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
