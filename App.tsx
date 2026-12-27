import { useState, useEffect, useCallback, useMemo } from 'react'
import { Analytics } from '@vercel/analytics/react'
import { ConfigPanel } from './components/ConfigPanel'
import { ResultsDashboard } from './components/ResultsDashboard'
import { FinancialReportModal } from './components/FinancialReportModal'
import { MonteCarloPanel } from './components/MonteCarloPanel'
import { MARKET_DATA } from './constants'
import { runBacktest } from './services/simulationEngine'
import { getStrategyByType } from './services/strategies'
import { buildBenchmarkProfile, runBenchmarkBacktest } from './services/benchmarks'
import {
  BacktestWindowState,
  filterMarketDataByMonthWindow,
  resolveBacktestWindow,
  toMonthKey,
} from './services/marketDataWindow'
import { AssetConfig, Profile, SimulationResult } from './types'
import {
  SlidersHorizontal,
  X,
  PanelLeftClose,
  PanelLeftOpen,
  Activity,
  ShieldCheck,
  Play,
} from 'lucide-react'
import { LanguageProvider, useTranslation, Language } from './services/i18n'
import { acquireBodyScrollLock } from './services/scrollLock'
import { shouldRenderVercelAnalytics, trackEvent } from './services/analytics'
import { loadSavedProfiles } from './services/profileMigration'
import { ReleaseNotesModal } from './components/ReleaseNotesModal'
import { version } from './package.json'

const DEFAULT_CONFIG_A: AssetConfig = {
  initialCapital: 1000000,
  contributionAmount: 5000,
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
    maxLtv: 100,
    withdrawType: 'PERCENT',
    withdrawValue: 2.0,
    inflationRate: 0.0,
    interestType: 'CAPITALIZED',
    ltvBasis: 'TOTAL_ASSETS',
  },
  annualExpenseAmount: 30000,
  cashCoverageYears: 15,
}

const DEFAULT_CONFIG_B: AssetConfig = {
  initialCapital: 1000000,
  contributionAmount: 5000,
  contributionIntervalMonths: 1,
  yearlyContributionMonth: 12,
  withdrawalAmount: 0,
  withdrawalIntervalMonths: 1,
  qqqWeight: 10,
  qldWeight: 80,
  contributionQqqWeight: 10,
  contributionQldWeight: 80,
  cashYieldAnnual: 2.0,
  leverage: {
    enabled: false,
    interestRate: 5.0,
    qqqPledgeRatio: 0.7,
    qldPledgeRatio: 0.0,
    cashPledgeRatio: 0.95,
    maxLtv: 100,
    withdrawType: 'PERCENT',
    withdrawValue: 2.0,
    inflationRate: 0.0,
    interestType: 'CAPITALIZED',
    ltvBasis: 'TOTAL_ASSETS',
  },
  annualExpenseAmount: 30000,
  cashCoverageYears: 15,
}

const INITIAL_PROFILES: Profile[] = [
  {
    id: '1',
    name: 'Conservative',
    color: '#2563eb',
    strategyType: 'NO_REBALANCE',
    config: DEFAULT_CONFIG_A,
  },
  {
    id: '2',
    name: 'Aggressive',
    color: '#ea580c',
    strategyType: 'SMART',
    config: DEFAULT_CONFIG_B,
  },
]

const MIN_MARKET_MONTH = toMonthKey(MARKET_DATA[0].date)
const MAX_MARKET_MONTH = toMonthKey(MARKET_DATA[MARKET_DATA.length - 1].date)
const BACKTEST_START_MONTH_KEY = 'app_backtest_start_month'
const BACKTEST_END_MONTH_KEY = 'app_backtest_end_month'
const BACKTEST_WINDOW_CUSTOM_KEY = 'app_backtest_window_custom'

const getStoredBacktestMonth = (key: string): string | null => {
  const saved = localStorage.getItem(key)
  if (!saved) return null
  if (saved < MIN_MARKET_MONTH || saved > MAX_MARKET_MONTH) return null
  return saved
}

const getInitialBacktestWindow = (): BacktestWindowState => {
  return resolveBacktestWindow({
    savedStartMonth: getStoredBacktestMonth(BACKTEST_START_MONTH_KEY),
    savedEndMonth: getStoredBacktestMonth(BACKTEST_END_MONTH_KEY),
    hasExplicitWindow: localStorage.getItem(BACKTEST_WINDOW_CUSTOM_KEY) === 'true',
    savedLastMarketDate: localStorage.getItem('app_last_market_date'),
    minMarketMonth: MIN_MARKET_MONTH,
    maxMarketMonth: MAX_MARKET_MONTH,
  })
}

const BrandMark = () => (
  <svg viewBox="0 0 28 28" fill="none" aria-hidden="true" className="w-7 h-7 flex-shrink-0">
    <rect width="28" height="28" rx="8" fill="#0F172A" />
    <path
      d="M6.5 19.5L11.5 14.2L15.2 16.8L21.5 8.5"
      stroke="#38BDF8"
      strokeWidth="2.1"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M6.5 21.5L12 18.2L16.2 19.3L21.5 13.5"
      stroke="#60A5FA"
      strokeOpacity="0.45"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <circle cx="21.5" cy="8.5" r="2.2" fill="#FFFFFF" />
  </svg>
)

const VersionButton = ({ className, onClick }: { className: string; onClick: () => void }) => {
  const { t } = useTranslation()
  return (
    <button
      type="button"
      onClick={onClick}
      title={t('openReleaseNotes')}
      aria-label={`v${version}, ${t('openReleaseNotes')}`}
      className={`${className} items-center h-10 sm:h-9 px-2.5 sm:px-2 rounded-lg text-xs font-mono text-slate-500 underline decoration-dotted decoration-slate-400 underline-offset-4 hover:text-slate-900 hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-1 transition-colors duration-150 flex-shrink-0`}
    >
      v{version}
    </button>
  )
}

const MainApp = () => {
  const { t, language, setLanguage } = useTranslation()
  const [profiles, setProfiles] = useState<Profile[]>(
    () => loadSavedProfiles(localStorage) ?? INITIAL_PROFILES,
  )
  const [results, setResults] = useState<SimulationResult[]>([])
  const [isCalculated, setIsCalculated] = useState(false)
  const [showBenchmarks, setShowBenchmarks] = useState<boolean>(() => {
    const saved = localStorage.getItem('app_show_benchmark')
    return saved === 'true'
  })
  const [isCalculating, setIsCalculating] = useState(false)
  const [backtestWindow, setBacktestWindow] = useState(getInitialBacktestWindow)

  const selectedMarketData = useMemo(
    () =>
      filterMarketDataByMonthWindow(
        MARKET_DATA,
        backtestWindow.startMonth,
        backtestWindow.endMonth,
      ),
    [backtestWindow],
  )

  const monteCarloPlans = useMemo(
    () =>
      showBenchmarks && profiles.length > 0
        ? [...profiles, buildBenchmarkProfile(profiles[0].config)]
        : profiles,
    [profiles, showBenchmarks],
  )

  const [reportResult, setReportResult] = useState<SimulationResult | null>(null)

  const [showReleaseNotes, setShowReleaseNotes] = useState(false)

  const [isSidebarOpen, setSidebarOpen] = useState(() => {
    // On a phone the panel covers the results, so it starts closed
    if (window.innerWidth < 1024) return false
    const saved = localStorage.getItem('app_sidebar_open')
    return saved !== null ? saved === 'true' : true
  })

  const [isMobileViewport, setIsMobileViewport] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 1024 : false,
  )

  useEffect(() => {
    const lastDataDate = MARKET_DATA[MARKET_DATA.length - 1].date
    const savedLastDate = localStorage.getItem('app_last_market_date')
    const savedVersion = localStorage.getItem('app_version')

    if (savedLastDate && savedLastDate !== lastDataDate) {
      localStorage.setItem('app_last_market_date', lastDataDate)
    }

    if (savedVersion && savedVersion !== version) {
      localStorage.setItem('app_version', version)
    }

    if (!savedLastDate) localStorage.setItem('app_last_market_date', lastDataDate)
    if (!savedVersion) localStorage.setItem('app_version', version)
  }, [])

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const mediaQuery = window.matchMedia('(max-width: 1023px)')
    const syncViewport = () => setIsMobileViewport(mediaQuery.matches)
    syncViewport()

    if (typeof mediaQuery.addEventListener === 'function') {
      mediaQuery.addEventListener('change', syncViewport)
      return () => mediaQuery.removeEventListener('change', syncViewport)
    }
    mediaQuery.addListener(syncViewport)
    return () => mediaQuery.removeListener(syncViewport)
  }, [])

  useEffect(() => {
    if (!isSidebarOpen || !isMobileViewport) return
    return acquireBodyScrollLock()
  }, [isSidebarOpen, isMobileViewport])

  useEffect(() => {
    localStorage.setItem('app_profiles', JSON.stringify(profiles))
  }, [profiles])

  useEffect(() => {
    localStorage.setItem('app_show_benchmark', String(showBenchmarks))
  }, [showBenchmarks])

  useEffect(() => {
    if (backtestWindow.isCustom) {
      localStorage.setItem(BACKTEST_START_MONTH_KEY, backtestWindow.startMonth)
      localStorage.setItem(BACKTEST_END_MONTH_KEY, backtestWindow.endMonth)
      localStorage.setItem(BACKTEST_WINDOW_CUSTOM_KEY, 'true')
    } else {
      localStorage.removeItem(BACKTEST_START_MONTH_KEY)
      localStorage.removeItem(BACKTEST_END_MONTH_KEY)
      localStorage.removeItem(BACKTEST_WINDOW_CUSTOM_KEY)
    }
  }, [backtestWindow])

  useEffect(() => {
    localStorage.setItem('app_sidebar_open', String(isSidebarOpen))
  }, [isSidebarOpen])

  useEffect(() => {
    if (profiles.length === 0) {
      setResults([])
      setIsCalculated(false)
    }
  }, [profiles])

  const handleRunSimulation = useCallback(
    (source: 'initial' | 'manual' = 'manual') => {
      if (selectedMarketData.length === 0) {
        setResults([])
        setIsCalculated(false)
        return
      }

      trackEvent('simulation_run', {
        source,
        profileCount: profiles.length,
        showBenchmarks,
        hasLeveragedProfile: profiles.some((p) => Boolean(p.config.leverage?.enabled)),
        startMonth: backtestWindow.startMonth,
        endMonth: backtestWindow.endMonth,
      })

      setIsCalculating(true)

      // A manual run shows its progress overlay first; the opening run has nothing to wait for
      const delay = source === 'manual' ? 100 : 0

      setTimeout(() => {
        const newResults: SimulationResult[] = []

        profiles.forEach((profile) => {
          const strategyFunc = getStrategyByType(profile.strategyType)
          newResults.push(
            runBacktest(
              selectedMarketData,
              strategyFunc,
              profile.config,
              profile.name,
              profile.color,
            ),
          )
        })

        if (profiles.length > 0 && showBenchmarks) {
          const firstProfile = profiles[0]
          if (!firstProfile) return

          newResults.push(runBenchmarkBacktest(selectedMarketData, firstProfile.config))
        }

        setResults(newResults)
        setIsCalculated(true)
        setIsCalculating(false)

        if (window.innerWidth < 1024) {
          setSidebarOpen(false)
        }
      }, delay)
    },
    [
      profiles,
      selectedMarketData,
      showBenchmarks,
      backtestWindow.startMonth,
      backtestWindow.endMonth,
    ],
  )

  useEffect(() => {
    handleRunSimulation('initial')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const handleViewDetails = (profileId: string) => {
    if (!isCalculated) return
    const index = profiles.findIndex((p) => p.id === profileId)
    if (index >= 0 && results[index]) {
      const targetResult = results[index]
      trackEvent('report_modal_opened', {
        isBankrupt: targetResult.isBankrupt,
        isLeveraged: targetResult.isLeveraged,
      })
      setReportResult(targetResult)
    }
  }

  const LangButton = ({ code, label }: { code: Language; label: string }) => (
    <button
      type="button"
      onClick={() => setLanguage(code)}
      aria-pressed={language === code}
      className={`px-2 sm:px-2.5 py-1 rounded-md text-xs font-semibold transition-colors duration-150 ${
        language === code
          ? 'bg-white text-slate-900 shadow-subtle'
          : 'text-slate-600 hover:text-slate-900'
      }`}
    >
      {label}
    </button>
  )

  return (
    <div className="min-h-[100dvh] bg-canvas flex flex-col font-sans text-slate-900 relative overflow-x-clip">
      {/* Financial Report Modal */}
      {reportResult && (
        <FinancialReportModal result={reportResult} onClose={() => setReportResult(null)} />
      )}

      {/* Calculating Overlay */}
      {isCalculating && (
        <div className="fixed inset-0 bg-slate-950/20 backdrop-blur-[3px] z-[100] flex items-center justify-center p-4">
          <div className="bg-white/95 backdrop-blur-md px-8 py-7 rounded-2xl shadow-elevated border border-slate-200/80 flex flex-col items-center gap-4 animate-modal-in max-w-xs w-full">
            <div className="relative w-14 h-14 flex items-center justify-center">
              <div className="absolute inset-0 border-[3px] border-slate-100 border-t-blue-700 rounded-full animate-spin" />
              <Activity className="w-5 h-5 text-blue-700" />
            </div>
            <div className="text-center">
              <h3 className="font-semibold text-slate-900 text-base">{t('calculating')}</h3>
              <p className="text-xs text-slate-500 mt-1 leading-relaxed">{t('calculationDesc')}</p>
            </div>
          </div>
        </div>
      )}

      {showReleaseNotes && <ReleaseNotesModal onClose={() => setShowReleaseNotes(false)} />}

      {/* Unified Single-Line Sticky Top Navigation Bar */}
      <header className="sticky top-0 z-40 bg-white/90 backdrop-blur-md border-b border-slate-200/80 safe-top">
        <div className="px-3.5 sm:px-5 lg:px-6 h-14 flex items-center justify-between gap-3">
          {/* Left: Sidebar Toggle + Brand Wordmark */}
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(!isSidebarOpen)}
              aria-label={isSidebarOpen ? t('close') : t('profiles')}
              className={`lg:hidden inline-flex items-center gap-1.5 h-9 px-2.5 rounded-lg border text-xs font-semibold transition-colors duration-150 flex-shrink-0 ${
                isSidebarOpen
                  ? 'bg-slate-900 border-slate-900 text-white'
                  : 'bg-white border-slate-200/90 text-slate-700 hover:bg-slate-50 hover:border-slate-300'
              }`}
            >
              {isSidebarOpen ? (
                <X className="w-4 h-4" />
              ) : (
                <SlidersHorizontal className="w-4 h-4" />
              )}
              <span className="hidden sm:inline">{t('profiles')}</span>
            </button>

            <button
              type="button"
              onClick={() => setSidebarOpen(!isSidebarOpen)}
              title={isSidebarOpen ? t('collapseSidebar') : t('openSidebar')}
              aria-label={isSidebarOpen ? t('collapseSidebar') : t('openSidebar')}
              className="hidden lg:inline-flex items-center justify-center w-9 h-9 rounded-lg border border-slate-200/80 bg-white text-slate-600 hover:text-slate-900 hover:bg-slate-50 hover:border-slate-300 transition-colors duration-150 flex-shrink-0"
            >
              {isSidebarOpen ? (
                <PanelLeftClose className="w-[18px] h-[18px]" />
              ) : (
                <PanelLeftOpen className="w-[18px] h-[18px]" />
              )}
            </button>

            <div className="flex items-center gap-2.5 min-w-0">
              <BrandMark />
              <h1 className="font-bold text-[15px] sm:text-[17px] tracking-[-0.025em] text-slate-900 truncate">
                {t('appTitle')}
              </h1>
              <VersionButton
                className="hidden sm:inline-flex"
                onClick={() => setShowReleaseNotes(true)}
              />
            </div>
          </div>

          {/* Right: Language Switcher */}
          <div className="flex items-center flex-shrink-0">
            <div
              role="group"
              aria-label="Language"
              className="inline-flex items-center bg-slate-100/90 p-0.5 rounded-lg border border-slate-200/70 gap-0.5"
            >
              <LangButton code="en" label="EN" />
              <LangButton code="fr" label="FR" />
              <LangButton code="zh-CN" label="简" />
              <LangButton code="zh-TW" label="繁" />
            </div>
          </div>
        </div>
      </header>

      {/* Workspace Container */}
      <div className="flex flex-1 min-h-0 relative">
        {/* Mobile/Tablet Backdrop Overlay */}
        {isSidebarOpen && (
          <div
            className="fixed inset-0 bg-slate-950/35 backdrop-blur-[2px] z-40 lg:hidden"
            onClick={() => setSidebarOpen(false)}
          />
        )}

        {/* Strategy Configuration Rail / Drawer */}
        <aside
          className={`
            fixed inset-y-0 left-0 z-50 h-[100dvh] max-h-[100dvh] overscroll-contain
            bg-rail border-r border-slate-200/85
            flex flex-col flex-shrink-0
            transition-[transform,width] duration-200 ease-editorial
            shadow-elevated lg:shadow-none
            w-[min(23rem,90vw)]
            ${
              isSidebarOpen
                ? 'translate-x-0 visible'
                : '-translate-x-full invisible pointer-events-none lg:pointer-events-auto'
            }
            lg:translate-x-0 lg:sticky lg:top-14 lg:h-[calc(100dvh-3.5rem)] lg:max-h-[calc(100dvh-3.5rem)] lg:z-20
            ${
              isSidebarOpen
                ? 'lg:w-[356px] xl:w-[384px] lg:border-r lg:visible'
                : 'lg:w-0 lg:border-r-0 lg:overflow-hidden lg:invisible'
            }
          `}
        >
          {/* Mobile Drawer Top Header */}
          <div className="lg:hidden flex items-center justify-between px-4 pt-[calc(0.75rem+env(safe-area-inset-top,0px))] pb-3 border-b border-slate-200/80 bg-white flex-shrink-0">
            <div className="flex items-center gap-2">
              <BrandMark />
              <span className="font-bold text-sm text-slate-900">{t('profiles')}</span>
              <VersionButton
                className="inline-flex sm:hidden"
                onClick={() => setShowReleaseNotes(true)}
              />
            </div>
            <button
              type="button"
              onClick={() => setSidebarOpen(false)}
              aria-label={t('close')}
              className="p-2 min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Inner Stable Container for ConfigPanel */}
          <div className="flex-1 min-h-0 flex flex-col lg:min-w-[356px] xl:min-w-[384px]">
            <ConfigPanel
              profiles={profiles}
              onProfilesChange={setProfiles}
              onRun={() => handleRunSimulation('manual')}
              onViewDetails={handleViewDetails}
              hasResults={isCalculated}
              showBenchmark={showBenchmarks}
              onShowBenchmarkChange={setShowBenchmarks}
              backtestStartMonth={backtestWindow.startMonth}
              backtestEndMonth={backtestWindow.endMonth}
              minBacktestMonth={MIN_MARKET_MONTH}
              maxBacktestMonth={MAX_MARKET_MONTH}
              onBacktestWindowChange={(startMonth, endMonth) => {
                setBacktestWindow({ startMonth, endMonth, isCustom: true })
                setIsCalculated(false)
              }}
            />
          </div>
        </aside>

        {/* Main Risk & Backtest Canvas */}
        <main className="flex-1 min-w-0 px-4 pt-5 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))] sm:px-6 sm:pt-6 sm:pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))] lg:px-8 lg:py-7">
          {isCalculated && results.length > 0 ? (
            <div className="max-w-[1360px] mx-auto animate-surface-in">
              <ResultsDashboard
                results={results}
                backtestStartMonth={backtestWindow.startMonth}
                backtestEndMonth={backtestWindow.endMonth}
              />
              <MonteCarloPanel plans={monteCarloPlans} />
            </div>
          ) : (
            <div className="max-w-lg mx-auto my-16 sm:my-24 bg-white rounded-2xl border border-slate-200/85 shadow-card p-8 text-center animate-surface-in">
              <div className="w-12 h-12 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center mx-auto mb-4">
                <ShieldCheck className="w-6 h-6" />
              </div>
              <h2 className="text-lg font-bold text-slate-900">
                {profiles.length === 0 ? t('addProfile') : t('simulationResults')}
              </h2>
              <p className="text-sm text-slate-500 mt-2 leading-relaxed">
                {profiles.length === 0 ? t('noProfilesHint') : t('readyToRunHint')}
              </p>
              {profiles.length > 0 ? (
                <button
                  type="button"
                  onClick={() => handleRunSimulation('manual')}
                  className="mt-6 inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold shadow-sm transition-colors duration-150"
                >
                  <Play className="w-4 h-4 fill-current" />
                  {t('runComparison')}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setSidebarOpen(true)}
                  className="mt-6 lg:hidden inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold shadow-sm transition-colors duration-150"
                >
                  <SlidersHorizontal className="w-4 h-4" />
                  {t('profiles')}
                </button>
              )}
            </div>
          )}
        </main>
      </div>
    </div>
  )
}

export default function App() {
  const rawProvider = import.meta.env.VITE_ANALYTICS_PROVIDER
  const showVercelAnalytics = shouldRenderVercelAnalytics(
    typeof rawProvider === 'string' ? rawProvider : undefined,
    import.meta.env.VITE_IS_VERCEL_DEPLOY === 'true',
  )

  return (
    <LanguageProvider>
      <MainApp />
      {showVercelAnalytics && <Analytics />}
    </LanguageProvider>
  )
}
