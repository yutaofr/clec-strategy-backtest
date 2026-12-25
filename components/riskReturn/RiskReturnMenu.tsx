import React, { useEffect, useId, useRef, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { clsx } from 'clsx'
import { ReturnMetric, RiskMetric } from '../../services/riskReturn'
import { useTranslation } from '../../services/i18n'

const RETURN_METRICS: ReturnMetric[] = ['twr', 'irr']
const RISK_METRICS: RiskMetric[] = ['volatility', 'downside']

interface RiskReturnMenuProps {
  returnMetric: ReturnMetric
  riskMetric: RiskMetric
  showLine: boolean
  onReturnMetricChange: (metric: ReturnMetric) => void
  onRiskMetricChange: (metric: RiskMetric) => void
  onShowLineChange: (show: boolean) => void
}

interface MenuOptionProps {
  type: 'radio' | 'checkbox'
  name: string
  label: string
  hint: string
  checked: boolean
  onChange: (checked: boolean) => void
}

const MenuOption: React.FC<MenuOptionProps> = ({ type, name, label, hint, checked, onChange }) => (
  <label className="flex items-start gap-2.5 px-2 py-1.5 rounded-lg cursor-pointer hover:bg-slate-50 transition-colors duration-150">
    <input
      type={type}
      name={name}
      checked={checked}
      onChange={(e) => onChange(e.target.checked)}
      className="mt-0.5 w-4 h-4 accent-blue-700 flex-shrink-0"
    />
    <span className="min-w-0">
      <span className="block text-sm font-medium text-slate-900">{label}</span>
      <span className="block text-xs text-slate-500 leading-relaxed">{hint}</span>
    </span>
  </label>
)

const MenuGroup: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <fieldset className="border-t border-slate-100 pt-2 mt-2 first:border-t-0 first:pt-0 first:mt-0">
    <legend className="float-left w-full px-2 pb-1 text-xs font-semibold text-slate-600">
      {title}
    </legend>
    <div className="clear-both">{children}</div>
  </fieldset>
)

export const RiskReturnMenu: React.FC<RiskReturnMenuProps> = ({
  returnMetric,
  riskMetric,
  showLine,
  onReturnMetricChange,
  onRiskMetricChange,
  onShowLineChange,
}) => {
  const { t } = useTranslation()
  const id = useId()
  const [isOpen, setIsOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!isOpen) return
    const handlePointerDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setIsOpen(false)
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      setIsOpen(false)
      buttonRef.current?.focus()
    }
    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [isOpen])

  return (
    <div ref={rootRef} className="relative flex-shrink-0">
      <button
        ref={buttonRef}
        type="button"
        data-testid="risk-return-menu"
        aria-expanded={isOpen}
        aria-controls={`${id}-panel`}
        onClick={() => setIsOpen(!isOpen)}
        className="w-full sm:w-auto inline-flex items-center justify-between gap-1.5 min-h-[40px] sm:min-h-0 sm:h-9 px-3.5 rounded-xl border border-slate-200/90 bg-white text-slate-700 hover:bg-slate-50 hover:border-slate-300 text-xs sm:text-sm font-medium shadow-subtle transition-colors duration-150"
      >
        <span>{t('rr_menu')}</span>
        <ChevronDown
          className={clsx(
            'w-4 h-4 text-slate-500 transition-transform duration-150',
            isOpen && 'rotate-180',
          )}
        />
      </button>

      {isOpen && (
        <div
          id={`${id}-panel`}
          data-testid="risk-return-menu-panel"
          className="absolute right-0 top-full mt-1.5 z-30 w-full sm:w-80 bg-white rounded-xl border border-slate-200/90 shadow-elevated p-2.5"
        >
          <MenuGroup title={t('rr_group_return')}>
            {RETURN_METRICS.map((metric) => (
              <MenuOption
                key={metric}
                type="radio"
                name={`${id}-return`}
                label={t(`rr_${metric}`)}
                hint={t(`rr_${metric}_hint`)}
                checked={returnMetric === metric}
                onChange={() => onReturnMetricChange(metric)}
              />
            ))}
          </MenuGroup>
          <MenuGroup title={t('rr_group_risk')}>
            {RISK_METRICS.map((metric) => (
              <MenuOption
                key={metric}
                type="radio"
                name={`${id}-risk`}
                label={t(`rr_${metric}`)}
                hint={t(`rr_${metric}_hint`)}
                checked={riskMetric === metric}
                onChange={() => onRiskMetricChange(metric)}
              />
            ))}
          </MenuGroup>
          <MenuGroup title={t('rr_group_line')}>
            <MenuOption
              type="checkbox"
              name={`${id}-line`}
              label={t('rr_line')}
              hint={t('rr_line_hint')}
              checked={showLine}
              onChange={onShowLineChange}
            />
          </MenuGroup>
        </div>
      )}
    </div>
  )
}
