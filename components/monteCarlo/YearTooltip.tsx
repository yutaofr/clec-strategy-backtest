import React from 'react'

interface YearTooltipProps {
  title: string
  rows: [label: string, value: string][]
}

export const YearTooltip: React.FC<YearTooltipProps> = ({ title, rows }) => (
  <div className="bg-white/95 backdrop-blur-md px-3.5 py-2.5 border border-slate-200/90 shadow-elevated rounded-xl text-xs">
    <p className="font-semibold text-slate-900 pb-1.5 mb-1.5 border-b border-slate-100">{title}</p>
    {rows.map(([label, value]) => (
      <p key={label} className="flex justify-between gap-5 py-0.5 text-slate-600">
        <span>{label}</span>
        <span className="font-mono tabular-nums text-slate-900">{value}</span>
      </p>
    ))}
  </div>
)
