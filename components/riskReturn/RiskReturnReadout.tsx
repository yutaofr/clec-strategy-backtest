import React from 'react'
import { ReturnMetric, RiskMetric, RiskReturnPoint } from '../../services/riskReturn'
import { useTranslation } from '../../services/i18n'
import { PointSwatch } from './PointMark'

const MAX_ROWS = 5

interface RiskReturnReadoutProps {
  points: RiskReturnPoint[]
  returnMetric: ReturnMetric
  riskMetric: RiskMetric
}

/** Values of the selected point, or of all points that lie on top of each other. */
export const RiskReturnReadout: React.FC<RiskReturnReadoutProps> = ({
  points,
  returnMetric,
  riskMetric,
}) => {
  const { t } = useTranslation()
  const sorted = [...points].sort((a, b) => b.returns[returnMetric] - a.returns[returnMetric])
  const hiddenCount = sorted.length - MAX_ROWS

  return (
    <div className="text-xs">
      {sorted.length > 1 && (
        <p className="font-semibold text-slate-900 pb-1.5">
          {t('rr_overlap').replace('{n}', String(sorted.length))}
        </p>
      )}
      <div className="space-y-2">
        {sorted.slice(0, MAX_ROWS).map((point) => (
          <div key={point.id}>
            <p className="flex items-center gap-1.5 font-semibold text-slate-900">
              <PointSwatch color={point.color} isBenchmark={point.isBenchmark} />
              <span className="break-words min-w-0">{point.name}</span>
            </p>
            <dl className="mt-1 space-y-0.5">
              {[
                [t(`rr_${returnMetric}`), point.returns[returnMetric]],
                [t(`rr_${riskMetric}`), point.risks[riskMetric]],
              ].map(([label, value]) => (
                <div key={label} className="flex justify-between gap-4 text-slate-600">
                  <dt>{label}</dt>
                  <dd className="font-mono font-semibold text-slate-900 tabular-nums">
                    {Number(value).toFixed(2)}%
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        ))}
      </div>
      {hiddenCount > 0 && (
        <p className="mt-1.5 text-slate-500">{t('rr_more').replace('{n}', String(hiddenCount))}</p>
      )}
    </div>
  )
}
