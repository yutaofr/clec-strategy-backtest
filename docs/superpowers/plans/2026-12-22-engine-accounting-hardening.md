# Engine Math & Accounting Hardening Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Harden the backtester's math, dual-valuation accounting (Close for books, Low for LTV solvency), investor-cashflow IRR, balance-sheet reconciliation, and fast-mode execution, backed by an independent invariant auditor and `fast-check` property-based test suite.

**Architecture:** Extract shared pure accounting helpers (`services/accounting.ts`), harden metrics and add a bracketed-bisection cashflow IRR solver (`services/financeMath.ts`), make all five strategies pure and dollar-conservative (`services/strategies.ts`), refactor `runBacktest` (`services/simulationEngine.ts`) to explicit ledger flows with optional `recordEvents: false` parity, reconcile `FinancialReportModal` liabilities with `accruedInterest`, and verify all 8 mathematical invariants via `services/invariants.ts` + `fast-check`.

**Tech Stack:** TypeScript (strict), React 18, Vite, Vitest, `fast-check`, Playwright, Docker + Bun (`docker compose run --rm ...`).

**Spec:** `docs/superpowers/specs/2026-12-22-engine-accounting-hardening-design.md`

## Global Constraints

- **Docker-only execution**: Every dependency install, build, lint/format check, unit test, and Playwright E2E test MUST run inside Docker (`docker compose run --rm test ...`, `docker compose run --rm lint`, `docker compose build app`, `docker compose -f docker-compose.e2e.yml up --abort-on-container-exit --exit-code-from e2e e2e`). Never run `bun install`, `vitest`, `npx`, or host builds directly.
- **TypeScript & Prettier**: Strict mode, zero `any`, no semicolons, single quotes, trailing commas, 2-space indent, 100-char line width.
- **Backwards-compatible public API**: Preserve `runBacktest` (only adding optional 6th argument `options?: SimulationOptions`), `StrategyFunction`, and legacy `calculateIRR` signatures.
- **i18n completeness**: Every new UI label MUST be registered across all 4 locales (`en`, `fr`, `zh-CN`, `zh-TW`) in `services/i18n.tsx`.
- **Raw data immutability**: Do NOT modify `data/qqq-history.json` or `data/qld-history.json`.

## Review Focus

- **Zero initial capital with positive recurring DCA (`initialCapital = 0`, `contributionAmount > 0`)**: Must never produce `NaN` in `CAGR`, `MaxDrawdown`, `Sharpe`, `Beta`, or `IRR`, and must solve a finite real IRR from the actual cashflows. *(Pinned in Task 2 & Task 4)*
- **Non-January start month with yearly DCA (`contributionIntervalMonths = 12`, `yearlyContributionMonth = 12`, e.g., starting `2000-03`)**: `Smart`/`Flexible` `yearInflow` and `simulationEngine` `investorCashFlows` must both register the contribution in December rather than on `monthIndex % 12 === 0`. *(Pinned in Task 3 & Task 4)*
- **Same-month negative-DCA cash dip restored by scheduled rebalance/harvest vs remaining negative at month end**: Must survive when end-of-month cash is `>= -1e-6`, and must trigger bankruptcy when end-of-month cash `< -1e-6` or shares `< -1e-6`. *(Pinned in Task 4)*
- **Leveraged `MATURITY` mode where `accruedInterest` pushes total liability over `maxLtv` (and surviving `MATURITY` balance sheet)**: Both LTV solvency checks and `FinancialReportModal` liabilities must include `debtBalance + accruedInterest`, keeping `Assets(Close) - (debtBalance + accruedInterest) = Equity`. *(Pinned in Task 4 & Task 5)*
- **Single-month backtest (`marketData.length === 1`) and `leverage.enabled = true` with zero collateral (e.g., 100% QLD with `qldPledgeRatio = 0`)**: Must return finite metrics with no borrowing when collateral is 0 and no division-by-zero in `Sharpe` or `LTV`. *(Pinned in Task 4 & Task 6)*

---

## File Structure

| File | Action | Responsibility |
| --- | --- | --- |
| `services/accounting.ts` | Create | Shared pure accounting rules: `ACCOUNTING_EPSILON`, weight normalization, pledge-ratio clamping, effective low-price guard, unified contribution schedule, explicit strategy external flow. |
| `services/financeMath.ts` | Modify | Cashflow-vector IRR (`calculateIRRFromCashFlows` with damped Newton + bisection fallback), backwards-compatible `calculateIRR`, NaN/zero/negative guards across all metrics. |
| `services/strategies.ts` | Modify | Pure immutable cloning, normalized weights, unified `isContributionMonth`, prior-December `endQldVal` → `startQLDVal` continuity, capped dollar-conservative QLD profit selling, Gross Assets (`V_assets` at Close) trade sizing. |
| `types.ts` | Modify | Add `SimulationOptions` (`{ recordEvents?: boolean }`). |
| `services/simulationEngine.ts` | Modify | Explicit ledger pipeline, Close book valuation / Low LTV risk checks, full-precision cash interest, bankruptcy liquidation to zero positions (keeping breaching `ltv`), real-cashflow IRR, fixed `calculateRealValue` arg order, `recordEvents: false` fast path. |
| `services/i18n.tsx` | Modify | Register `loanPrincipal` and `accruedInterest` labels across `en`, `fr`, `zh-CN`, `zh-TW`. |
| `components/FinancialReportModal.tsx` | Modify | Display `loanPrincipal`, `accruedInterest`, and `totalDebt = debtBalance + accruedInterest` across Summary Strip, Balance Sheet, and Journal so `Total Assets - Total Debt === Equity`. |
| `services/invariants.ts` | Create | Standalone pure-function auditor verifying all 8 mathematical & accounting invariants plus input-immutability and fast-mode parity helpers. |
| `services/__tests__/accounting.test.ts` | Create | Unit tests for `services/accounting.ts`. |
| `services/__tests__/invariants.property.test.ts` | Create | `fast-check` property-based tests (all 8 invariants, Low-price & `CAPITALIZED`/`MATURITY` interest monotonicity, analytical `NO_REBALANCE`, `IRR === CAGR`, IRR NPV-root verification, fast-mode parity). |
| `services/__tests__/financeMath.test.ts`, `strategies.test.ts`, `strategies_flexible.test.ts`, `simulationEngine.test.ts`, `cash_bankruptcy.test.ts`, `solvency_scenarios.test.ts` | Modify | Expand unit/regression coverage, fix accidental `maxLtv: 10` fixtures in `simulationEngine.test.ts`, apply Option A for `oklrsz25f` + add Taiwan 433 2.7% (`$27,000`/yr) failing benchmark. |

---

### Task 1: Shared Accounting Primitives (`services/accounting.ts`)

**Files:**
- Create: `services/accounting.ts`
- Test: `services/__tests__/accounting.test.ts`

**Interfaces:**
- Consumes: `AssetConfig`, `MarketDataRow` from `../types`
- Produces:
  - `export const ACCOUNTING_EPSILON = 1e-6`
  - `export interface AllocationWeights { qqq: number; qld: number; cash: number }`
  - `export const normalizeAllocationWeights = (qqqWeight: number, qldWeight: number): AllocationWeights`
  - `export const clampPledgeRatio = (ratio: number | undefined, fallback: number): number`
  - `export const getEffectiveLowPrices = (row: MarketDataRow): { qqqLow: number; qldLow: number }`
  - `export const isContributionMonth = (date: string, monthIndex: number, config: AssetConfig): boolean`
  - `export const getExternalStrategyFlow = (date: string, monthIndex: number, config: AssetConfig): number`

- [ ] **Step 1: Write failing unit tests in `services/__tests__/accounting.test.ts`**

```ts
import { describe, it, expect } from 'vitest'
import {
  ACCOUNTING_EPSILON,
  normalizeAllocationWeights,
  clampPledgeRatio,
  getEffectiveLowPrices,
  isContributionMonth,
  getExternalStrategyFlow,
} from '../accounting'
import { AssetConfig, MarketDataRow } from '../../types'

const baseConfig = (overrides: Partial<AssetConfig> = {}): AssetConfig => ({
  initialCapital: 10000,
  contributionAmount: 1000,
  contributionIntervalMonths: 1,
  yearlyContributionMonth: 12,
  qqqWeight: 60,
  qldWeight: 30,
  contributionQqqWeight: 50,
  contributionQldWeight: 50,
  cashYieldAnnual: 3,
  leverage: {
    enabled: false,
    interestRate: 5,
    qqqPledgeRatio: 0.7,
    qldPledgeRatio: 0,
    cashPledgeRatio: 0.95,
    maxLtv: 100,
    withdrawType: 'FIXED',
    withdrawValue: 0,
    inflationRate: 0,
    interestType: 'CAPITALIZED',
    ltvBasis: 'TOTAL_ASSETS',
  },
  ...overrides,
})

describe('accounting primitives', () => {
  it('exports ACCOUNTING_EPSILON as 1e-6', () => {
    expect(ACCOUNTING_EPSILON).toBe(1e-6)
  })

  it('normalizes valid, negative, and >100% weights so sum === 1', () => {
    expect(normalizeAllocationWeights(60, 30)).toEqual({ qqq: 0.6, qld: 0.3, cash: 0.1 })
    expect(normalizeAllocationWeights(-20, 40)).toEqual({ qqq: 0, qld: 0.4, cash: 0.6 })
    const scaled = normalizeAllocationWeights(80, 40)
    expect(scaled.qqq).toBeCloseTo(2 / 3, 10)
    expect(scaled.qld).toBeCloseTo(1 / 3, 10)
    expect(scaled.cash).toBe(0)
    expect(scaled.qqq + scaled.qld + scaled.cash).toBeCloseTo(1, 12)
  })

  it('clamps pledge ratios into [0, 1] with fallback', () => {
    expect(clampPledgeRatio(undefined, 0.7)).toBe(0.7)
    expect(clampPledgeRatio(-0.2, 0.7)).toBe(0)
    expect(clampPledgeRatio(1.5, 0.7)).toBe(1)
    expect(clampPledgeRatio(0.65, 0.7)).toBe(0.65)
  })

  it('guards low <= close when low exceeds close by rounding noise', () => {
    const row: MarketDataRow = {
      date: '2003-09-01',
      qqqClose: 32,
      qqqLow: 30,
      qldClose: 0.78,
      qldLow: 0.79,
    }
    expect(getEffectiveLowPrices(row)).toEqual({ qqqLow: 30, qldLow: 0.78 })
  })

  it('matches calendar month for yearly contributions regardless of start month', () => {
    const cfg = baseConfig({ contributionIntervalMonths: 12, yearlyContributionMonth: 12 })
    expect(isContributionMonth('2000-03-01', 0, cfg)).toBe(false)
    expect(isContributionMonth('2000-12-01', 9, cfg)).toBe(true)
    expect(isContributionMonth('2001-03-01', 12, cfg)).toBe(false)
    expect(isContributionMonth('2001-12-01', 21, cfg)).toBe(true)
  })

  it('computes explicit external strategy flow for month 0 and contribution months', () => {
    const cfg = baseConfig({
      initialCapital: 50000,
      contributionAmount: -2250,
      contributionIntervalMonths: 3,
    })
    expect(getExternalStrategyFlow('2020-01-01', 0, cfg)).toBe(50000)
    expect(getExternalStrategyFlow('2020-02-01', 1, cfg)).toBe(0)
    expect(getExternalStrategyFlow('2020-04-01', 3, cfg)).toBe(-2250)
  })
})
```

- [ ] **Step 2: Run test in Docker to verify it fails**

Run: `docker compose run --rm test sh -c "bun install && bun run vitest run services/__tests__/accounting.test.ts"`  
Expected: FAIL (cannot resolve `../accounting`).

- [ ] **Step 3: Implement `services/accounting.ts`**

Implement the exact exported constants, interface, and pure functions in `services/accounting.ts`:
- `normalizeAllocationWeights`: clamp both inputs with `Math.max(0, w)`; if `qqq + qld > 100`, scale by `100 / (qqq + qld)` and set `cash = 0`; else `cash = (100 - qqq - qld) / 100`.
- `clampPledgeRatio`: resolve `ratio ?? fallback`, return `Math.min(1, Math.max(0, val))`.
- `getEffectiveLowPrices`: return `{ qqqLow: Math.min(row.qqqLow, row.qqqClose), qldLow: Math.min(row.qldLow, row.qldClose) }`.
- `isContributionMonth`: return `false` when `monthIndex === 0` or `contributionIntervalMonths <= 0`; for `contributionIntervalMonths === 12`, compare `parseInt(date.substring(5, 7), 10) === (config.yearlyContributionMonth || 12)`; otherwise `monthIndex % config.contributionIntervalMonths === 0`.
- `getExternalStrategyFlow`: return `config.initialCapital` for `monthIndex === 0`, `config.contributionAmount` when `isContributionMonth(...)`, else `0`.

- [ ] **Step 4: Run test in Docker to verify it passes**

Run: `docker compose run --rm test sh -c "bun run vitest run services/__tests__/accounting.test.ts"`  
Expected: PASS (all 6 tests pass).

- [ ] **Step 5: Commit**

```bash
git add services/accounting.ts services/__tests__/accounting.test.ts
git commit -m "feat(accounting): add shared pure accounting and schedule primitives"
```

---

### Task 2: Hardened Financial Math & Cashflow IRR (`services/financeMath.ts`)

**Files:**
- Modify: `services/financeMath.ts:1-218`
- Test: `services/__tests__/financeMath.test.ts`

**Interfaces:**
- Consumes: `PortfolioState` from `../types`
- Produces:
  - `export const calculateIRRFromCashFlows = (cashFlows: number[]): number`
  - `export const calculateIRR = (initialInvestment: number, contributionAmount: number, contributionInterval: number, finalValue: number, totalMonths: number): number`
  - Hardened finite-output exports: `calculateCAGR`, `calculateMaxDrawdown`, `calculateSharpeRatio`, `calculateMaxRecoveryTime`, `calculateAnnualReturns`, `calculateRealValue`, `calculateUlcerIndex`

- [ ] **Step 1: Add failing tests to `services/__tests__/financeMath.test.ts`**

Append tests covering:
- `calculateIRRFromCashFlows`:
  - Matches CAGR identically for `[-100, 0, ..., 0, 110]` (12 months -> `10%`).
  - Handles positive interim inflows (leveraged living-expense withdrawals): `[-1000, +100 at t=12, +100 at t=24, +1000 at t=24]` solves to `NPV ≈ 0` (exact ~10% annual IRR).
  - Handles `initialCapital = 0` + positive DCA (`[0, -100, ..., -100, +1200]`) with finite root and `|NPV| < 1e-5`.
  - Handles all-negative / all-zero cashflows cleanly without `NaN` (`-100` if outflows with no inflows, `0` if all zero).
  - Handles extreme loss (`[-1000, 0, ..., 0, 1]` over 120 months) via bisection fallback without `NaN`/`Infinity`.
- `calculateSharpeRatio`: returns finite number (no `NaN`) when `history` transitions to `0 -> 0` after bankruptcy, and returns `0` for `initialCapital = 0` leading zeros.
- `calculateMaxDrawdown`: returns `0` for empty `history` and for all-zero `history` (no `0/0 = NaN`).
- `calculateCAGR`: returns `-100` for `endVal <= 0`, `0` for `startVal <= 0` or `years <= 0` (no `NaN`).
- `calculateRealValue`: returns `nominalValue` when `years <= 0`, and never `NaN`/`Infinity` when `annualInflation <= -100`.

- [ ] **Step 2: Run test in Docker to verify new cases fail**

Run: `docker compose run --rm test sh -c "bun run vitest run services/__tests__/financeMath.test.ts"`  
Expected: FAIL (`calculateIRRFromCashFlows` missing; `calculateSharpeRatio` and `calculateMaxDrawdown` return `NaN` on zero-value bankruptcy history).

- [ ] **Step 3: Implement `calculateIRRFromCashFlows` and harden all metric functions in `services/financeMath.ts`**

Key algorithm details for `calculateIRRFromCashFlows(cashFlows: number[]): number`:
- Check non-zero signs: if no positive flow and no negative flow → `0`; if negative flows exist with no positive flow → `-100`; if positive flows exist with no negative flow → `0`.
- Define `npv(r) = sum(cf[t] / (1 + r)^t)` and `dNpv(r) = sum(-t * cf[t] / (1 + r)^(t + 1))`.
- Damped Newton-Raphson starting at `r = 0.1 / 12` (max 50 iterations, tol `1e-9`): if `|dNpv| < 1e-12`, break to fallback; clamp step so `nextRate > -0.999999` and `nextRate < 1e4`; accept if `|npv(r)| <= 1e-6 * sumAbsCf` or `|nextRate - r| < 1e-9`.
- Bracketed bisection fallback: scan a grid spanning `(-0.9999, 10.0]` (expanding upper bound up to `1000` if needed) to find adjacent `[lo, hi]` with opposite signs of `npv`, bisect 100 iterations to tolerance `1e-10`.
- Annualize `(Math.pow(1 + rate, 12) - 1) * 100`; guard with `Number.isFinite` check.
- Update `calculateIRR` to build the length `totalMonths + 1` cashflow array (matching existing indexing: `cf[0] = -initialInvestment`, `cf[t] = -contributionAmount` for `1 <= t < totalMonths` when `contributionInterval > 0 && t % contributionInterval === 0`, `cf[totalMonths] += finalValue`) and return `calculateIRRFromCashFlows(cf)`.
- Harden `calculateCAGR`, `calculateMaxDrawdown`, `calculateSharpeRatio` (skip `prev <= 0` transitions; require `returns.length >= 2` and `stdDevMonthly > 0`), `calculateRealValue`, `calculateAnnualReturns`, `calculateUlcerIndex`.

- [ ] **Step 4: Run test in Docker to verify it passes**

Run: `docker compose run --rm test sh -c "bun run vitest run services/__tests__/financeMath.test.ts"`  
Expected: PASS (all existing and new tests pass).

- [ ] **Step 5: Commit**

```bash
git add services/financeMath.ts services/__tests__/financeMath.test.ts
git commit -m "fix(math): add robust cashflow IRR solver and guard metrics against NaN"
```

---

### Task 3: Pure, Dollar-Conservative Strategy Functions (`services/strategies.ts`)

**Files:**
- Modify: `services/strategies.ts:1-412`
- Test: `services/__tests__/strategies.test.ts`, `services/__tests__/strategies_flexible.test.ts`

**Interfaces:**
- Consumes: `normalizeAllocationWeights`, `isContributionMonth` from `./accounting`; `AssetConfig`, `MarketDataRow`, `PortfolioState`, `StrategyFunction`, `StrategyType` from `../types`
- Produces: Unchanged exports `strategyNoRebalance`, `strategyRebalance`, `strategySmart`, `strategyFlexible1`, `strategyFlexible2`, `getStrategyByType` (strictly pure, immutable, dollar-conservative, Gross Assets at Close for trade sizing)

- [ ] **Step 1: Add failing tests to `services/__tests__/strategies.test.ts` and `services/__tests__/strategies_flexible.test.ts`**

Add tests pinning:
- **Immutability**: Calling each of the 5 strategies does not mutate `inputState.shares` or `inputState.strategyMemory`.
- **Weight normalization**: `qqqWeight = 80, qldWeight = 40` invests exactly `initialCapital` (not `1.2 * initialCapital`) with `cashBalance = 0`.
- **Yearly contribution alignment on non-January start** *(Review Focus #2)*: Starting `2000-03-01` with `contributionIntervalMonths = 12, yearlyContributionMonth = 12`, `strategySmart` / `strategyFlexible1` / `strategyFlexible2` accumulate `yearInflow` in `2000-12-01` (`monthIndex = 9`), NOT in `2001-03-01` (`monthIndex = 12`).
- **Cross-year `startQLDVal` continuity**: Running `strategySmart` from `2000-12-01` (ending QLD value `$10,000`) into `2001-01-01` (QLD rallies +50% in Jan) sets `memory.startQLDVal = 10000` (prior Dec close value, NOT Jan's `$15,000`), so Jan's rally counts as 2001 profit in `2001-12-01`.
- **Dollar-conservative QLD profit sell**: Even if `yearInflow < 0` makes `profit / 3 > currentQLDVal`, `actualSellAmount` is capped at `currentQLDVal` so `shares.QLD >= 0` and cash/QQQ added equals exact value of QLD shares sold (`ΔCash + ΔQQQ*P_qqq + ΔQLD*P_qld === externalFlow`).

- [ ] **Step 2: Run tests in Docker to verify new tests fail**

Run: `docker compose run --rm test sh -c "bun run vitest run services/__tests__/strategies.test.ts services/__tests__/strategies_flexible.test.ts"`  
Expected: FAIL on immutability, weight normalization, yearly contribution alignment, cross-year `startQLDVal`, and profit-sell conservation.

- [ ] **Step 3: Refactor `services/strategies.ts`**

- Replace local `getAssetAllocation` and `getContributionAllocation` with `normalizeAllocationWeights(...)` from `./accounting`.
- Clone `shares: { ...state.shares }` and `strategyMemory: { ...state.strategyMemory }` in `strategyNoRebalance` (and in all derived strategies) so input `state` is never mutated.
- Use `isContributionMonth(marketData.date, monthIndex, config)` from `./accounting` across `strategyNoRebalance`, `strategySmart`, `strategyFlexible1`, and `strategyFlexible2`.
- Extend internal `StrategyMemory` with `endQldVal?: number`:
  - On new calendar year (`!isFirstMonth && memory.currentYear !== currentYear`), set `memory.startQLDVal = memory.endQldVal ?? state.shares.QLD * marketData.qldClose` and reset `memory.yearInflow = 0`.
  - After month-end rebalancing/trades in `strategySmart`, `strategyFlexible1`, `strategyFlexible2`, store `memory.endQldVal = newState.shares.QLD * marketData.qldClose`.
- For all profit-harvest sells (`strategySmart`, `strategyFlexible1`, `strategyFlexible2`): compute `actualSellAmount = Math.min(profit / 3, currentQLDVal)`, `sharesToSell = actualSellAmount / marketData.qldClose`, deduct `sharesToSell` (clamping `[-1e-12, 0)` dust to `0`), and credit exact `actualSellAmount` to `cashBalance` (or `QQQ` in `Flexible 2` aggressive mode).
- Keep `newState.totalValue` inside strategies as Gross Assets at Close (`V_assets`) for `REBALANCE` and `2%` bear-market sizing per spec §5.1.

- [ ] **Step 4: Run tests in Docker to verify all pass**

Run: `docker compose run --rm test sh -c "bun run vitest run services/__tests__/strategies.test.ts services/__tests__/strategies_flexible.test.ts"`  
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add services/strategies.ts services/__tests__/strategies.test.ts services/__tests__/strategies_flexible.test.ts
git commit -m "fix(strategies): enforce immutability, weight conservation, and cross-year QLD baseline"
```

---

### Task 4: Explicit-Ledger Dual-Valuation Engine (`types.ts`, `services/simulationEngine.ts`)

**Files:**
- Modify: `types.ts:89-117`
- Modify: `services/simulationEngine.ts:1-368`
- Test: `services/__tests__/simulationEngine.test.ts`, `services/__tests__/cash_bankruptcy.test.ts`, `services/__tests__/solvency_scenarios.test.ts`

**Interfaces:**
- Consumes: `ACCOUNTING_EPSILON`, `clampPledgeRatio`, `getEffectiveLowPrices`, `getExternalStrategyFlow` from `./accounting`; `calculateIRRFromCashFlows` & hardened metrics from `./financeMath`; `StrategyFunction` from `../types`
- Produces:
  - `export interface SimulationOptions { recordEvents?: boolean }` in `types.ts`
  - `export const runBacktest = (marketData: MarketDataRow[], strategyFunc: StrategyFunction, config: AssetConfig, strategyName: string, color?: string, options?: SimulationOptions): SimulationResult`

- [ ] **Step 1: Update & add failing tests across `simulationEngine.test.ts`, `cash_bankruptcy.test.ts`, and `solvency_scenarios.test.ts`**

1. In `services/__tests__/simulationEngine.test.ts`:
   - Fix the 6 non-bankruptcy borrowing/LTV/interest fixtures that mistakenly used `maxLtv: 10` (and `createBaseConfig` line 22 `maxLtv: 1, // 100%`) to `maxLtv: 100`.
   - Add tests pinning:
     - Empty `marketData` returns safe empty `SimulationResult` without crashing.
     - Single-month backtest & zero-collateral leverage (`100% QLD`, `qldPledgeRatio = 0`) produce finite metrics and zero borrowing *(Review Focus #5)*.
     - Dual valuation: `ltv` uses `min(low, close)` while `totalValue`, `beta`, and `PERCENT` borrow base use `close`.
     - `calculateRealValue` uses `(finalBalance, inflationRate, years)` — e.g. 10% inflation over 2 years on `$121` yields `$100` (not `$121 / 1.02^10`).
     - `MATURITY` mode triggers bankruptcy when `debtBalance` alone is below `maxLtv` but `debtBalance + accruedInterest` crosses `maxLtv` *(Review Focus #4)*.
     - Explicit journal events include negative-DCA `WITHDRAW` entries and small cash interest `< $0.01` accrues accurately.
     - Investor cash-flow IRR includes leverage borrowing withdrawals as positive inflows (e.g., `$10,000` flat 100% cash at 0% yield with `$1,000` borrowed at t=0 and 0% loan rate gives `IRR = 0%`, not negative!) and honors `yearlyContributionMonth` on non-January start *(Review Focus #1 & #2)*.
     - Zero initial capital + positive monthly DCA produces finite `IRR`, `Sharpe`, `MaxDrawdown`, `CAGR` *(Review Focus #1)*.
     - Bankrupt month liquidates `shares`, `cashBalance`, `debtBalance`, `accruedInterest`, `totalValue`, `beta` to `0` while keeping breaching `ltv`, and `sharpeRatio` is finite (not `NaN`).
     - Fast mode (`{ recordEvents: false }`) leaves `events` empty while matching `recordEvents: true` bit-for-bit on all numeric outputs.
2. In `services/__tests__/cash_bankruptcy.test.ts`:
   - Add test pinning same-month negative DCA that dips cash negative before January `strategyRebalance` restores cash `>= 0` survives, while negative cash remaining `< -1e-6` at month end or negative shares `< -1e-6` from stock-weighted negative DCA triggers bankruptcy *(Review Focus #3)*.
3. In `services/__tests__/solvency_scenarios.test.ts`:
   - Per User Decision (Option A): update `oklrsz25f` expectation to survive (with comment documenting the corrected 2006-12 full-year QLD profit and 2009-03 trough LTV `59.96%`), and add a new Taiwan 433 2.7% (`$27,000`/yr) benchmark profile asserting `isBankrupt === true`.

- [ ] **Step 2: Run engine tests in Docker to verify new tests fail**

Run: `docker compose run --rm test sh -c "bun run vitest run services/__tests__/simulationEngine.test.ts services/__tests__/cash_bankruptcy.test.ts services/__tests__/solvency_scenarios.test.ts"`  
Expected: FAIL on swapped `calculateRealValue`, `Low` vs `Close` valuation, IRR with leverage withdrawals, bankruptcy liquidation/NaN Sharpe, negative shares, fast-mode option, and `oklrsz25f` + 2.7% benchmark.

- [ ] **Step 3: Implement `SimulationOptions` in `types.ts` and refactor `services/simulationEngine.ts`**

Follow Spec §5.3–§5.7 verbatim:
- Handle `marketData.length === 0` immediately with empty `history: []` and zeroed `metrics`.
- `recordEvents = options?.recordEvents ?? true`.
- Clamp pledge ratios via `clampPledgeRatio`.
- Track `investorCashFlows = new Array<number>(marketData.length + 1).fill(0)`.
- Pre-check `isBankrupt`: emit absorbed zero state (`shares: {0,0}, cashBalance: 0, debtBalance: 0, accruedInterest: 0, totalValue: 0, ltv: 0, beta: 0`).
- Phase 1 (Banking, `index > 0`): accrue full-precision `interestEarned` whenever `interestEarned > 0`; service loan interest across `MONTHLY`, `MATURITY`, `CAPITALIZED`.
- Phase 2 (Strategy): capture `sharesBeforeStrat`, call `strategyFunc` with cloned state, compute explicit `externalFlow = getExternalStrategyFlow(dataRow.date, index, config)`, record `investorCashFlows[index] -= externalFlow`, log explicit `DEPOSIT` / `WITHDRAW` and trade events when `recordEvents`.
- Phase 3 (Leverage & Solvency):
  - Compute `totalAssetsClose` and `effectiveCollateralClose` at `qqqClose`/`qldClose`.
  - If `leverage.enabled && isWithdrawalTiming && effectiveCollateralClose > 0`, compute `borrowAmount` (`PERCENT` on `Math.max(0, totalAssetsClose)`, `FIXED` with `Math.pow(1 + inflationRate / 100, Math.floor(index / 12))`), add to `debtBalance`, add `+borrowAmount` to `investorCashFlows[index]`, log `WITHDRAW` + `DEBT_INC` when `recordEvents`.
  - Compute LTV using `getEffectiveLowPrices(dataRow)`: `totalLiability = debtBalance + accruedInterest`, `ltvDenominator = ltvBasis === 'COLLATERAL' ? effectiveCollateralLow : totalAssetsLow`, `ltv = totalLiability <= 0 ? 0 : ltvDenominator > 0 ? (totalLiability / ltvDenominator) * 100 : 9999`. If `ltv > leverage.maxLtv`, mark LTV bankruptcy.
  - End-of-month negative cash (`cashBalance < -ACCOUNTING_EPSILON`) or negative shares (`shares.QQQ < -ACCOUNTING_EPSILON || shares.QLD < -ACCOUNTING_EPSILON`) triggers bankruptcy; clamp `[-ACCOUNTING_EPSILON, 0)` dust to `0`.
  - On bankruptcy trigger: record `bankruptcyDate`, log forensic `INFO` event (keeping `'MARGIN CALL / LIQUIDATION'` and `'BANKRUPTCY: Negative Cash Balance'` substrings), retain breaching `ltv`, and liquidate `shares = { QQQ: 0, QLD: 0 }`, `cashBalance = 0`, `debtBalance = 0`, `accruedInterest = 0`, `totalValue = 0`, `beta = 0`.
- Phase 4 (Book Valuation, when `!isBankrupt`): compute `totalAssetsClose`, `totalValue = Math.max(0, totalAssetsClose - totalLiability)`, `beta = totalValue > 0 ? (qqqValClose * 1 + qldValClose * 2) / totalValue : 0`.
- Post-loop metrics: set `investorCashFlows[marketData.length] = finalState.totalValue`; compute `irr = isBankrupt ? -100 : calculateIRRFromCashFlows(investorCashFlows)`; fix `realFinalBalance = calculateRealValue(finalState.totalValue, config.leverage.inflationRate || 0, years)`.

- [ ] **Step 4: Run all engine & benchmark tests in Docker to verify they pass**

Run: `docker compose run --rm test sh -c "bun run vitest run services/__tests__/simulationEngine.test.ts services/__tests__/cash_bankruptcy.test.ts services/__tests__/solvency_scenarios.test.ts"`  
Expected: PASS (verify `hmky3xsko`, `j6nutxp60`, `2`, `3n492d5zo`, `6qrqgep01`, `oklrsz25f`, and new 2.7% benchmark all pass cleanly).

- [ ] **Step 5: Commit**

```bash
git add types.ts services/simulationEngine.ts services/__tests__/simulationEngine.test.ts services/__tests__/cash_bankruptcy.test.ts services/__tests__/solvency_scenarios.test.ts
git commit -m "feat(engine): implement explicit-ledger dual-valuation accounting and real-cashflow IRR"
```

---

### Task 5: Balance Sheet Reconciliation in Financial Report (`services/i18n.tsx`, `components/FinancialReportModal.tsx`)

**Files:**
- Modify: `services/accounting.ts` (add `BalanceSheetRow` and `computeBalanceSheetRow`)
- Modify: `services/i18n.tsx` (export `dictionaries`; add `loanPrincipal` and `accruedInterest` across all 4 locales: `en`, `fr`, `zh-CN`, `zh-TW`)
- Modify: `components/FinancialReportModal.tsx:82-270`
- Test: `services/__tests__/financialReport.test.ts` (Create)

**Interfaces:**
- Consumes: `SimulationResult`, `PortfolioState`, `MarketDataRow` from `../types`
- Produces:
  - `export interface BalanceSheetRow { qqqVal: number; qldVal: number; totalAssets: number; principalDebt: number; accruedInterest: number; totalLiabilities: number; equity: number }` in `services/accounting.ts`
  - `export const computeBalanceSheetRow = (state: PortfolioState, marketRow: MarketDataRow | undefined): BalanceSheetRow` in `services/accounting.ts`
  - `export const dictionaries: Record<Language, Translations>` in `services/i18n.tsx` with `loanPrincipal` and `accruedInterest` in `en`, `fr`, `zh-CN`, `zh-TW`

- [ ] **Step 1: Write failing unit tests in `services/__tests__/financialReport.test.ts`**

Test `computeBalanceSheetRow` across:
- Surviving `MATURITY` state with `debtBalance > 0` and `accruedInterest > 0`: verifies `totalLiabilities === debtBalance + accruedInterest` and `totalAssets - totalLiabilities === equity` *(Review Focus #4)*.
- Bankrupt liquidated state: verifies `totalAssets === 0`, `totalLiabilities === 0`, `equity === 0`.
- Verify `loanPrincipal` and `accruedInterest` keys are non-empty strings in all 4 locales in `services/i18n.tsx`.

- [ ] **Step 2: Run test in Docker to verify it fails**

Run: `docker compose run --rm test sh -c "bun run vitest run services/__tests__/financialReport.test.ts"`  
Expected: FAIL (`computeBalanceSheetRow` not exported / i18n keys missing).

- [ ] **Step 3: Update `services/i18n.tsx` and `components/FinancialReportModal.tsx`**

- Export `dictionaries` from `services/i18n.tsx` and add `loanPrincipal` and `accruedInterest` to `en`, `fr`, `zh-CN`, `zh-TW`:
  - `en`: `loanPrincipal: 'Loan Principal'`, `accruedInterest: 'Accrued Interest'`
  - `fr`: `loanPrincipal: 'Principal du prêt'`, `accruedInterest: 'Intérêts courus'`
  - `zh-CN`: `loanPrincipal: '借款本金'`, `accruedInterest: '应计未付利息'`
  - `zh-TW`: `loanPrincipal: '借款本金'`, `accruedInterest: '應計未付利息'`
- Implement `computeBalanceSheetRow` in `services/accounting.ts` and import it in `components/FinancialReportModal.tsx`:
  - Summary strip `Final Debt`: `latestState.debtBalance + latestState.accruedInterest`.
  - Balance Sheet liabilities section: show `loanPrincipal` (`row.principalDebt`), show `accruedInterest` row whenever `row.accruedInterest > 0`, and show `totalDebt` (`row.totalLiabilities`).
  - Journal table `Total Debt` column: `state.debtBalance + state.accruedInterest`.

- [ ] **Step 4: Run tests in Docker to verify they pass**

Run: `docker compose run --rm test sh -c "bun run vitest run services/__tests__/financialReport.test.ts services/__tests__/i18n.test.ts"`  
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add services/i18n.tsx components/FinancialReportModal.tsx services/accounting.ts services/__tests__/financialReport.test.ts
git commit -m "fix(report): reconcile balance sheet liabilities with accrued interest"
```

---

### Task 6: Invariant Auditor (`services/invariants.ts`), `fast-check` Property Suite, & Full Verification

**Files:**
- Modify: `package.json` & `bun.lock` (install `fast-check` devDependency inside Docker)
- Create: `services/invariants.ts`
- Create: `services/__tests__/invariants.property.test.ts`

**Interfaces:**
- Consumes: `runBacktest` from `./simulationEngine`; `getStrategyByType` from `./strategies`; `ACCOUNTING_EPSILON`, `clampPledgeRatio`, `getEffectiveLowPrices`, `getExternalStrategyFlow` from `./accounting`; `calculateCAGR` from `./financeMath`; `AssetConfig`, `MarketDataRow`, `SimulationResult`, `StrategyType` from `../types`
- Produces:
  - `export interface InvariantViolation { code: string; monthIndex?: number; message: string }`
  - `export const auditSimulationResult = (marketData: MarketDataRow[], config: AssetConfig, result: SimulationResult): InvariantViolation[]`
  - `export const assertBitIdenticalFastMode = (fullResult: SimulationResult, fastResult: SimulationResult): InvariantViolation[]`

- [ ] **Step 1: Install `fast-check` inside Docker**

Run: `docker compose run --rm test sh -c "bun add -d fast-check"`  
Expected: `fast-check` added to `devDependencies` in `package.json` and `bun.lock`.

- [ ] **Step 2: Implement `services/invariants.ts` and write `services/__tests__/invariants.property.test.ts`**

`auditSimulationResult` checks all 8 spec invariants:
1. `LENGTH_MISMATCH`: `result.history.length === marketData.length`.
2. `NON_FINITE`: every numeric field in every `PortfolioState` and every field in `result.metrics` satisfies `Number.isFinite`.
3. `NEGATIVE_BALANCE`: every `shares.QQQ`, `shares.QLD`, `cashBalance`, `debtBalance`, `accruedInterest`, `totalValue`, `ltv`, `beta` is `>= 0`.
4. `BALANCE_SHEET_IDENTITY`: surviving months satisfy `|totalValue - Math.max(0, Assets_Close - (debtBalance + accruedInterest))| <= 1e-5 * Math.max(1, Assets_Close)`; bankrupt months have zeroed positions & liabilities.
5. `NET_WORTH_BRIDGE`: for every consecutive pair of surviving months `(t-1, t)` with non-clamped equity, independently recompute `CashInterest_t`, `DebtInterest_t`, `ExternalFlow_t`, and `Borrow_t` from `(prevState, state, marketData[t], config)` (so auditing works identically for both `recordEvents: true` and `recordEvents: false`) and verify:
   `|(E_t - E_{t-1}) - (MarketPnL_t + CashInterest_t - DebtInterest_t + ExternalFlow_t - Borrow_t)| <= 1e-5 * scale`.
6. `LTV_SOLVENCY`: every surviving leveraged month has `ltv(effectiveLow) <= maxLtv + 1e-6` and matches stored `state.ltv`; LTV-triggered bankruptcy month has `state.ltv > maxLtv`.
7. `BANKRUPTCY_ABSORPTION`: `result.isBankrupt` matches existence of bankruptcy month `t*`, `result.bankruptcyDate === marketData[t*].date`, and every `t > t*` remains zeroed with `ltv === 0`.
8. `assertBitIdenticalFastMode`: compares every numeric state field in `history`, `isBankrupt`, `bankruptcyDate`, and every field in `metrics` using `Object.is` (or exact `===` handling `-0`/`+0`).

`services/__tests__/invariants.property.test.ts` uses `fast-check` (`numRuns: 200` for general suite, `numRuns: 100` for differential/monotonicity suites) to verify:
- **All 8 invariants + input immutability + fast-mode parity** across arbitrary valid configs (all 5 `StrategyType`, all 3 `interestType`, both `ltvBasis`, positive/zero/negative DCA, monthly/quarterly/yearly intervals, varied `yearlyContributionMonth`, weight sums including `> 100%`, single-month and multi-year horizons, and `MARKET_DATA` real historical slices) *(includes Review Focus #5)*.
- **Low-price stress monotonicity**: lowering `qqqLow`/`qldLow` while holding `Close` fixed never decreases `ltv` on surviving runs and never turns bankruptcy into survival.
- **Interest-rate monotonicity** *(Spec §5.8)*: under `FIXED` withdrawals and `CAPITALIZED` / `MATURITY` modes (all 5 strategies), raising `interestRate` never decreases `debtBalance + accruedInterest` on surviving runs and never turns bankruptcy into survival.
- **Closed-form `NO_REBALANCE` analytical check**: with `cashYieldAnnual = 0`, `contributionAmount = 0`, `leverage.enabled = false`, `finalBalance` equals `initialCapital * (w_qqq * P_qqq,T / P_qqq,0 + w_qld * P_qld,T / P_qld,0 + w_cash)` within `1e-5 * scale`.
- **IRR analytical checks**: zero interim cashflows (`contributionAmount = 0`, no borrowing, surviving) satisfy `|IRR - CAGR| < 1e-4`; surviving runs with mixed-sign investor cashflows satisfy `|NPV(cashFlows, monthlyRate)| <= 1e-4 * sum(|cf|)`.
- **Real historical full-dataset audit**: run all 5 strategies × both leveraged and unleveraged configs on full `MARKET_DATA` (`2000-03` to `2026-11`) and assert `auditSimulationResult(...)` returns `[]`.

- [ ] **Step 3: Run the property-based test suite in Docker**

Run: `docker compose run --rm test sh -c "bun run vitest run services/__tests__/invariants.property.test.ts"`  
Expected: PASS (0 invariant violations across all generated cases and real historical data).

- [ ] **Step 4: Run full verification suite in Docker (build + lint/format + all unit tests + all Playwright E2E tests)**

Run sequentially in Docker:
1. `docker compose run --rm lint` → Expected: 0 ESLint errors/warnings, Prettier check passes.
2. `docker compose run --rm test` → Expected: All Vitest unit & property tests PASS.
3. `docker compose build app` → Expected: `tsc && vite build` succeeds inside Docker image.
4. `docker compose -f docker-compose.e2e.yml up --build --abort-on-container-exit --exit-code-from e2e e2e` (and clean up with `docker compose -f docker-compose.e2e.yml down`) → Expected: All Playwright E2E specs PASS.

- [ ] **Step 5: Commit**

```bash
git add package.json bun.lock services/invariants.ts services/__tests__/invariants.property.test.ts
git commit -m "test(invariants): add accounting invariant auditor and fast-check property suite"
```
