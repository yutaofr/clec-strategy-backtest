import React from 'react'
import { Info } from 'lucide-react'
import { SimulationResult } from '../types'
import { useTranslation } from '../services/i18n'

interface BenchmarkDepletionNoteProps {
  results: SimulationResult[]
}

/** Says when the benchmarks, making the same withdrawals as the first plan, ran out of money. */
export const BenchmarkDepletionNote: React.FC<BenchmarkDepletionNoteProps> = ({ results }) => {
  const { t, language } = useTranslation()
  const depleted = results.filter((r) => r.depletedDate)
  if (depleted.length === 0) return null

  const formatMonth = (date: string): string =>
    new Intl.DateTimeFormat(language, { year: 'numeric', month: 'long', timeZone: 'UTC' }).format(
      new Date(date),
    )

  return (
    <section
      data-testid="benchmark-depletion"
      className="mt-3 flex items-start gap-2.5 bg-slate-50/90 border border-slate-200/85 rounded-2xl px-4 sm:px-5 py-3.5"
    >
      <Info className="w-4 h-4 mt-0.5 flex-shrink-0 text-slate-500" />
      <div className="min-w-0 text-xs sm:text-sm text-slate-700 leading-relaxed">
        <p className="break-words">
          {t('depletionIntro').replace('{plan}', () => results[0].strategyName)}
        </p>
        <ul className="mt-1 flex flex-wrap gap-x-6 gap-y-1 font-semibold text-slate-900">
          {depleted.map((r) => (
            <li key={r.strategyName} className="inline-flex items-center gap-2">
              <span
                className="w-2 h-2 rounded-full flex-shrink-0"
                style={{ backgroundColor: r.color }}
              />
              {t('depletionItem')
                .replace('{asset}', r.strategyName.replace(/^benchmark:\s*/i, ''))
                .replace('{month}', formatMonth(r.depletedDate as string))}
            </li>
          ))}
        </ul>
        <p className="mt-1 text-xs text-slate-500">{t('depletionNote')}</p>
      </div>
    </section>
  )
}
