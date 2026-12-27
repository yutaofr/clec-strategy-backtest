import React, { useEffect, useState } from 'react'
import { useTranslation, type Language } from '../../services/i18n'
import type { MarketId } from '../../services/ladder/calendar'
import type { LadderResult } from '../../services/ladder/ladder'
import { BrandMark, LanguageSwitch, SiteNav } from '../SiteHeader'
import { fill, formatDate } from './format'
import { LadderSummary } from './LadderSummary'
import { MainlandFunds } from './MainlandFunds'
import { MarketTable } from './MarketTable'
import { useLadder } from './useLadder'

const MARKET_KEY = 'app_ladder_market'
const MARKET_IDS: MarketId[] = ['us', 'cn', 'tw']

const initialMarket = (language: Language): MarketId => {
  const saved = localStorage.getItem(MARKET_KEY)
  const known = MARKET_IDS.find((market) => market === saved)
  if (known) return known
  if (language === 'zh-CN') return 'cn'
  return language === 'zh-TW' ? 'tw' : 'us'
}

const MarketCard: React.FC<{ market: MarketId; ladder: LadderResult; shown: boolean }> = ({
  market,
  ladder,
  shown,
}) => {
  const { t, language } = useTranslation()
  const data = ladder.markets[market]
  return (
    <section
      data-testid={`ladder-${market}`}
      aria-labelledby={`ladder-title-${market}`}
      className={`${shown ? '' : 'hidden lg:block'} bg-white rounded-2xl border border-slate-200/85 shadow-card p-3 sm:p-5`}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 mb-2.5">
        <h2 id={`ladder-title-${market}`} className="text-base font-bold text-slate-900">
          {t(`ladderTitle_${market}`)}{' '}
          <span className="ml-1 text-xs font-semibold text-slate-600">
            {t(`ladderCurrency_${market}`)}
          </span>
        </h2>
        {data.fresh && (
          <p className="text-xs text-slate-600">
            {fill(t('ladderUpdated'), { date: formatDate(data.date, language) })}
          </p>
        )}
      </div>
      {!data.fresh && (
        <p className="py-6 text-sm text-slate-600 leading-relaxed">{t('ladderOutdated')}</p>
      )}
      {data.fresh && market === 'cn' && <MainlandFunds data={data} ladder={ladder} />}
      {data.fresh && market !== 'cn' && <MarketTable market={market} data={data} ladder={ladder} />}
    </section>
  )
}

const Prices: React.FC<{ ladder: LadderResult }> = ({ ladder }) => {
  const { t, language } = useTranslation()
  const [market, setMarket] = useState(() => initialMarket(language))
  const choose = (id: MarketId): void => {
    setMarket(id)
    localStorage.setItem(MARKET_KEY, id)
  }
  const card = (id: MarketId) => <MarketCard market={id} ladder={ladder} shown={id === market} />

  return (
    <>
      <LadderSummary ladder={ladder} />
      <div
        role="group"
        aria-label={t('ladderChooseMarket')}
        className="lg:hidden grid grid-cols-3 gap-1 p-1 my-3 rounded-xl bg-slate-200/60 border border-slate-200"
      >
        {MARKET_IDS.map((id) => (
          <button
            key={id}
            type="button"
            aria-pressed={id === market}
            onClick={() => choose(id)}
            className={`min-h-[42px] rounded-lg text-sm font-semibold transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
              id === market ? 'bg-white text-slate-900 shadow-subtle' : 'text-slate-700'
            }`}
          >
            {t(`ladderMarket_${id}`)}
          </button>
        ))}
      </div>
      <div className="lg:mt-5 lg:grid lg:grid-cols-[minmax(0,1.18fr)_minmax(0,0.82fr)] lg:gap-5 lg:items-start">
        <div className="lg:grid lg:gap-5">
          {card('us')}
          {card('tw')}
        </div>
        {card('cn')}
      </div>
    </>
  )
}

export const LadderPage: React.FC = () => {
  const { t } = useTranslation()
  const { status, reload } = useLadder()

  useEffect(() => {
    document.title = `${t('navLadder')} · ${t('appTitle')}`
  }, [t])

  return (
    <div className="min-h-[100dvh] bg-canvas font-sans text-slate-900">
      <header className="sticky top-0 z-40 bg-white/90 backdrop-blur-md border-b border-slate-200/80 safe-top">
        <div className="max-w-[1248px] mx-auto px-3.5 sm:px-5 lg:px-6 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 lg:gap-5 min-w-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <BrandMark />
              <p className="font-bold text-[15px] sm:text-[17px] tracking-[-0.025em] truncate">
                {t('appTitle')}
              </p>
            </div>
            <SiteNav current="ladder" placement="header" />
          </div>
          <LanguageSwitch />
        </div>
      </header>
      <SiteNav current="ladder" placement="row" />

      <main className="max-w-[1248px] mx-auto px-3 sm:px-5 lg:px-6 pt-3 lg:pt-5 pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))]">
        <h1 className="sr-only">{t('navLadder')}</h1>
        {status.kind === 'ready' ? (
          <Prices ladder={status.ladder} />
        ) : (
          <div
            role="status"
            className="min-h-[60vh] flex flex-col items-center justify-center gap-4 text-center text-sm text-slate-600"
          >
            <p>
              {t(
                {
                  loading: 'ladderLoading',
                  outdated: 'ladderOutdated',
                  failed: 'ladderFailed',
                }[status.kind],
              )}
            </p>
            {status.kind !== 'loading' && (
              <button
                type="button"
                onClick={reload}
                className="min-h-[44px] px-5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-semibold transition-colors duration-150"
              >
                {t('ladderRetry')}
              </button>
            )}
          </div>
        )}
        <p className="mt-4 px-0.5 text-xs leading-relaxed text-slate-600">
          {t('ladderDisclaimer')}
        </p>
      </main>
    </div>
  )
}
