import React, { useState } from 'react'
import { AssetConfig, Profile, StrategyType } from '../types'
import { Plus, Trash2, Download, Upload, Calendar, Play } from 'lucide-react'
import { migrateProfiles } from '../services/profileMigration'
import { useTranslation } from '../services/i18n'
import { trackEvent } from '../services/analytics'
import { ProfileCard } from './ProfileCard'
import { ProfileEditor } from './ProfileEditor'

interface ConfigPanelProps {
  profiles: Profile[]
  onProfilesChange: (profiles: Profile[] | ((prev: Profile[]) => Profile[])) => void
  onRun: () => void
  onViewDetails: (profileId: string) => void
  hasResults: boolean
  showBenchmark: boolean
  onShowBenchmarkChange: (val: boolean) => void
  backtestStartMonth: string
  backtestEndMonth: string
  minBacktestMonth: string
  maxBacktestMonth: string
  onBacktestWindowChange: (startMonth: string, endMonth: string) => void
}

// High-contrast institutional palette for distinct chart lines
const PROFILE_COLORS = [
  '#2563eb', // Cobalt
  '#ea580c', // Burnt Orange
  '#059669', // Emerald
  '#7c3aed', // Violet
  '#dc2626', // Crimson
  '#0891b2', // Cyan
  '#db2777', // Magenta
  '#ca8a04', // Ochre
  '#475569', // Slate
  '#4f46e5', // Indigo
]

const DEFAULT_ASSET_CONFIG: AssetConfig = {
  initialCapital: 10000,
  contributionAmount: 500,
  contributionIntervalMonths: 1,
  yearlyContributionMonth: 12,
  withdrawalAmount: 0,
  withdrawalIntervalMonths: 1,
  qqqWeight: 50,
  qldWeight: 40,
  contributionQqqWeight: 100,
  contributionQldWeight: 0,
  cashYieldAnnual: 2.0,
  leverage: {
    enabled: false,
    interestRate: 5.0,
    qqqPledgeRatio: 0.7,
    qldPledgeRatio: 0.0,
    cashPledgeRatio: 0.95,
    maxLtv: 100.0,
    withdrawType: 'PERCENT',
    withdrawValue: 2.0,
    inflationRate: 0.0,
    interestType: 'CAPITALIZED',
    ltvBasis: 'TOTAL_ASSETS',
  },
  annualExpenseAmount: 200,
  cashCoverageYears: 15,
}

export const ConfigPanel: React.FC<ConfigPanelProps> = ({
  profiles,
  onProfilesChange,
  onRun,
  onViewDetails,
  hasResults,
  showBenchmark,
  onShowBenchmarkChange,
  backtestStartMonth,
  backtestEndMonth,
  minBacktestMonth,
  maxBacktestMonth,
  onBacktestWindowChange,
}) => {
  const { t } = useTranslation()
  const [editingProfileId, setEditingProfileId] = useState<string | null>(null)
  const [hasChanged, setHasChanged] = useState(false)

  React.useEffect(() => {
    if (editingProfileId) {
      setHasChanged(false)
    }
  }, [editingProfileId])

  const STRATEGY_OPTIONS: { value: StrategyType; label: string }[] = [
    { value: 'NO_REBALANCE', label: t('strat_noRebalance') },
    { value: 'REBALANCE', label: t('strat_rebalance') },
    { value: 'SMART', label: t('strat_smart') },
    { value: 'FLEXIBLE_1', label: t('strat_flex1') },
    { value: 'FLEXIBLE_2', label: t('strat_flex2') },
  ]

  const getStrategyLabel = (type: string) => {
    if (type === 'LUMP_SUM' || type === 'DCA') {
      return t('strat_noRebalance')
    }
    return STRATEGY_OPTIONS.find((o) => o.value === type)?.label || type
  }

  const handleAddProfile = () => {
    const newId = Math.random().toString(36).substr(2, 9)
    const nextColor = PROFILE_COLORS[profiles.length % PROFILE_COLORS.length]

    const newProfile: Profile = {
      id: newId,
      name: `${t('profiles')} ${profiles.length + 1}`,
      color: nextColor,
      strategyType: 'NO_REBALANCE',
      config: JSON.parse(JSON.stringify(DEFAULT_ASSET_CONFIG)),
    }

    onProfilesChange([...profiles, newProfile])
    trackEvent('profile_added', { profileCount: profiles.length + 1 })
    setEditingProfileId(newId)
  }

  const handleDeleteProfile = (e: React.MouseEvent, id: string) => {
    e.stopPropagation()
    if (profiles.length <= 1) return
    onProfilesChange(profiles.filter((p) => p.id !== id))
    if (editingProfileId === id) setEditingProfileId(null)
  }

  const handleCopyProfile = (e: React.MouseEvent, profile: Profile) => {
    e.stopPropagation()
    const newId = Math.random().toString(36).substr(2, 9)
    const nextColor = PROFILE_COLORS[profiles.length % PROFILE_COLORS.length]

    const newProfile: Profile = {
      ...profile,
      id: newId,
      name: `${t('copyPrefix')}${profile.name}`,
      color: nextColor,
      config: JSON.parse(JSON.stringify(profile.config)),
    }

    onProfilesChange([...profiles, newProfile])
    trackEvent('profile_copied', { profileCount: profiles.length + 1 })
    setEditingProfileId(newId)
  }

  const handleAutoGenerate = (baseProfile: Profile) => {
    const baseConfig = baseProfile.config

    const candidates = [
      { q: 10, l: 0, c: 0, name: 'Full QQQ' },
      { q: 9, l: 0, c: 1, name: '901' },
      { q: 9, l: 1, c: 0, name: '910' },
      { q: 8, l: 1, c: 1, name: '811' },
      { q: 8, l: 0, c: 2, name: '802' },
      { q: 8, l: 2, c: 0, name: '820' },
      { q: 7, l: 1, c: 2, name: '712' },
      { q: 7, l: 2, c: 1, name: '721' },
      { q: 7, l: 0, c: 3, name: '703' },
      { q: 7, l: 3, c: 0, name: '730' },
      { q: 6, l: 2, c: 2, name: '622' },
      { q: 6, l: 1, c: 3, name: '613' },
      { q: 6, l: 3, c: 1, name: '631' },
      { q: 6, l: 0, c: 4, name: '604' },
      { q: 6, l: 4, c: 0, name: '640' },
      { q: 5, l: 2, c: 3, name: '523' },
      { q: 5, l: 1, c: 4, name: '514' },
      { q: 5, l: 4, c: 1, name: '541' },
      { q: 5, l: 0, c: 5, name: '505' },
      { q: 5, l: 5, c: 0, name: '550' },
      { q: 5, l: 3, c: 2, name: '532' },
      { q: 4, l: 3, c: 3, name: '433' },
      { q: 4, l: 4, c: 2, name: '442' },
      { q: 4, l: 5, c: 1, name: '451' },
      { q: 4, l: 1, c: 5, name: '415' },
      { q: 4, l: 2, c: 4, name: '424' },
      { q: 4, l: 0, c: 6, name: '406' },
      { q: 4, l: 6, c: 0, name: '460' },
    ]

    const strategies: { type: StrategyType; label: string }[] = [
      { type: 'NO_REBALANCE', label: 'Hold' },
      { type: 'REBALANCE', label: 'Reb' },
      { type: 'SMART', label: 'Smart' },
      { type: 'FLEXIBLE_1', label: 'Flex1' },
      { type: 'FLEXIBLE_2', label: 'Flex2' },
    ]

    const generatedProfiles: Profile[] = []

    const COLORS = [
      '#2563eb',
      '#dc2626',
      '#16a34a',
      '#d97706',
      '#9333ea',
      '#0891b2',
      '#be123c',
      '#4d7c0f',
      '#854d0e',
      '#3730a3',
      '#0f766e',
      '#9f1239',
      '#15803d',
      '#a16207',
      '#5b21b6',
      '#0e7490',
      '#be185d',
      '#3f6212',
      '#713f12',
      '#4338ca',
    ]
    let colorIdx = 0
    const getNextColor = () => COLORS[colorIdx++ % COLORS.length]

    const hasDca = baseConfig.contributionAmount > 0
    const dcaList = hasDca ? candidates : [{ q: 0, l: 0, name: '' }]

    for (const init of candidates) {
      for (const dca of dcaList) {
        for (const strat of strategies) {
          const profileName = hasDca
            ? `${init.name}-${dca.name}-${strat.label}`
            : `${init.name}-${strat.label}`

          generatedProfiles.push({
            id: profileName,
            name: profileName,
            color: getNextColor(),
            strategyType: strat.type,
            config: {
              ...baseConfig,
              qqqWeight: init.q * 10,
              qldWeight: init.l * 10,
              contributionQqqWeight: dca.q * 10,
              contributionQldWeight: dca.l * 10,
              annualExpenseAmount: baseConfig.annualExpenseAmount ?? 30000,
              cashCoverageYears: baseConfig.cashCoverageYears ?? 15,
            },
          })
        }
      }
    }

    const totalCount = generatedProfiles.length
    const confirmMsg =
      t('confirmAutoGenerate') || `This will generate ${totalCount} combinations. Continue?`

    if (window.confirm(confirmMsg)) {
      onProfilesChange((prev) => [...prev, ...generatedProfiles])
    }
  }

  const updateProfile = (id: string, updates: Partial<Profile> | Partial<AssetConfig>) => {
    onProfilesChange((prevProfiles) =>
      prevProfiles.map((p) => {
        if (p.id !== id) return p
        const isConfigUpdate = Object.keys(updates).some((k) => k in DEFAULT_ASSET_CONFIG)
        if (isConfigUpdate) {
          return { ...p, config: { ...p.config, ...updates } }
        }
        return { ...p, ...updates }
      }),
    )
    setHasChanged(true)
  }

  const updateLeverage = (id: string, updates: Partial<AssetConfig['leverage']>) => {
    onProfilesChange((prevProfiles) =>
      prevProfiles.map((p) => {
        if (p.id !== id) return p
        return {
          ...p,
          config: {
            ...p.config,
            leverage: { ...p.config.leverage, ...updates },
          },
        }
      }),
    )
    setHasChanged(true)
  }

  const handleExport = () => {
    const data = JSON.stringify(profiles, null, 2)
    const blob = new Blob([data], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `profiles_${new Date().toISOString().split('T')[0]}.json`
    link.click()
    URL.revokeObjectURL(url)
  }

  const handleImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return

    const reader = new FileReader()
    reader.onload = (event) => {
      try {
        const imported = JSON.parse(event.target?.result as string)
        if (Array.isArray(imported)) {
          onProfilesChange(migrateProfiles(imported))
        }
      } catch (err) {
        console.error('Import failed:', err)
        alert('Invalid profiles data')
      }
    }
    reader.readAsText(file)
    e.target.value = ''
  }

  const handleClearAll = () => {
    if (window.confirm(t('confirmClearAll'))) {
      onProfilesChange([])
      setEditingProfileId(null)
    }
  }

  // Edit View
  if (editingProfileId) {
    const profile = profiles.find((p) => p.id === editingProfileId)
    if (!profile) return null

    return (
      <ProfileEditor
        profile={profile}
        profileColors={PROFILE_COLORS}
        strategyOptions={STRATEGY_OPTIONS}
        onUpdateProfile={updateProfile}
        onUpdateLeverage={updateLeverage}
        onBack={() => setEditingProfileId(null)}
        onDone={() => {
          setEditingProfileId(null)
          if (hasChanged) {
            onRun()
          }
        }}
      />
    )
  }

  // List View
  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Scrollable Configuration Area */}
      <div className="flex-1 overflow-y-auto overscroll-contain custom-scrollbar px-4 py-4 space-y-4">
        {/* Backtest Time Window */}
        <section className="p-3.5 bg-white rounded-xl border border-slate-200/85 shadow-subtle space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
              <Calendar className="w-4 h-4 text-blue-700" />
              <span>{t('backtestWindow')}</span>
            </div>
            <span className="text-xs font-mono text-slate-500 tabular-nums">
              {minBacktestMonth} - {maxBacktestMonth}
            </span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
            <div className="min-w-0">
              <label className="block text-xs text-slate-500 font-medium mb-1">
                {t('startMonth')}
              </label>
              <input
                type="month"
                min={minBacktestMonth}
                max={backtestEndMonth}
                value={backtestStartMonth}
                onChange={(e) => onBacktestWindowChange(e.target.value, backtestEndMonth)}
                className="w-full min-w-0 max-w-full h-10 lg:h-9 px-2.5 bg-slate-50/70 border border-slate-200/90 rounded-lg outline-none text-base lg:text-xs font-mono text-slate-900 focus:bg-white focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 transition-[border-color,background-color] duration-150"
              />
            </div>
            <div className="min-w-0">
              <label className="block text-xs text-slate-500 font-medium mb-1">
                {t('endMonth')}
              </label>
              <input
                type="month"
                min={backtestStartMonth}
                max={maxBacktestMonth}
                value={backtestEndMonth}
                onChange={(e) => onBacktestWindowChange(backtestStartMonth, e.target.value)}
                className="w-full min-w-0 max-w-full h-10 lg:h-9 px-2.5 bg-slate-50/70 border border-slate-200/90 rounded-lg outline-none text-base lg:text-xs font-mono text-slate-900 focus:bg-white focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 transition-[border-color,background-color] duration-150"
              />
            </div>
          </div>
        </section>

        {/* Profiles Header */}
        <div className="flex items-center justify-between pt-1">
          <div className="flex items-baseline gap-2">
            <h2 className="text-sm font-semibold text-slate-900">{t('profiles')}</h2>
            <span className="text-xs font-mono text-slate-500 tabular-nums">{profiles.length}</span>
          </div>
          {profiles.length > 0 && (
            <button
              type="button"
              onClick={handleClearAll}
              className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-500 hover:text-red-600 hover:bg-red-50 rounded-md transition-colors duration-150"
              title={t('clearAll')}
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{t('clearAll')}</span>
            </button>
          )}
        </div>

        {/* Profile Cards List */}
        <div className="space-y-3">
          {profiles.map((profile) => (
            <ProfileCard
              key={profile.id}
              profile={profile}
              strategyLabel={getStrategyLabel(profile.strategyType)}
              hasResults={hasResults}
              canDelete={profiles.length > 1}
              onEdit={setEditingProfileId}
              onDelete={handleDeleteProfile}
              onCopy={handleCopyProfile}
              onViewDetails={onViewDetails}
              onAutoGenerate={handleAutoGenerate}
            />
          ))}
        </div>

        {/* Add Profile Button */}
        <button
          type="button"
          onClick={handleAddProfile}
          className="w-full h-10 border border-dashed border-slate-300 rounded-xl text-slate-600 text-xs font-semibold flex items-center justify-center gap-1.5 hover:border-blue-600 hover:text-blue-700 hover:bg-blue-50/40 transition-colors duration-150"
        >
          <Plus className="w-4 h-4" />
          <span>{t('addProfile')}</span>
        </button>

        {/* Import / Export Controls */}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={handleExport}
            className="h-9 px-3 bg-white border border-slate-200/90 rounded-lg text-slate-700 hover:bg-slate-50 hover:border-slate-300 transition-colors duration-150 flex items-center justify-center gap-1.5 text-xs font-medium shadow-subtle"
          >
            <Download className="w-3.5 h-3.5 text-slate-500" />
            <span>{t('exportData')}</span>
          </button>
          <div className="relative">
            <input
              type="file"
              accept=".json"
              onChange={handleImport}
              aria-label={t('importData')}
              className="absolute inset-0 opacity-0 cursor-pointer w-full"
            />
            <div className="w-full h-9 px-3 bg-white border border-slate-200/90 rounded-lg text-slate-700 hover:bg-slate-50 hover:border-slate-300 transition-colors duration-150 flex items-center justify-center gap-1.5 text-xs font-medium shadow-subtle pointer-events-none">
              <Upload className="w-3.5 h-3.5 text-slate-500" />
              <span>{t('importData')}</span>
            </div>
          </div>
        </div>

        {/* Data Context Footnote */}
        <div className="pt-2 pb-2 text-xs text-slate-500 leading-relaxed hidden lg:block">
          <p>{t('appDesc')}</p>
        </div>
      </div>

      {/* Sticky Bottom Execution Dock */}
      <div className="flex-shrink-0 border-t border-slate-200/85 bg-white/95 backdrop-blur-sm px-4 pt-3.5 pb-[calc(0.875rem+env(safe-area-inset-bottom,0px))] space-y-3">
        <label className="flex items-center justify-between gap-3 cursor-pointer select-none min-h-[36px]">
          <span className="text-xs font-medium text-slate-700">{t('showBenchmark')}</span>
          <span className="relative inline-flex items-center flex-shrink-0">
            <input
              type="checkbox"
              checked={showBenchmark}
              onChange={(e) => onShowBenchmarkChange(e.target.checked)}
              className="sr-only peer"
            />
            <span className="w-9 h-5 bg-slate-200 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-transform peer-checked:bg-blue-700" />
          </span>
        </label>

        <button
          type="button"
          onClick={onRun}
          className="w-full h-10 bg-blue-700 hover:bg-blue-800 active:scale-[0.99] text-white text-sm font-semibold rounded-xl shadow-sm transition-[background-color,transform] duration-150 flex items-center justify-center gap-2"
        >
          <Play className="w-4 h-4 fill-current" />
          <span>{t('runComparison')}</span>
        </button>
      </div>
    </div>
  )
}
