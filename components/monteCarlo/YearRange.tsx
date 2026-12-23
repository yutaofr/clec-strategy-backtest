import React from 'react'
import { useTranslation } from '../../services/i18n'

// Narrow table cells must not split “9–18” across two lines
const NON_BREAKING_DASH = '\u2060–\u2060'

interface YearRangeProps {
  from: number
  to: number
}

export const YearRange: React.FC<YearRangeProps> = ({ from, to }) => {
  const { t } = useTranslation()
  return (
    <>
      {from === to
        ? t('mc_year_label').replace('{n}', String(from))
        : t('mc_ruin_years')
            .replace('{from}', String(from))
            .replace('{to}', String(to))
            .replace('–', NON_BREAKING_DASH)}
    </>
  )
}
