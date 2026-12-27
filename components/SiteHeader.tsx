import React from 'react'
import { useTranslation, type Language } from '../services/i18n'

const LANGUAGES: { code: Language; label: string }[] = [
  { code: 'en', label: 'EN' },
  { code: 'fr', label: 'FR' },
  { code: 'zh-CN', label: '简' },
  { code: 'zh-TW', label: '繁' },
]

export const BrandMark: React.FC = () => (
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

export const LanguageSwitch: React.FC = () => {
  const { language, setLanguage } = useTranslation()
  return (
    <div
      role="group"
      aria-label="Language"
      className="inline-flex items-center flex-shrink-0 bg-slate-100/90 p-0.5 rounded-lg border border-slate-200/70 gap-0.5"
    >
      {LANGUAGES.map(({ code, label }) => (
        <button
          key={code}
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
      ))}
    </div>
  )
}

interface SiteNavProps {
  current: 'backtest' | 'ladder'
  /** The header holds the links on wide screens; below it, a full-width row does on narrow ones. */
  placement: 'header' | 'row'
}

export const SiteNav: React.FC<SiteNavProps> = ({ current, placement }) => {
  const { t } = useTranslation()
  const base = String(import.meta.env.BASE_URL)
  const pages = [
    { id: 'backtest', href: base, label: t('navBacktest') },
    { id: 'ladder', href: `${base}ladder/`, label: t('navLadder') },
  ]
  const inHeader = placement === 'header'

  return (
    <nav
      aria-label={t('siteNav')}
      className={
        inHeader
          ? 'hidden lg:flex items-center gap-1 flex-shrink-0'
          : 'lg:hidden flex bg-white border-b border-slate-200/80'
      }
    >
      {pages.map(({ id, href, label }) => {
        const active = id === current
        const look = inHeader
          ? `h-9 px-3 rounded-lg ${
              active
                ? 'bg-blue-50 text-blue-700'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
            }`
          : `flex-auto min-h-[44px] px-2 border-b-2 ${
              active ? 'border-blue-700 text-blue-700' : 'border-transparent text-slate-600'
            }`
        return (
          <a
            key={id}
            href={href}
            aria-current={active ? 'page' : undefined}
            className={`inline-flex items-center justify-center text-sm font-semibold whitespace-nowrap transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-600 ${look}`}
          >
            {label}
          </a>
        )
      })}
    </nav>
  )
}
