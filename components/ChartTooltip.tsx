import React from 'react'

interface TooltipEntry {
  name: string
  value: number
  color: string
}

interface ChartTooltipProps {
  active?: boolean
  payload?: TooltipEntry[]
  label?: string
  formatType?: 'currency' | 'percent' | 'number' | 'nav' | 'auto'
}

export const ChartTooltip: React.FC<ChartTooltipProps> = ({
  active,
  payload,
  label,
  formatType = 'auto',
}) => {
  if (!active || !payload || payload.length === 0) return null

  const filteredPayload = payload.filter((p) => !p.name.startsWith('_'))
  if (filteredPayload.length === 0) return null

  return (
    <div className="bg-white/95 backdrop-blur-md px-3.5 py-2.5 border border-slate-200/90 shadow-elevated rounded-xl text-xs min-w-[168px]">
      <p className="font-semibold text-slate-900 font-mono tabular-nums pb-1.5 mb-1.5 border-b border-slate-100">
        {label}
      </p>
      <div className="space-y-1">
        {filteredPayload.map((p) => {
          let formattedValue = ''
          const val = Number(p.value)

          if (formatType === 'currency') {
            formattedValue = `$${val.toLocaleString(undefined, { maximumFractionDigits: 0 })}`
          } else if (formatType === 'percent') {
            formattedValue = `${val.toFixed(2)}%`
          } else if (formatType === 'nav') {
            formattedValue = val.toFixed(4)
          } else if (formatType === 'number') {
            formattedValue = val.toFixed(2)
          } else {
            const lowerName = p.name.toLowerCase()
            if (
              lowerName.includes('%') ||
              lowerName.includes('ltv') ||
              lowerName.includes('drawdown')
            ) {
              formattedValue = `${val.toFixed(2)}%`
            } else if (lowerName.includes('beta') || lowerName.includes('ratio')) {
              formattedValue = val.toFixed(2)
            } else if (lowerName.includes('cashamount') || lowerName.includes('balance')) {
              formattedValue = `$${val.toLocaleString(undefined, { maximumFractionDigits: 0 })}`
            } else {
              formattedValue = val.toLocaleString()
            }
          }

          return (
            <div
              key={p.name}
              className="flex items-center justify-between gap-4"
              style={{ color: p.color }}
            >
              <span className="inline-flex items-center gap-1.5 min-w-0 text-slate-700">
                <span
                  className="w-2 h-2 rounded-full flex-shrink-0"
                  style={{ backgroundColor: p.color }}
                />
                <span className="truncate max-w-[150px]">{p.name}</span>
              </span>
              <span className="font-mono font-semibold text-slate-900 tabular-nums">
                {formattedValue}
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}
