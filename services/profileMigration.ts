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

/** Returns `values` itself when none of `keys` holds a negative number. */
const withoutNegatives = <T extends object>(values: T, keys: (keyof T)[]): T => {
  const negative = keys.filter((key) => Number(values[key]) < 0)
  if (negative.length === 0) return values
  return { ...values, ...Object.fromEntries(negative.map((key) => [key, 0])) }
}

/** The editor takes no negative amounts or rates, but a file or an older version may hold some. */
const removeNegatives = (config: AssetConfig): AssetConfig => {
  const cleaned = withoutNegatives(config, [
    'initialCapital',
    'withdrawalAmount',
    'cashYieldAnnual',
    'annualExpenseAmount',
    'cashCoverageYears',
  ])
  if (!config.leverage) return cleaned
  const leverage = withoutNegatives(config.leverage, [
    'interestRate',
    'withdrawValue',
    'inflationRate',
  ])
  return leverage === config.leverage ? cleaned : { ...cleaned, leverage }
}

/** For profiles read from the browser or a file. Returns `profiles` itself if all are current. */
export const migrateProfiles = (profiles: Profile[]): Profile[] => {
  const migrated = profiles.map((profile) => {
    const config = profile.config && removeNegatives(migrateConfig(profile.config))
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
    // The first copy is the oldest, so it is the one to keep
    if (migrated !== profiles && storage.getItem(PROFILES_BACKUP_KEY) === null) {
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
