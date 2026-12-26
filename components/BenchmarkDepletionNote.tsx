import React from 'react'
import { Info } from 'lucide-react'
import { SimulationResult } from '../types'
import { useTranslation } from '../services/i18n'

interface BenchmarkDepletionNoteProps {
  results: SimulationResult[]
}

/** Says when the benchmark, making the same withdrawals as the first plan, ran out of money. */
export const BenchmarkDepletionNote: React.FC<BenchmarkDepletionNoteProps> = ({ results }) => {
  const { t, language } = useTranslation()
  const depletedDate = results.find((r) => r.depletedDate)?.depletedDate
  if (!depletedDate) return null

  const month = new Intl.DateTimeFormat(language, {
    year: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  }).format(new Date(depletedDate))

  return (
    <section
      data-testid="benchmark-depletion"
      className="mt-3 flex items-start gap-2.5 bg-slate-50/90 border border-slate-200/85 rounded-2xl px-4 sm:px-5 py-3.5"
    >
      <Info className="w-4 h-4 mt-0.5 flex-shrink-0 text-slate-500" />
      <div className="min-w-0 leading-relaxed">
        <p className="text-xs sm:text-sm text-slate-800 break-words">
          {t('depletionText')
            .replace('{month}', month)
            .replace('{plan}', () => results[0].strategyName)}
        </p>
        <p className="mt-0.5 text-xs text-slate-500">{t('depletionNote')}</p>
      </div>
    </section>
  )
}
