import React from 'react'
import { useTranslation } from '../../services/i18n'
import { formatLimit, formatProbability } from '../../services/monteCarlo/chart'
import { MONTE_CARLO_RUIN_TARGETS, PlanLimit } from '../../services/monteCarlo/types'

const LABEL_KEYS: Record<PlanLimit['measure'], string> = {
  MONTHLY_WITHDRAWAL: 'mc_limit_monthly',
  YEARLY_LOAN: 'mc_limit_yearly',
  YEARLY_LOAN_PERCENT: 'mc_limit_percent',
}

interface LimitValueProps {
  limit: PlanLimit | null | undefined // null when there is none to find
  isPending: boolean
  target: number
}

export const LimitValue: React.FC<LimitValueProps> = ({ limit, isPending, target }) => {
  const { t } = useTranslation()
  if (!limit) {
    return isPending && limit === undefined ? (
      <span className="text-xs text-slate-500">{t('mc_limit_pending')}</span>
    ) : (
      <span className="text-slate-500">—</span>
    )
  }

  const { measure, baseRuin, step, cap, amounts } = limit
  if (baseRuin > target) {
    return (
      <span className="font-semibold text-red-700">
        {t('mc_limit_none')}
        <span className="block font-sans text-xs font-normal text-slate-500">
          {t('mc_limit_base').replace('{p}', formatProbability(baseRuin))}
        </span>
      </span>
    )
  }

  const amount = amounts[MONTE_CARLO_RUIN_TARGETS.findIndex((option) => option === target)]
  const bound = amount === 0 ? '< ' : amount === cap ? '≥ ' : ''
  return (
    <span className="font-semibold whitespace-nowrap">
      {t(LABEL_KEYS[measure]).replace('{amount}', bound + formatLimit(measure, amount || step))}
    </span>
  )
}
