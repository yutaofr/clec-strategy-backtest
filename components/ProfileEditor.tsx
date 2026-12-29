import React from 'react'
import { AssetConfig, Profile, StrategyType } from '../types'
import {
  ArrowLeft,
  Check,
  DollarSign,
  Percent,
  TrendingUp,
  Wallet,
  Landmark,
  Info,
  AlertOctagon,
} from 'lucide-react'
import { useTranslation } from '../services/i18n'
import { trackEvent } from '../services/analytics'

interface ProfileEditorProps {
  profile: Profile
  profileColors: string[]
  strategyOptions: { value: StrategyType; label: string }[]
  onUpdateProfile: (id: string, updates: Partial<Profile> | Partial<AssetConfig>) => void
  onUpdateLeverage: (id: string, updates: Partial<AssetConfig['leverage']>) => void
  onBack: () => void
  onDone: () => void
}

const INPUT_CLASS =
  'w-full h-10 lg:h-9 px-3 bg-white border border-slate-200/90 rounded-lg text-base lg:text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 outline-none transition-[border-color,box-shadow] duration-150 tabular-nums'

const LABEL_CLASS = 'block text-xs font-medium text-slate-600 mb-1.5'

const toNonNegative = (input: string): number => Math.max(0, Number(input))

export const ProfileEditor: React.FC<ProfileEditorProps> = ({
  profile,
  profileColors,
  strategyOptions,
  onUpdateProfile,
  onUpdateLeverage,
  onBack,
  onDone,
}) => {
  const { t } = useTranslation()

  const cashWeight = Math.max(0, 100 - profile.config.qqqWeight - profile.config.qldWeight)
  const contribCashWeight = Math.max(
    0,
    100 - profile.config.contributionQqqWeight - profile.config.contributionQldWeight,
  )

  const currentMaxLtv = profile.config.leverage?.maxLtv ?? 100
  const maintenanceRatio = currentMaxLtv > 0 ? (100 / currentMaxLtv) * 100 : 0

  const getRiskLevel = (ltv: number) => {
    if (ltv <= 60) return { label: t('riskSafe'), color: 'text-emerald-700', icon: Check }
    if (ltv <= 70) return { label: t('riskModerate'), color: 'text-blue-700', icon: Info }
    if (ltv <= 85)
      return { label: t('riskAggressive'), color: 'text-amber-700', icon: AlertOctagon }
    return { label: t('riskCritical'), color: 'text-red-700', icon: AlertOctagon }
  }

  const riskInfo = getRiskLevel(currentMaxLtv)
  const RiskIcon = riskInfo.icon

  return (
    <div className="flex flex-col h-full min-h-0 animate-surface-in">
      {/* Sticky Edit Header */}
      <div className="flex-shrink-0 flex items-center justify-between px-4 py-3 border-b border-slate-200/80 bg-white">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onBack}
            aria-label={t('close')}
            className="p-1.5 -ml-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors duration-150"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <h2 className="text-sm font-bold text-slate-900 truncate">{t('editProfile')}</h2>
        </div>
        <span
          className="w-3 h-3 rounded-full ring-2 ring-slate-100 flex-shrink-0"
          style={{ backgroundColor: profile.color }}
        />
      </div>

      {/* Scrollable Form Body */}
      <div className="flex-1 overflow-y-auto overscroll-contain custom-scrollbar px-4 py-4 space-y-5">
        {/* Identity & Strategy */}
        <section className="bg-white rounded-xl border border-slate-200/85 p-3.5 shadow-subtle space-y-3.5">
          <div>
            <label htmlFor="profile-name-input" className={LABEL_CLASS}>
              {t('profileName')}
            </label>
            <input
              id="profile-name-input"
              type="text"
              value={profile.name}
              onChange={(e) => onUpdateProfile(profile.id, { name: e.target.value })}
              className={`${INPUT_CLASS} font-medium`}
            />
          </div>

          <div>
            <span className={LABEL_CLASS}>{t('chartColor')}</span>
            <div className="flex gap-2 flex-wrap">
              {profileColors.map((c) => {
                const isSelected = profile.color === c
                return (
                  <button
                    key={c}
                    type="button"
                    aria-label={c}
                    aria-pressed={isSelected}
                    onClick={() => onUpdateProfile(profile.id, { color: c })}
                    className={`w-6 h-6 rounded-full transition-transform duration-150 hover:scale-110 ${
                      isSelected ? 'ring-2 ring-slate-900 ring-offset-2 scale-105' : ''
                    }`}
                    style={{ backgroundColor: c }}
                  />
                )
              })}
            </div>
          </div>

          <div>
            <label htmlFor="strategy-select" className={LABEL_CLASS}>
              {t('strategy')}
            </label>
            <select
              id="strategy-select"
              value={profile.strategyType}
              onChange={(e) => {
                const nextStrategy = e.target.value as StrategyType
                if (nextStrategy !== profile.strategyType) {
                  trackEvent('strategy_changed', {
                    fromStrategy: profile.strategyType,
                    toStrategy: nextStrategy,
                  })
                }
                onUpdateProfile(profile.id, { strategyType: nextStrategy })
              }}
              className={INPUT_CLASS}
            >
              {strategyOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {(profile.strategyType === 'FLEXIBLE_1' || profile.strategyType === 'FLEXIBLE_2') && (
            <div className="pt-3 border-t border-slate-100 space-y-2.5">
              <div className="text-xs font-semibold text-slate-700">{t('spending_buffer')}</div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className={LABEL_CLASS}>{t('config_expenseAmount')}</label>
                  <div className="relative">
                    <DollarSign className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400" />
                    <input
                      type="number"
                      inputMode="decimal"
                      min="0"
                      value={profile.config.annualExpenseAmount ?? ''}
                      onChange={(e) => {
                        const val =
                          e.target.value === '' ? undefined : toNonNegative(e.target.value)
                        onUpdateProfile(profile.id, { annualExpenseAmount: val })
                      }}
                      placeholder="200"
                      className={`${INPUT_CLASS} pl-7`}
                    />
                  </div>
                </div>
                <div>
                  <label className={LABEL_CLASS}>{t('config_coverageYears')}</label>
                  <input
                    type="number"
                    inputMode="numeric"
                    min="0"
                    value={profile.config.cashCoverageYears ?? ''}
                    onChange={(e) => {
                      const val = e.target.value === '' ? undefined : toNonNegative(e.target.value)
                      onUpdateProfile(profile.id, { cashCoverageYears: val })
                    }}
                    placeholder="15"
                    className={INPUT_CLASS}
                  />
                </div>
              </div>
            </div>
          )}
        </section>

        {/* Starting Capital & Target Allocation */}
        <section className="bg-white rounded-xl border border-slate-200/85 p-3.5 shadow-subtle space-y-3.5">
          <div className="grid grid-cols-1 gap-3">
            <div>
              <label
                htmlFor="initial-capital-input"
                className="flex items-center gap-1.5 text-xs font-medium text-slate-600 mb-1.5"
              >
                <DollarSign className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                {t('initialCapital')}
              </label>
              <input
                id="initial-capital-input"
                type="number"
                inputMode="numeric"
                min="0"
                value={profile.config.initialCapital}
                onChange={(e) =>
                  onUpdateProfile(profile.id, { initialCapital: toNonNegative(e.target.value) })
                }
                className={`${INPUT_CLASS} font-mono`}
              />
            </div>

            <div>
              <label
                htmlFor="cash-yield-input"
                className="flex items-center gap-1.5 text-xs font-medium text-slate-600 mb-1.5"
              >
                <Percent className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                {t('cashYield')}
              </label>
              <input
                id="cash-yield-input"
                type="number"
                inputMode="decimal"
                step="0.1"
                min="0"
                value={profile.config.cashYieldAnnual}
                onChange={(e) =>
                  onUpdateProfile(profile.id, { cashYieldAnnual: toNonNegative(e.target.value) })
                }
                className={`${INPUT_CLASS} font-mono`}
              />
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-700">{t('targetAllocation')}</span>
              <span className="text-xs font-mono text-emerald-700 tabular-nums">
                {t('cash')} {cashWeight.toFixed(0)}%
              </span>
            </div>

            <div
              aria-hidden="true"
              className="h-2 w-full rounded-full bg-slate-100 overflow-hidden flex gap-px"
            >
              {profile.config.qqqWeight > 0 && (
                <div
                  className="h-full bg-blue-600 transition-[width] duration-150"
                  style={{ width: `${profile.config.qqqWeight}%` }}
                />
              )}
              {profile.config.qldWeight > 0 && (
                <div
                  className="h-full bg-violet-600 transition-[width] duration-150"
                  style={{ width: `${profile.config.qldWeight}%` }}
                />
              )}
              {cashWeight > 0 && (
                <div
                  className="h-full bg-emerald-500 transition-[width] duration-150"
                  style={{ width: `${cashWeight}%` }}
                />
              )}
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1.5">
                <span className="text-slate-600 font-medium">QQQ</span>
                <span className="font-mono font-semibold text-blue-700 tabular-nums">
                  {profile.config.qqqWeight}%
                </span>
              </div>
              <input
                type="range"
                min="0"
                max="100"
                aria-label={`${t('targetAllocation')} QQQ`}
                value={profile.config.qqqWeight}
                onChange={(e) => {
                  const val = Number(e.target.value)
                  const updates: Partial<AssetConfig> = { qqqWeight: val }
                  if (val + profile.config.qldWeight > 100)
                    updates.qldWeight = Math.max(0, 100 - val)
                  onUpdateProfile(profile.id, updates)
                }}
                style={{ '--slider-accent': '#2563EB' } as React.CSSProperties}
                className="w-full quant-slider"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1.5">
                <span className="text-slate-600 font-medium">QLD (2x)</span>
                <span className="font-mono font-semibold text-violet-700 tabular-nums">
                  {profile.config.qldWeight}%
                </span>
              </div>
              <input
                type="range"
                min="0"
                max="100"
                aria-label={`${t('targetAllocation')} QLD`}
                value={profile.config.qldWeight}
                onChange={(e) => {
                  const val = Number(e.target.value)
                  const updates: Partial<AssetConfig> = { qldWeight: val }
                  if (val + profile.config.qqqWeight > 100)
                    updates.qqqWeight = Math.max(0, 100 - val)
                  onUpdateProfile(profile.id, updates)
                }}
                style={{ '--slider-accent': '#7C3AED' } as React.CSSProperties}
                className="w-full quant-slider"
              />
            </div>
          </div>
        </section>

        {/* Recurring Investment & Contribution Allocation */}
        <section
          role="group"
          aria-labelledby="recurring-inv-heading"
          className="bg-white rounded-xl border border-slate-200/85 p-3.5 shadow-subtle space-y-3"
        >
          <div
            id="recurring-inv-heading"
            className="flex items-center gap-1.5 text-xs font-semibold text-slate-900"
          >
            <TrendingUp className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
            {t('recurringInv')}
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label htmlFor="contribution-amount-input" className={LABEL_CLASS}>
                {t('amount')}
              </label>
              <input
                id="contribution-amount-input"
                type="number"
                inputMode="numeric"
                min="0"
                placeholder="0"
                value={profile.config.contributionAmount || ''}
                onChange={(e) =>
                  onUpdateProfile(profile.id, {
                    contributionAmount: toNonNegative(e.target.value),
                  })
                }
                className={`${INPUT_CLASS} font-mono`}
              />
            </div>
            <div>
              <label htmlFor="contribution-frequency-select" className={LABEL_CLASS}>
                {t('freq')}
              </label>
              <select
                id="contribution-frequency-select"
                value={profile.config.contributionIntervalMonths}
                onChange={(e) =>
                  onUpdateProfile(profile.id, {
                    contributionIntervalMonths: Number(e.target.value),
                  })
                }
                className={INPUT_CLASS}
              >
                <option value={1}>{t('monthly')}</option>
                <option value={3}>{t('quarterly')}</option>
                <option value={12}>{t('yearly')}</option>
              </select>
            </div>
          </div>

          {profile.config.contributionIntervalMonths === 12 && (
            <div>
              <label htmlFor="contribution-month-select" className={LABEL_CLASS}>
                {t('contributionMonth')}
              </label>
              <select
                id="contribution-month-select"
                value={profile.config.yearlyContributionMonth || 12}
                onChange={(e) =>
                  onUpdateProfile(profile.id, { yearlyContributionMonth: Number(e.target.value) })
                }
                className={INPUT_CLASS}
              >
                <option value={1}>{t('month_jan')}</option>
                <option value={2}>{t('month_feb')}</option>
                <option value={3}>{t('month_mar')}</option>
                <option value={4}>{t('month_apr')}</option>
                <option value={5}>{t('month_may')}</option>
                <option value={6}>{t('month_jun')}</option>
                <option value={7}>{t('month_jul')}</option>
                <option value={8}>{t('month_aug')}</option>
                <option value={9}>{t('month_sep')}</option>
                <option value={10}>{t('month_oct')}</option>
                <option value={11}>{t('month_nov')}</option>
                <option value={12}>{t('month_dec')}</option>
              </select>
            </div>
          )}

          <div className="pt-3 border-t border-slate-100 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-700">
                {t('contributionAllocation')}
              </span>
              <span className="text-xs font-mono text-emerald-700 tabular-nums">
                {t('dcaCash')} {contribCashWeight.toFixed(0)}%
              </span>
            </div>

            <div
              aria-hidden="true"
              className="h-2 w-full rounded-full bg-slate-100 overflow-hidden flex gap-px"
            >
              {profile.config.contributionQqqWeight > 0 && (
                <div
                  className="h-full bg-blue-600 transition-[width] duration-150"
                  style={{ width: `${profile.config.contributionQqqWeight}%` }}
                />
              )}
              {profile.config.contributionQldWeight > 0 && (
                <div
                  className="h-full bg-violet-600 transition-[width] duration-150"
                  style={{ width: `${profile.config.contributionQldWeight}%` }}
                />
              )}
              {contribCashWeight > 0 && (
                <div
                  className="h-full bg-emerald-500 transition-[width] duration-150"
                  style={{ width: `${contribCashWeight}%` }}
                />
              )}
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1.5">
                <span className="text-slate-600 font-medium">QQQ</span>
                <span className="font-mono font-semibold text-blue-700 tabular-nums">
                  {profile.config.contributionQqqWeight}%
                </span>
              </div>
              <input
                type="range"
                min="0"
                max="100"
                aria-label={`${t('contributionAllocation')} QQQ`}
                value={profile.config.contributionQqqWeight}
                onChange={(e) => {
                  const val = Number(e.target.value)
                  const updates: Partial<AssetConfig> = { contributionQqqWeight: val }
                  if (val + profile.config.contributionQldWeight > 100)
                    updates.contributionQldWeight = Math.max(0, 100 - val)
                  onUpdateProfile(profile.id, updates)
                }}
                style={{ '--slider-accent': '#2563EB' } as React.CSSProperties}
                className="w-full quant-slider"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1.5">
                <span className="text-slate-600 font-medium">QLD (2x)</span>
                <span className="font-mono font-semibold text-violet-700 tabular-nums">
                  {profile.config.contributionQldWeight}%
                </span>
              </div>
              <input
                type="range"
                min="0"
                max="100"
                aria-label={`${t('contributionAllocation')} QLD`}
                value={profile.config.contributionQldWeight}
                onChange={(e) => {
                  const val = Number(e.target.value)
                  const updates: Partial<AssetConfig> = { contributionQldWeight: val }
                  if (val + profile.config.contributionQqqWeight > 100)
                    updates.contributionQqqWeight = Math.max(0, 100 - val)
                  onUpdateProfile(profile.id, updates)
                }}
                style={{ '--slider-accent': '#7C3AED' } as React.CSSProperties}
                className="w-full quant-slider"
              />
            </div>
          </div>
        </section>

        {/* Withdrawals */}
        <section
          role="group"
          aria-labelledby="withdrawals-heading"
          className="bg-white rounded-xl border border-slate-200/85 p-3.5 shadow-subtle space-y-3"
        >
          <div
            id="withdrawals-heading"
            className="flex items-center gap-1.5 text-xs font-semibold text-slate-900"
          >
            <Wallet className="w-3.5 h-3.5 text-amber-600" aria-hidden="true" />
            {t('withdrawals')}
          </div>

          <div className="space-y-2">
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="withdrawal-amount-input" className={LABEL_CLASS}>
                  {t('amount')}
                </label>
                <input
                  id="withdrawal-amount-input"
                  type="number"
                  inputMode="numeric"
                  min="0"
                  placeholder="0"
                  value={profile.config.withdrawalAmount || ''}
                  onChange={(e) =>
                    onUpdateProfile(profile.id, {
                      withdrawalAmount: toNonNegative(e.target.value),
                    })
                  }
                  className={`${INPUT_CLASS} font-mono`}
                />
              </div>
              <div>
                <label htmlFor="withdrawal-frequency-select" className={LABEL_CLASS}>
                  {t('freq')}
                </label>
                <select
                  id="withdrawal-frequency-select"
                  value={profile.config.withdrawalIntervalMonths ?? 1}
                  onChange={(e) =>
                    onUpdateProfile(profile.id, {
                      withdrawalIntervalMonths: Number(e.target.value),
                    })
                  }
                  className={INPUT_CLASS}
                >
                  <option value={1}>{t('monthly')}</option>
                  <option value={12}>{t('yearly')}</option>
                </select>
              </div>
            </div>

            <p className="text-xs text-slate-500 leading-relaxed">
              {profile.config.withdrawalIntervalMonths === 12 && (
                <span className="block">{t('withdrawalYearlyHint')}</span>
              )}
              <span className="block">{t('withdrawalHint')}</span>
            </p>
          </div>
        </section>

        {/* Asset Pledge / Leverage (First checkbox in Edit View for E2E contract) */}
        <section
          className={`rounded-xl border p-3.5 space-y-4 transition-colors duration-150 ${
            profile.config.leverage?.enabled
              ? 'bg-amber-50/50 border-amber-200/90'
              : 'bg-white border-slate-200/85 shadow-subtle'
          }`}
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
              <Landmark className="w-4 h-4 text-amber-700" />
              <span>{t('stockPledge')}</span>
            </div>
            <label className="relative inline-flex items-center cursor-pointer py-2 -my-2">
              <input
                type="checkbox"
                checked={profile.config.leverage?.enabled || false}
                onChange={(e) => {
                  const enabled = e.target.checked
                  trackEvent('leverage_toggled', { enabled })
                  onUpdateLeverage(profile.id, { enabled })
                }}
                className="sr-only peer"
              />
              <div className="w-9 h-5 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-1/2 after:-translate-y-1/2 after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-transform peer-checked:bg-amber-600" />
            </label>
          </div>

          {profile.config.leverage?.enabled && (
            <div className="space-y-3.5 animate-surface-in">
              <div>
                <label className={LABEL_CLASS}>{t('loanRate')}</label>
                <input
                  type="number"
                  inputMode="decimal"
                  step="0.1"
                  min="0"
                  value={profile.config.leverage.interestRate}
                  onChange={(e) =>
                    onUpdateLeverage(profile.id, { interestRate: toNonNegative(e.target.value) })
                  }
                  className={`${INPUT_CLASS} font-mono`}
                />
              </div>

              <div className="bg-white p-3 rounded-xl border border-amber-200/80 space-y-2">
                <div className="flex justify-between items-center gap-2">
                  <label
                    className="text-xs font-medium text-slate-700 flex items-center gap-1"
                    title="If Debt > This % of Collateral, liquidation occurs"
                  >
                    <span>{t('maxLtv')}</span>
                    <Info className="w-3.5 h-3.5 text-slate-400" />
                  </label>
                  <span
                    className={`text-xs font-semibold flex items-center gap-1 ${riskInfo.color}`}
                  >
                    <RiskIcon className="w-3.5 h-3.5" />
                    {riskInfo.label}
                  </span>
                </div>

                <div className="flex gap-3 items-center">
                  <input
                    type="number"
                    inputMode="numeric"
                    step="1"
                    min="1"
                    max="100"
                    value={profile.config.leverage.maxLtv}
                    onChange={(e) =>
                      onUpdateLeverage(profile.id, { maxLtv: Number(e.target.value) })
                    }
                    className="w-20 h-10 px-2 border border-slate-200 rounded-lg outline-none text-base font-mono text-center font-semibold text-slate-900 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 tabular-nums"
                  />
                  <div className="flex-1 flex flex-col justify-center pl-3 border-l border-slate-100">
                    <span className="text-xs text-slate-500">{t('maintMargin')}</span>
                    <span className="text-lg font-bold text-slate-900 font-mono tabular-nums leading-tight">
                      {maintenanceRatio.toFixed(0)}%
                    </span>
                  </div>
                </div>
                <p className="text-xs text-slate-500 leading-relaxed">{t('ltvNote')}</p>
              </div>

              <div>
                <span className={LABEL_CLASS}>{t('ltvBasis')}</span>
                <div className="flex bg-white rounded-lg border border-amber-200/80 p-1 gap-1">
                  <button
                    type="button"
                    className={`flex-1 py-1.5 text-xs font-semibold rounded-md transition-colors duration-150 ${
                      profile.config.leverage.ltvBasis === 'TOTAL_ASSETS'
                        ? 'bg-amber-100 text-amber-900'
                        : 'text-slate-600 hover:bg-slate-50'
                    }`}
                    onClick={() => onUpdateLeverage(profile.id, { ltvBasis: 'TOTAL_ASSETS' })}
                  >
                    {t('ltvTotalAssets')}
                  </button>
                  <button
                    type="button"
                    className={`flex-1 py-1.5 text-xs font-semibold rounded-md transition-colors duration-150 ${
                      profile.config.leverage.ltvBasis === 'COLLATERAL'
                        ? 'bg-amber-100 text-amber-900'
                        : 'text-slate-600 hover:bg-slate-50'
                    }`}
                    onClick={() => onUpdateLeverage(profile.id, { ltvBasis: 'COLLATERAL' })}
                  >
                    {t('ltvCollateral')}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className={LABEL_CLASS}>{t('pledgeRatioQQQ')}</label>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="0.05"
                    min="0"
                    max="1"
                    value={profile.config.leverage.qqqPledgeRatio ?? 0.7}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                      onUpdateLeverage(profile.id, { qqqPledgeRatio: Number(e.target.value) })
                    }
                    className={`${INPUT_CLASS} font-mono`}
                  />
                </div>
                <div>
                  <label className={LABEL_CLASS}>{t('pledgeRatioCash')}</label>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    min="0"
                    max="1"
                    value={profile.config.leverage.cashPledgeRatio ?? 0.95}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                      onUpdateLeverage(profile.id, { cashPledgeRatio: Number(e.target.value) })
                    }
                    className={`${INPUT_CLASS} font-mono`}
                  />
                </div>
                <div className="col-span-2">
                  <label className={LABEL_CLASS}>{t('pledgeRatioQLD')}</label>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="0.05"
                    min="0"
                    max="1"
                    value={profile.config.leverage.qldPledgeRatio ?? 0.0}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                      onUpdateLeverage(profile.id, { qldPledgeRatio: Number(e.target.value) })
                    }
                    className={`${INPUT_CLASS} font-mono`}
                  />
                </div>
              </div>

              <div>
                <label className={LABEL_CLASS}>{t('interestType')}</label>
                <select
                  value={profile.config.leverage.interestType || 'CAPITALIZED'}
                  onChange={(e: React.ChangeEvent<HTMLSelectElement>) =>
                    onUpdateLeverage(profile.id, {
                      interestType: e.target.value as Profile['config']['leverage']['interestType'],
                    })
                  }
                  className={INPUT_CLASS}
                >
                  <option value="MONTHLY">{t('interestMonthly')}</option>
                  <option value="MATURITY">{t('interestMaturity')}</option>
                  <option value="CAPITALIZED">{t('interestCapitalized')}</option>
                </select>
              </div>

              <div>
                <label className={LABEL_CLASS}>{t('annualCashOut')}</label>
                <div className="flex gap-2">
                  <select
                    value={profile.config.leverage.withdrawType}
                    onChange={(e: React.ChangeEvent<HTMLSelectElement>) =>
                      onUpdateLeverage(profile.id, {
                        withdrawType: e.target
                          .value as Profile['config']['leverage']['withdrawType'],
                      })
                    }
                    className="flex-1 min-w-0 h-10 lg:h-9 bg-white border border-slate-200/90 rounded-lg px-2 text-base lg:text-xs text-slate-800 outline-none focus:border-blue-600"
                  >
                    <option value="PERCENT">{t('percentOfQqq')}</option>
                    <option value="FIXED">{t('fixedAmount')}</option>
                  </select>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="0.1"
                    min="0"
                    value={profile.config.leverage.withdrawValue}
                    onChange={(e) =>
                      onUpdateLeverage(profile.id, { withdrawValue: toNonNegative(e.target.value) })
                    }
                    className="w-24 flex-shrink-0 h-10 lg:h-9 px-3 bg-white border border-slate-200/90 rounded-lg text-base lg:text-sm text-slate-900 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 outline-none transition-[border-color,box-shadow] duration-150 font-mono tabular-nums"
                  />
                </div>

                {profile.config.leverage.withdrawType === 'FIXED' && (
                  <div className="mt-2.5">
                    <label className={LABEL_CLASS}>{t('inflationRate')}</label>
                    <input
                      type="number"
                      inputMode="decimal"
                      step="0.1"
                      min="0"
                      value={profile.config.leverage.inflationRate || 0}
                      onChange={(e) =>
                        onUpdateLeverage(profile.id, {
                          inflationRate: toNonNegative(e.target.value),
                        })
                      }
                      className={`${INPUT_CLASS} font-mono`}
                    />
                  </div>
                )}

                <p className="text-xs text-amber-800/80 mt-2 leading-relaxed">
                  {t('leverageWarning')}
                </p>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Sticky Bottom Save Bar */}
      <div className="flex-shrink-0 px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] border-t border-slate-200/80 bg-white/95 backdrop-blur-sm">
        <button
          type="button"
          onClick={onDone}
          className="w-full h-10 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-sm font-semibold flex items-center justify-center gap-2 shadow-subtle transition-colors duration-150"
        >
          <Check className="w-4 h-4" />
          <span>{t('done')}</span>
        </button>
      </div>
    </div>
  )
}
