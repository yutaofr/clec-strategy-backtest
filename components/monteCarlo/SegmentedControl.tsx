import React from 'react'
import { clsx } from 'clsx'

interface SegmentedControlProps {
  label: string
  options: { value: number; label: string }[]
  value: number
  onChange: (value: number) => void
}

export const SegmentedControl: React.FC<SegmentedControlProps> = ({
  label,
  options,
  value,
  onChange,
}) => (
  <div className="inline-flex items-center gap-2.5">
    <span className="text-xs font-semibold text-slate-600">{label}</span>
    <div
      role="group"
      aria-label={label}
      className="inline-flex bg-slate-100/90 p-0.5 rounded-lg border border-slate-200/70 gap-0.5"
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
          className={clsx(
            'px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap transition-colors duration-150',
            value === option.value
              ? 'bg-white text-slate-900 shadow-subtle'
              : 'text-slate-600 hover:text-slate-900',
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  </div>
)
