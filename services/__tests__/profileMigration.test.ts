import { describe, expect, it, vi } from 'vitest'
import { AssetConfig, Profile } from '../../types'
import { loadSavedProfiles, migrateProfiles } from '../profileMigration'

const profileOf = (overrides: Partial<AssetConfig>): Profile => ({
  id: '1',
  name: 'Plan',
  color: '#2563eb',
  strategyType: 'SMART',
  config: {
    initialCapital: 1_000_000,
    contributionAmount: 0,
    contributionIntervalMonths: 1,
    yearlyContributionMonth: 12,
    qqqWeight: 40,
    qldWeight: 30,
    contributionQqqWeight: 100,
    contributionQldWeight: 0,
    cashYieldAnnual: 2,
    leverage: {
      enabled: false,
      interestRate: 5,
      qqqPledgeRatio: 0.7,
      qldPledgeRatio: 0,
      cashPledgeRatio: 0.95,
      maxLtv: 100,
      withdrawType: 'PERCENT',
      withdrawValue: 2,
      inflationRate: 0,
      interestType: 'CAPITALIZED',
      ltvBasis: 'TOTAL_ASSETS',
    },
    ...overrides,
  },
})

describe('migrateProfiles', () => {
  it.each([
    ['monthly', 1, -2000, 2000, 1],
    ['quarterly', 3, -1000, 333.33, 1],
    ['yearly', 12, -24000, 24000, 12],
    ['switched off', 0, -2000, 0, 1],
  ])('turns a %s negative contribution into a withdrawal', (_, every, old, amount, interval) => {
    const profile = profileOf({ contributionAmount: old, contributionIntervalMonths: every })
    const [migrated] = migrateProfiles([profile])
    expect(migrated).toEqual({
      ...profile,
      config: {
        ...profile.config,
        contributionAmount: 0,
        withdrawalAmount: amount,
        withdrawalIntervalMonths: interval,
      },
    })
    expect(profile.config.contributionAmount).toBe(old)
  })

  it('sets amounts and rates that cannot be negative to 0', () => {
    const profile = profileOf({
      initialCapital: -1000,
      withdrawalAmount: -500,
      cashYieldAnnual: -3,
      annualExpenseAmount: -1,
      cashCoverageYears: -1,
    })
    const { leverage } = profile.config
    profile.config.leverage = {
      ...leverage,
      interestRate: -5,
      withdrawValue: -2,
      inflationRate: -1,
    }
    const [{ config }] = migrateProfiles([profile])
    expect(config).toEqual({
      ...profile.config,
      initialCapital: 0,
      withdrawalAmount: 0,
      cashYieldAnnual: 0,
      annualExpenseAmount: 0,
      cashCoverageYears: 0,
      leverage: { ...leverage, interestRate: 0, withdrawValue: 0, inflationRate: 0 },
    })
  })

  it('leaves contributions and converted profiles alone', () => {
    const current = [profileOf({ contributionAmount: 5000 }), profileOf({ withdrawalAmount: 2000 })]
    expect(migrateProfiles(current)).toBe(current)

    const once = migrateProfiles([profileOf({ contributionAmount: -2000 }), ...current])
    expect(once.slice(1)).toEqual(current)
    expect(migrateProfiles(once)).toBe(once)
  })
})

describe('loadSavedProfiles', () => {
  const storageWith = (saved: string | null) => {
    const items = new Map(saved === null ? [] : [['app_profiles', saved]])
    return {
      items,
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => void items.set(key, value),
    }
  }

  it('keeps a copy of the profiles it converts', () => {
    const saved = JSON.stringify([profileOf({ contributionAmount: -2000 })])
    const storage = storageWith(saved)
    expect(loadSavedProfiles(storage)?.[0].config.withdrawalAmount).toBe(2000)
    expect(storage.items.get('app_profiles_before_1.7')).toBe(saved)
  })

  it('never replaces an earlier copy', () => {
    const storage = storageWith(JSON.stringify([profileOf({ initialCapital: -1 })]))
    storage.items.set('app_profiles_before_1.7', 'first copy')
    expect(loadSavedProfiles(storage)?.[0].config.initialCapital).toBe(0)
    expect(storage.items.get('app_profiles_before_1.7')).toBe('first copy')
  })

  it('does not write anything when there is nothing to convert', () => {
    const profiles = [profileOf({ contributionAmount: 5000 })]
    const storage = storageWith(JSON.stringify(profiles))
    expect(loadSavedProfiles(storage)).toEqual(profiles)
    expect(storage.items.size).toBe(1)
  })

  it('still loads the profiles when the copy cannot be stored', () => {
    vi.spyOn(console, 'error').mockImplementationOnce(() => {})
    const storage = {
      getItem: (key: string) =>
        key === 'app_profiles' ? JSON.stringify([profileOf({ contributionAmount: -2000 })]) : null,
      setItem: () => {
        throw new Error('full')
      },
    }
    expect(loadSavedProfiles(storage)?.[0].config.withdrawalAmount).toBe(2000)
  })

  it('returns null when nothing usable is saved', () => {
    vi.spyOn(console, 'error').mockImplementationOnce(() => {})
    expect(loadSavedProfiles(storageWith(null))).toBeNull()
    expect(loadSavedProfiles(storageWith('{broken'))).toBeNull()
  })
})
