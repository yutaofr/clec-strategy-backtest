import React from 'react'

interface MetricCardProps {
  title: string
  value: string
  subValue?: string
  icon: React.ReactNode
  winnerName: string
  winnerColor: string
  highlight?: boolean
}

export const MetricCard: React.FC<MetricCardProps> = ({
  title,
  value,
  subValue,
  icon,
  winnerName,
  winnerColor,
  highlight,
}) => (
  <div className="relative bg-white rounded-2xl border border-slate-200/85 shadow-card hover:border-slate-300/90 transition-colors duration-150 overflow-hidden flex flex-col justify-between p-5">
    {/* Subtle top hairline colored by winning strategy */}
    <div
      className="absolute inset-x-0 top-0 h-[3px]"
      style={{ backgroundColor: highlight ? winnerColor : 'transparent' }}
      aria-hidden="true"
    />

    <div>
      <div className="flex items-start justify-between gap-3">
        <span className="text-xs font-medium text-slate-500 leading-snug">{title}</span>
        <span className="text-slate-400 flex-shrink-0">{icon}</span>
      </div>

      <div className="mt-2.5 text-2xl sm:text-[26px] font-bold tracking-[-0.03em] text-slate-900 tabular-nums leading-tight">
        {value}
      </div>

      {subValue && <div className="text-xs text-slate-500 mt-1 tabular-nums">{subValue}</div>}
    </div>

    <div className="mt-4 pt-3 border-t border-slate-100 flex items-center gap-2 text-xs font-medium text-slate-700 min-w-0">
      <span
        className="w-2 h-2 rounded-full flex-shrink-0"
        style={{ backgroundColor: winnerColor }}
      />
      <span className="truncate" title={winnerName}>
        {winnerName}
      </span>
    </div>
  </div>
)
