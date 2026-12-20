import React from 'react'
import { Profile } from '../types'
import { Edit2, Trash2, Copy, FileText, Sparkles, Landmark } from 'lucide-react'
import { useTranslation } from '../services/i18n'

interface ProfileCardProps {
  profile: Profile
  strategyLabel: string
  hasResults: boolean
  canDelete: boolean
  onEdit: (id: string) => void
  onDelete: (e: React.MouseEvent, id: string) => void
  onCopy: (e: React.MouseEvent, profile: Profile) => void
  onViewDetails: (id: string) => void
  onAutoGenerate: (profile: Profile) => void
}

export const ProfileCard: React.FC<ProfileCardProps> = ({
  profile,
  strategyLabel,
  hasResults,
  canDelete,
  onEdit,
  onDelete,
  onCopy,
  onViewDetails,
  onAutoGenerate,
}) => {
  const { t } = useTranslation()
  const cashWeight = Math.max(0, 100 - profile.config.qqqWeight - profile.config.qldWeight)
  const dcaCashWeight = Math.max(
    0,
    100 - profile.config.contributionQqqWeight - profile.config.contributionQldWeight,
  )

  return (
    <div
      data-testid="profile-card"
      onClick={() => onEdit(profile.id)}
      className="group relative rounded-xl border border-slate-200/90 bg-white shadow-subtle hover:border-slate-300 hover:shadow-card transition-[border-color,box-shadow] duration-150 cursor-pointer overflow-hidden"
    >
      {/* Top Body */}
      <div className="p-3.5">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className="w-2.5 h-2.5 rounded-full flex-shrink-0 ring-2 ring-white shadow-subtle"
              style={{ backgroundColor: profile.color }}
            />
            <div className="min-w-0">
              {/* Preserve exact .font-bold.text-slate-800.text-sm classes for E2E contract */}
              <div className="font-bold text-slate-800 text-sm truncate leading-snug">
                {profile.name}
              </div>
              <div className="text-xs text-slate-500 truncate mt-0.5">{strategyLabel}</div>
            </div>
          </div>

          <div className="flex items-center gap-0.5 flex-shrink-0">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                onEdit(profile.id)
              }}
              className="p-1.5 text-slate-500 hover:text-blue-700 hover:bg-blue-50 rounded-lg transition-colors duration-150"
              title={t('editProfile')}
              aria-label={t('editProfile')}
            >
              <Edit2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={(e) => onCopy(e, profile)}
              className="p-1.5 text-slate-500 hover:text-blue-700 hover:bg-blue-50 rounded-lg transition-colors duration-150"
              title={t('copyProfile')}
              aria-label={t('copyProfile')}
            >
              <Copy className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={!canDelete}
              onClick={(e) => onDelete(e, profile.id)}
              className={`p-1.5 rounded-lg transition-colors duration-150 ${
                canDelete
                  ? 'text-slate-500 hover:text-red-600 hover:bg-red-50'
                  : 'text-slate-300 cursor-not-allowed'
              }`}
              title={t('deleteProfile')}
              aria-label={t('deleteProfile')}
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Visual Allocation Micro-Bar */}
        <div
          className="mt-3 h-1.5 w-full rounded-full bg-slate-100 overflow-hidden flex gap-px"
          aria-hidden="true"
        >
          {profile.config.qqqWeight > 0 && (
            <div className="h-full bg-blue-600" style={{ width: `${profile.config.qqqWeight}%` }} />
          )}
          {profile.config.qldWeight > 0 && (
            <div
              className="h-full bg-violet-600"
              style={{ width: `${profile.config.qldWeight}%` }}
            />
          )}
          {cashWeight > 0 && (
            <div className="h-full bg-emerald-500" style={{ width: `${cashWeight}%` }} />
          )}
        </div>

        {/* Tabular Allocation Summary */}
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-y-1.5 gap-x-2 text-xs">
          <div className="flex items-center gap-1.5 tabular-nums">
            <span className="text-slate-500">{t('initAlloc')}</span>
            <span className="font-mono font-medium text-blue-700">{profile.config.qqqWeight}</span>
            <span className="text-slate-300">/</span>
            <span className="font-mono font-medium text-violet-700">
              {profile.config.qldWeight}
            </span>
            <span className="text-slate-300">/</span>
            <span className="font-mono font-medium text-emerald-700">{Math.round(cashWeight)}</span>
          </div>

          <div className="flex items-center gap-2 tabular-nums">
            <div className="flex items-center gap-1 text-slate-600">
              <span className="text-slate-500">{t('dcaAlloc')}</span>
              <span className="font-mono">
                {profile.config.contributionQqqWeight}/{profile.config.contributionQldWeight}/
                {Math.round(dcaCashWeight)}
              </span>
            </div>

            {profile.config.leverage?.enabled && (
              <span className="inline-flex items-center gap-1 text-amber-800 font-mono font-medium">
                <Landmark className="w-3 h-3 text-amber-700" />
                {profile.config.leverage.maxLtv}%
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Subtle Utility Footer */}
      <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50/70 px-3 py-1.5">
        <div className="flex items-center gap-1">
          {hasResults && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                onViewDetails(profile.id)
              }}
              className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-xs font-medium text-slate-600 hover:text-blue-700 hover:bg-white transition-colors duration-150"
              title={t('viewDetails')}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>{t('details')}</span>
            </button>
          )}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              onAutoGenerate(profile)
            }}
            className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-xs font-medium text-slate-600 hover:text-indigo-700 hover:bg-white transition-colors duration-150"
            title={t('autoGenerate')}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>{t('generate')}</span>
          </button>
        </div>

        <span className="text-xs font-mono text-slate-500 tabular-nums">
          ${Math.round(profile.config.initialCapital).toLocaleString()}
        </span>
      </div>
    </div>
  )
}
