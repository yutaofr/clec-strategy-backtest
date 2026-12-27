import React, { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { X, History } from 'lucide-react'
import { useTranslation } from '../services/i18n'
import { RELEASES } from '../services/releaseNotes'
import { acquireBodyScrollLock } from '../services/scrollLock'

const FOCUSABLE_SELECTOR = [
  'button:not([disabled])',
  '[href]',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ')

interface ReleaseNotesModalProps {
  onClose: () => void
}

export const ReleaseNotesModal: React.FC<ReleaseNotesModalProps> = ({ onClose }) => {
  const { t } = useTranslation()
  const panelRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const previousFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    const panel = panelRef.current
    panel?.focus()

    const handleTab = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || !panel) return
      const focusables = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))
      if (focusables.length === 0) {
        e.preventDefault()
        return
      }
      const first = focusables[0]
      const last = focusables[focusables.length - 1]
      const active = document.activeElement
      if (active === panel || !panel.contains(active)) {
        e.preventDefault()
        const target = e.shiftKey ? last : first
        target.focus()
      } else if (e.shiftKey && active === first) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && active === last) {
        e.preventDefault()
        first.focus()
      }
    }

    window.addEventListener('keydown', handleTab)
    return () => {
      window.removeEventListener('keydown', handleTab)
      if (previousFocus?.isConnected) previousFocus.focus()
    }
  }, [])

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

  return createPortal(
    <div
      className="fixed inset-0 z-[110] bg-slate-950/50 backdrop-blur-[3px] flex items-end sm:items-center justify-center sm:p-4"
      onClick={onClose}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="release-notes-title"
        tabIndex={-1}
        className="bg-white w-full sm:max-w-lg max-h-[90dvh] rounded-t-2xl sm:rounded-2xl shadow-elevated border border-slate-200/80 flex flex-col overflow-hidden animate-modal-in outline-none"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 sm:px-6 py-4 border-b border-slate-200/80 flex justify-between items-center bg-white flex-shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center">
              <History className="w-4 h-4" />
            </div>
            <h2 id="release-notes-title" className="text-base sm:text-lg font-bold text-slate-900">
              {t('releaseNotes')}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('close')}
            className="p-2 min-w-[40px] min-h-[40px] flex items-center justify-center hover:bg-slate-100 rounded-lg transition-colors duration-150 text-slate-500 hover:text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div
          tabIndex={0}
          role="region"
          aria-labelledby="release-notes-title"
          className="overflow-y-auto overscroll-contain custom-scrollbar px-5 sm:px-6 py-5 space-y-6 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-600"
        >
          {RELEASES.map(({ version, date, changes }) => (
            <section key={version}>
              <h3 className="flex items-baseline gap-2">
                <span className="text-sm font-bold text-slate-900 tabular-nums">{version}</span>
                <time dateTime={date} className="text-xs text-slate-500 tabular-nums">
                  {date}
                </time>
              </h3>
              <ul className="mt-2 pl-4 list-disc marker:text-slate-400 space-y-1.5 text-sm text-slate-700 leading-relaxed">
                {changes.map((key) => (
                  <li key={key}>{t(key)}</li>
                ))}
              </ul>
            </section>
          ))}
        </div>

        {/* Footer */}
        <div className="px-5 sm:px-6 pt-3.5 pb-[calc(0.875rem+env(safe-area-inset-bottom,0px))] border-t border-slate-200/80 bg-white flex justify-end flex-shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="w-full sm:w-auto h-10 sm:h-9 px-5 inline-flex items-center justify-center bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-sm font-semibold transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2"
          >
            {t('done')}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
