import { AssetConfig, Profile } from '../types'

const roundCents = (value: number): number => Math.round(value * 100) / 100

/**
 * Up to version 1.6 a withdrawal was a negative contribution. Quarterly amounts become monthly
 * ones; yearly withdrawals now happen in January.
 */
const migrateConfig = (config: AssetConfig): AssetConfig => {
  if (!(config.contributionAmount < 0)) return config

  const interval = config.contributionIntervalMonths
  const amount = -config.contributionAmount
  const isYearly = interval === 12
  const monthlyAmount = interval > 0 ? roundCents(amount / interval) : 0
  return {
    ...config,
    contributionAmount: 0,
    withdrawalAmount: isYearly ? amount : monthlyAmount,
    withdrawalIntervalMonths: isYearly ? 12 : 1,
  }
}

/** For profiles read from the browser or a file. Returns `profiles` itself if all are current. */
export const migrateProfiles = (profiles: Profile[]): Profile[] => {
  const migrated = profiles.map((profile) => {
    const config = profile.config && migrateConfig(profile.config)
    return config === profile.config ? profile : { ...profile, config }
  })
  return migrated.some((profile, index) => profile !== profiles[index]) ? migrated : profiles
}

const PROFILES_KEY = 'app_profiles'
const PROFILES_BACKUP_KEY = 'app_profiles_before_1.7'

/** The profiles saved in this browser, or null. Keeps a copy of what it had to convert. */
export const loadSavedProfiles = (
  storage: Pick<Storage, 'getItem' | 'setItem'>,
): Profile[] | null => {
  const saved = storage.getItem(PROFILES_KEY)
  if (!saved) return null
  try {
    const profiles: Profile[] = JSON.parse(saved)
    const migrated = migrateProfiles(profiles)
    if (migrated !== profiles) {
      try {
        storage.setItem(PROFILES_BACKUP_KEY, saved)
      } catch (e) {
        console.error('Failed to back up profiles:', e)
      }
    }
    return migrated
  } catch (e) {
    console.error('Failed to parse saved profiles:', e)
    return null
  }
}
