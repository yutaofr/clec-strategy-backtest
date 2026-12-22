# Engine Math & Accounting Hardening Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (selected by user; execute all 6 tasks strictly sequentially, never in parallel). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Harden the backtester's math, `N - 1` elapsed-time annualization, dual-valuation accounting (Close for books, Low for LTV solvency), investor-cashflow IRR, balance-sheet reconciliation, and fast-mode execution, backed by an independent invariant auditor (with negative tampering tests) and `fast-check` property-based test suite.

**Architecture:** Extract shared pure accounting helpers (`services/accounting.ts`), harden metrics and add an NPV-residual cashflow IRR solver (`services/financeMath.ts`), make all five strategies pure and dollar-conservative (`services/strategies.ts`), refactor `runBacktest` (`services/simulationEngine.ts`) to explicit ledger flows with `N - 1` horizon and `recordEvents: false` parity, reconcile `FinancialReportModal` liabilities and update math-model cashflow disclosures (`services/i18n.tsx`), and verify all 8 mathematical invariants at `1e-9` relative tolerance via an independent `services/invariants.ts` auditor + `fast-check`.

**Tech Stack:** TypeScript (strict), React 18, Vite, Vitest, `fast-check`, Playwright, Docker + Bun (`docker compose run --rm ...`).

**Spec:** `docs/superpowers/specs/2026-12-22-engine-accounting-hardening-design.md`

## Global Constraints

- **Docker-only execution with fresh `bun install`**: Every dependency install, build, lint/format check, unit test, and Playwright E2E test MUST run inside Docker. Because `docker-compose.yml` mounts an anonymous `/app/node_modules` volume, EVERY custom `docker compose run --rm test sh -c "..."` command MUST start with `bun install &&`. Never run `bun install`, `vitest`, `npx`, or host builds directly.
- **Full unit suite and lint before every commit**: Every task MUST pass both `docker compose run --rm test` (full unit suite) and `docker compose run --rm lint` (`eslint` + `prettier --check .`) before committing so every commit on the branch stays 100% green and formatted.
- **Strict sequential execution**: Execute Tasks 1 → 2 → 3 → 4 → 5 → 6 strictly in order, one task at a time (no parallel task execution).
- **TypeScript & Prettier**: Strict mode, zero `any`, no semicolons, single quotes, trailing commas, 2-space indent, 100-char line width. All code and Markdown files must pass `docker compose run --rm lint` (`eslint` + `prettier --check .`).
- **Backwards-compatible public API**: Preserve `runBacktest` (only adding optional 6th argument `options?: SimulationOptions`), `StrategyFunction`, and legacy `calculateIRR` signatures.
- **`N - 1` elapsed-time rule**: `elapsedMonths = Math.max(0, marketData.length - 1)`, `years = elapsedMonths / 12` across `CAGR`, `realFinalBalance`, and `IRR`. Terminal equity merges with any final-month deposit/withdrawal at `t = N - 1`. Single-snapshot (`N = 1`) returns `0%` for both `CAGR` and `IRR` (never `NaN`). Compare `IRR` vs `CAGR` using relative tolerance `Math.abs(irr - cagr) <= 1e-6 * Math.max(1, Math.abs(cagr))`, never strict `===`.
- **Account-equity risk metric disclosure**: Keep `MaxDrawdown`, `SharpeRatio`, `UlcerIndex`, `MaxRecoveryMonths`, and `AnnualReturns` on account net equity in Phase 1 (TWR Unit NAV deferred to the pre-Monte-Carlo step), and disclose this in `services/i18n.tsx` across all 4 locales.
- **i18n completeness**: Every new or updated UI label MUST cover all 4 locales (`en`, `fr`, `zh-CN`, `zh-TW`) in `services/i18n.tsx`.
- **Raw data immutability**: Do NOT modify `data/qqq-history.json` or `data/qld-history.json`.

## Review Focus

- **Zero initial capital with positive recurring DCA (`initialCapital = 0`, `contributionAmount > 0`)**: Must never produce `NaN` in `CAGR`, `MaxDrawdown`, `Sharpe`, `Beta`, or `IRR`, and must solve a finite real IRR from the actual cashflows. _(Pinned in Task 2 & Task 4)_
- **Non-January start month with yearly DCA (`contributionIntervalMonths = 12`, `yearlyContributionMonth = 12`, e.g., starting `2000-03`)**: `Smart`/`Flexible` `yearInflow` and `simulationEngine` `investorCashFlows` must both register the contribution in December rather than on `monthIndex % 12 === 0`, and any final-month DCA/withdrawal must merge cleanly with terminal equity at `t = N - 1`. _(Pinned in Task 3 & Task 4)_
- **Same-month negative-DCA cash dip restored by scheduled rebalance/harvest vs remaining negative at month end**: Must survive when end-of-month cash is `>= -1e-6`, and must trigger bankruptcy when end-of-month cash `< -1e-6` or shares `< -1e-6`. _(Pinned in Task 4)_
- **Month-0 bankruptcy & leveraged `MATURITY` mode**: Month-0 bankruptcy must report `maxDrawdown = 100`, `calmarRatio = -100`, `cagr = -100`, `irr = -100`, `painIndex = 100`, `worstYearReturn = -100`, finite `sharpeRatio`; `MATURITY` LTV and `FinancialReportModal` liabilities must both include `debtBalance + accruedInterest`. _(Pinned in Task 4 & Task 5)_
- **Single-month backtest (`N = 1`) and `leverage.enabled = true` with zero collateral (e.g., 100% QLD with `qldPledgeRatio = 0`)**: `N = 1` must return `CAGR = 0`, `IRR = 0`, `Sharpe = 0` with no `NaN`; zero collateral must prevent borrowing and produce finite metrics. _(Pinned in Task 2, Task 4 & Task 6)_

---

## File Structure

| File                                                                                                                                                                               | Action | Responsibility                                                                                                                                                                                                                                                                                                                                                                                                     |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `services/accounting.ts`                                                                                                                                                           | Create | Shared pure accounting rules: `ACCOUNTING_EPSILON`, weight normalization, pledge-ratio clamping, effective low-price guard, unified contribution schedule, explicit strategy external flow, `computeBalanceSheetRow`.                                                                                                                                                                                              |
| `services/financeMath.ts`                                                                                                                                                          | Modify | Cashflow-vector IRR (`calculateIRRFromCashFlows` with discounted-scale NPV-residual convergence + NaN/Infinity-safe bracketed bisection fallback), backwards-compatible `calculateIRR`, NaN/zero/negative guards across all metrics.                                                                                                                                                                               |
| `services/strategies.ts`                                                                                                                                                           | Modify | Pure immutable cloning, normalized weights, unified `isContributionMonth`, prior-December `endQldVal` → `startQLDVal` continuity, clamped dollar-conservative QLD profit selling, Gross Assets (`V_assets` at Close) trade sizing.                                                                                                                                                                                 |
| `types.ts`                                                                                                                                                                         | Modify | Add `SimulationOptions` (`{ recordEvents?: boolean }`), `BankruptcyReason`, and `bankruptcyReason` on `SimulationResult`.                                                                                                                                                                                                                                                                                          |
| `services/simulationEngine.ts`                                                                                                                                                     | Modify | Explicit ledger pipeline, `N - 1` elapsed-time horizon, Close book valuation / Low LTV risk checks, full-precision cash interest, Month-0 & general bankruptcy metrics (`maxDrawdown = 100`, `calmarRatio = -100`), `bankruptcyReason`, liquidation to zero positions (keeping breaching `ltv`), real-cashflow IRR with merged `t = N - 1`, fixed `calculateRealValue` arg order, `recordEvents: false` fast path. |
| `services/i18n.tsx`                                                                                                                                                                | Modify | Export `dictionaries`; register `loanPrincipal` and `accruedInterest` and append account-equity cashflow scope note to `math_dd_expl`, `math_sharpe_expl`, `math_pain_expl` across `en`, `fr`, `zh-CN`, `zh-TW`.                                                                                                                                                                                                   |
| `components/FinancialReportModal.tsx`                                                                                                                                              | Modify | Display `loanPrincipal`, `accruedInterest`, and `totalDebt = debtBalance + accruedInterest` across Summary Strip, Balance Sheet, and Journal so `Total Assets - Total Debt === Equity`.                                                                                                                                                                                                                            |
| `services/invariants.ts`                                                                                                                                                           | Create | Standalone independent auditor (recomputes contribution calendar & external flows independently without importing `services/accounting.ts` schedule helpers) verifying all 8 invariants (including Month-0 initial equity) at `1e-9` relative + `1e-9` absolute tolerance, plus fast-mode bit-identical parity check.                                                                                              |
| `services/__tests__/accounting.test.ts`                                                                                                                                            | Create | Unit tests for `services/accounting.ts`.                                                                                                                                                                                                                                                                                                                                                                           |
| `services/__tests__/financialReport.test.ts`                                                                                                                                       | Create | Unit tests for `computeBalanceSheetRow` and 4-locale i18n keys/disclosures.                                                                                                                                                                                                                                                                                                                                        |
| `services/__tests__/invariants.test.ts`                                                                                                                                            | Create | Negative/tampering unit tests proving `auditSimulationResult` catches mutated Month-0 equity, cash, interest, debt, length, `NaN`, negative holdings, and post-bankruptcy leakage with exact error codes.                                                                                                                                                                                                          |
| `services/__tests__/invariants.property.test.ts`                                                                                                                                   | Create | `fast-check` property-based tests (all 8 invariants at `1e-9` tolerance, Low-price & `CAPITALIZED`/`MATURITY` interest monotonicity, analytical `NO_REBALANCE`, relative `IRR` vs `CAGR` tolerance, discounted-scale IRR NPV-root verification, fast-mode parity).                                                                                                                                                 |
| `services/__tests__/financeMath.test.ts`, `strategies.test.ts`, `strategies_flexible.test.ts`, `solvency_scenarios.test.ts`, `simulationEngine.test.ts`, `cash_bankruptcy.test.ts` | Modify | Expand unit/regression coverage, update `oklrsz25f`, rename `hmky3xsko`, and add Taiwan 433 2.7% (`$27,000`/yr) failing benchmark in Task 3, fix 7 accidental `maxLtv: 10` fixtures (+ `createBaseConfig`'s `maxLtv: 1`) and add Month-0 / `N - 1` / `N = 1` / `bankruptcyReason` tests in Task 4.                                                                                                                 |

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

Test:

- `ACCOUNTING_EPSILON === 1e-6`.
- `normalizeAllocationWeights`: `(60, 30) -> {0.6, 0.3, 0.1}`, `(-20, 40) -> {0, 0.4, 0.6}`, `(80, 40) -> {2/3, 1/3, 0}` with sum `=== 1`.
- `clampPledgeRatio`: `undefined -> fallback`, `-0.2 -> 0`, `1.5 -> 1`, `0.65 -> 0.65`.
- `getEffectiveLowPrices`: `{ qqqClose: 32, qqqLow: 30, qldClose: 0.78, qldLow: 0.79 } -> { qqqLow: 30, qldLow: 0.78 }`.
- `isContributionMonth`: non-January start `2000-03-01` with `contributionIntervalMonths = 12, yearlyContributionMonth = 12` returns `false` at `index = 0` (`2000-03-01`), `true` at `index = 9` (`2000-12-01`), `false` at `index = 12` (`2001-03-01`), `true` at `index = 21` (`2001-12-01`).
- `getExternalStrategyFlow`: returns `initialCapital` at `index = 0`, `contributionAmount` on contribution months (including negative values), and `0` otherwise.

- [ ] **Step 2: Run targeted test in Docker to verify it fails**

Run: `docker compose run --rm test sh -c "bun install && bun run vitest run services/__tests__/accounting.test.ts"`  
Expected: FAIL (cannot resolve `../accounting`).

- [ ] **Step 3: Implement `services/accounting.ts`**

Implement the exact exported constants, interface, and pure functions in `services/accounting.ts`:

- `normalizeAllocationWeights`: clamp both inputs with `Math.max(0, w)`; if `qqq + qld > 100`, scale by `100 / (qqq + qld)` and set `cash = 0`; else `cash = (100 - qqq - qld) / 100`.
- `clampPledgeRatio`: resolve `ratio ?? fallback`, return `Math.min(1, Math.max(0, val))`.
- `getEffectiveLowPrices`: return `{ qqqLow: Math.min(row.qqqLow, row.qqqClose), qldLow: Math.min(row.qldLow, row.qldClose) }`.
- `isContributionMonth`: return `false` when `monthIndex === 0` or `contributionIntervalMonths <= 0`; for `contributionIntervalMonths === 12`, compare `parseInt(date.substring(5, 7), 10) === (config.yearlyContributionMonth || 12)`; otherwise `monthIndex % config.contributionIntervalMonths === 0`.
- `getExternalStrategyFlow`: return `config.initialCapital` for `monthIndex === 0`, `config.contributionAmount` when `isContributionMonth(...)`, else `0`.

- [ ] **Step 4: Run targeted test, full unit test suite, and lint in Docker**

Run: `docker compose run --rm test sh -c "bun install && bun run vitest run services/__tests__/accounting.test.ts" && docker compose run --rm test && docker compose run --rm lint`  
Expected: PASS (all new and existing tests, ESLint, and Prettier pass).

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
  - Returns `0` (never `NaN`) for `[]` and single-element `[-100]` (`N = 1`) _(Review Focus #5)_.
  - 12 snapshots with +1%/mo growth (`[-100, 0, ..., 0, 100 * 1.01^11]`, length 12, `elapsedMonths = 11`): returns `12.6825%` (`(1.01^12 - 1) * 100`, matching CAGR within `1e-6 * Math.max(1, Math.abs(cagr))`).
  - Merged final-month deposit/withdrawal + terminal equity at `t = N - 1` (`[0, -10, ..., -10, -10 + 110]` over 12 rows): returns `0%`.
  - Positive interim inflows (leveraged living-expense withdrawals): `[-1000, +100 at t=12, +100 + 1000 at t=24]` solves to exact `10%` annual IRR with `|NPV(r)| <= 1e-9 * scale(r)` where `scale(r) = sum_{cf_t != 0} |cf_t| / (1 + r)^t`.
  - Zero initial capital + positive monthly DCA (`[0, -100, ..., -100, +1200]`) solves a finite root with `|NPV(r)| <= 1e-9 * scale(r)` _(Review Focus #1)_.
  - **Regression test (initial capital 0 + yearly December DCA + terminal loss)**: 36 monthly rows (`2020-01` .. `2022-12`) with `cf[0] = 0`, yearly December deposits `-1000` at `t = 11, 23, 35`, and terminal equity `+2400` merged at `t = 35` (`cf[35] = -1000 + 2400 = +1400`) — asserts `IRR < 0`, `|NPV(r)| <= 1e-9 * scale(r)`, and matches an independent bisection reference calculation within `1e-7`.
  - **Regression test (mixed-sign unsolvable loss returning `-100`)**: 62 monthly rows (`t = 0..61`) with `cf[0] = -9700`, monthly `-200` DCA (`t = 1..61`), `+300` borrowing merged at `t = 12, 24, 36, 48, 60` (`cf[t] = +100`), and terminal equity `+100` merged at `t = 61` (`cf[61] = -100`) — asserts `IRR === -100` (all finite scanned NPVs strictly negative).
  - All-negative cashflows return `-100`; all-zero / all-positive cashflows return `0`.
  - Long-horizon extreme loss (`[-1000, 0 (×299), 0.01]`, length 301 — where `1 / (1 - 0.9999)^300` overflows to `Infinity` during bracket scan) skips non-finite points and still converges to a finite IRR with `|NPV(r)| <= 1e-9 * scale(r)`.
- `calculateSharpeRatio`: returns finite number (`0` or valid ratio, no `NaN`) when `history` transitions to `0 -> 0` after bankruptcy, and returns `0` for `initialCapital = 0` leading zeros.
- `calculateMaxDrawdown`: returns `0` for empty `history` and for all-zero `history` (no `0/0 = NaN`).
- `calculateCAGR`: returns `-100` for `endVal <= 0`, `0` for `startVal <= 0` or `years <= 0` (no `NaN`).
- `calculateRealValue`: returns `nominalValue` when `years <= 0`, and never `NaN`/`Infinity` when `annualInflation <= -100`.

- [ ] **Step 2: Run targeted test in Docker to verify new cases fail**

Run: `docker compose run --rm test sh -c "bun install && bun run vitest run services/__tests__/financeMath.test.ts"`  
Expected: FAIL (`calculateIRRFromCashFlows` missing; `calculateSharpeRatio` and `calculateMaxDrawdown` return `NaN` on zero-value bankruptcy history).

- [ ] **Step 3: Implement `calculateIRRFromCashFlows` and harden all metric functions in `services/financeMath.ts`**

Key algorithm details for `calculateIRRFromCashFlows(cashFlows: number[]): number`:

- If `cashFlows.length < 2`, return `0`.
- Check non-zero signs: if no positive flow and no negative flow → `0`; if negative flows exist with no positive flow → `-100`; if positive flows exist with no negative flow → `0`.
- Collect non-zero entries `(t, cf)` once (skipping all `cf_t === 0` months) and define an evaluator returning `{ npv, dNpv, scale }` where `scale(r) = sum(|cf_t| / (1 + r)^t)` (returning `NaN` if `1 + r <= 0` or any term is non-finite).
- **Damped Newton-Raphson** starting at `r = 0.1 / 12` (max 80 iterations):
  - Evaluate `{ npv, dNpv, scale }` at `r`. Accept convergence **only** when `Number.isFinite(npv) && Number.isFinite(scale) && Math.abs(npv) <= 1e-10 * scale` (no fixed absolute tolerance).
  - If `!Number.isFinite(npv) || !Number.isFinite(dNpv) || Math.abs(dNpv) < 1e-14`, break to bisection fallback.
  - Damp step so `nextRate` stays in `(-0.999999, 1e4)`.
- **Safe bracketed-bisection fallback**:
  - Build a dense log-spaced / piecewise scan grid over `(-0.9999, 1000]`.
  - At each candidate `x`, evaluate `{ npv, scale }`; **skip any `x` where `!Number.isFinite(npv) || !Number.isFinite(scale)`** (`NaN` or `±Infinity`).
  - If `Math.abs(npv) <= 1e-10 * scale`, accept `x` directly.
  - For the first adjacent finite pair `(lo, hi)` with opposite signs of `npv`, bisect up to 150 iterations until `Math.abs(npv) <= 1e-10 * scale`, `hi - lo <= 1e-15`, or `mid === lo || mid === hi`.
  - If the scan completes without finding a root: if at least one finite `npv` was observed and every finite `npv < 0`, return `-100`; otherwise return `0`.
- Annualize `(Math.pow(1 + rate, 12) - 1) * 100`; guard with `Number.isFinite`.
- Update `calculateIRR` to build the length `totalMonths + 1` cashflow array (matching existing signature & indexing) and return `calculateIRRFromCashFlows(cf)`.
- Harden `calculateCAGR`, `calculateMaxDrawdown`, `calculateSharpeRatio` (skip `prev <= 0` transitions; require `returns.length >= 2` and `stdDevMonthly > 0`), `calculateRealValue`, `calculateAnnualReturns`, `calculateUlcerIndex`.

- [ ] **Step 4: Run targeted test, full unit test suite, and lint in Docker**

Run: `docker compose run --rm test sh -c "bun install && bun run vitest run services/__tests__/financeMath.test.ts" && docker compose run --rm test && docker compose run --rm lint`  
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add services/financeMath.ts services/__tests__/financeMath.test.ts
git commit -m "fix(math): add NPV-residual cashflow IRR solver and guard metrics against NaN"
```

---

### Task 3: Pure, Dollar-Conservative Strategy Functions & Solvency Benchmark Sync (`services/strategies.ts`)

**Files:**

- Modify: `services/strategies.ts:1-412`
- Test: `services/__tests__/strategies.test.ts`, `services/__tests__/strategies_flexible.test.ts`, `services/__tests__/solvency_scenarios.test.ts`

**Interfaces:**

- Consumes: `normalizeAllocationWeights`, `isContributionMonth` from `./accounting`; `AssetConfig`, `MarketDataRow`, `PortfolioState`, `StrategyFunction`, `StrategyType` from `../types`
- Produces: Unchanged exports `strategyNoRebalance`, `strategyRebalance`, `strategySmart`, `strategyFlexible1`, `strategyFlexible2`, `getStrategyByType` (strictly pure, immutable, dollar-conservative, Gross Assets at Close for trade sizing)

- [ ] **Step 1: Add failing tests to `strategies.test.ts`, `strategies_flexible.test.ts`, and update `solvency_scenarios.test.ts`**

1. In `services/__tests__/strategies.test.ts` and `services/__tests__/strategies_flexible.test.ts`:
   - **Immutability**: Calling each of the 5 strategies does not mutate `inputState.shares` or `inputState.strategyMemory`.
   - **Weight normalization**: `qqqWeight = 80, qldWeight = 40` invests exactly `initialCapital` (not `1.2 * initialCapital`) with `cashBalance = 0`.
   - **Yearly contribution alignment on non-January start** _(Review Focus #2)_: Starting `2000-03-01` with `contributionIntervalMonths = 12, yearlyContributionMonth = 12`, `strategySmart` / `strategyFlexible1` / `strategyFlexible2` accumulate `yearInflow` in `2000-12-01` (`monthIndex = 9`), NOT in `2001-03-01` (`monthIndex = 12`).
   - **Cross-year `startQLDVal` continuity**: Running `strategySmart` from `2000-12-01` (ending QLD value `$10,000`) into `2001-01-01` (QLD rallies +50% in Jan) sets `memory.startQLDVal = 10000` (prior Dec close value, NOT Jan's `$15,000`), so Jan's rally counts as 2001 profit in `2001-12-01`.
   - **Dollar-conservative QLD profit sell**: Even if `yearInflow < 0` makes `profit / 3 > currentQLDVal`, `actualSellAmount` is capped at `currentQLDVal` so `shares.QLD >= 0` and cash/QQQ added equals exact value of QLD shares sold.
2. In `services/__tests__/solvency_scenarios.test.ts`:
   - Per User Decision (Option A): update `oklrsz25f` expectation to survive (`isBankrupt === false`, `finalBalance > 0`, with comment documenting the corrected 2006-12 full-year QLD profit and 2009-03 trough LTV `59.96%`).
   - Rename `hmky3xsko` so its description accurately matches its real surviving outcome (removing the inaccurate `高過原始資產一百萬` claim since actual final balance is `< 1,000,000`).
   - Add a new Taiwan 433 2.7% (`$27,000`/yr) benchmark profile asserting `isBankrupt === true` and `bankruptcyDate` truthy so the upper solvency failure boundary remains guarded.

- [ ] **Step 2: Run targeted tests in Docker to verify new tests fail**

Run: `docker compose run --rm test sh -c "bun install && bun run vitest run services/__tests__/strategies.test.ts services/__tests__/strategies_flexible.test.ts services/__tests__/solvency_scenarios.test.ts"`  
Expected: FAIL on immutability, weight normalization, yearly contribution alignment, cross-year `startQLDVal`, profit-sell conservation, and `oklrsz25f` flipping expectation.

- [ ] **Step 3: Refactor `services/strategies.ts`**

- Replace local `getAssetAllocation` and `getContributionAllocation` with `normalizeAllocationWeights(...)` from `./accounting`.
- Clone `shares: { ...state.shares }` and `strategyMemory: { ...state.strategyMemory }` in `strategyNoRebalance` (and all derived strategies) so input `state` is never mutated.
- Use `isContributionMonth(marketData.date, monthIndex, config)` from `./accounting` across `strategyNoRebalance`, `strategySmart`, `strategyFlexible1`, and `strategyFlexible2`.
- Extend internal `StrategyMemory` with `endQldVal?: number`:
  - On new calendar year (`!isFirstMonth && memory.currentYear !== currentYear`), set `memory.startQLDVal = memory.endQldVal ?? state.shares.QLD * marketData.qldClose` and reset `memory.yearInflow = 0`.
  - After month-end rebalancing/trades in `strategySmart`, `strategyFlexible1`, `strategyFlexible2`, store `memory.endQldVal = newState.shares.QLD * marketData.qldClose`.
- For all profit-harvest sells (`strategySmart`, `strategyFlexible1`, `strategyFlexible2`): compute `actualSellAmount = Math.max(0, Math.min(profit / 3, currentQLDVal))`, `sharesToSell = actualSellAmount / marketData.qldClose`, deduct `sharesToSell` (clamping `[-1e-12, 0)` dust to `0`), and credit exact `actualSellAmount` to `cashBalance` (or `QQQ` in `Flexible 2` aggressive mode).
- Keep `newState.totalValue` inside strategies as Gross Assets at Close (`V_assets`) for `REBALANCE` and `2%` bear-market sizing per spec §5.1.

- [ ] **Step 4: Run targeted tests, full unit test suite, and lint in Docker**

Run: `docker compose run --rm test sh -c "bun install && bun run vitest run services/__tests__/strategies.test.ts services/__tests__/strategies_flexible.test.ts services/__tests__/solvency_scenarios.test.ts" && docker compose run --rm test && docker compose run --rm lint`  
Expected: PASS (every test across the entire repository passes, including all 7 `solvency_scenarios.test.ts` benchmarks, plus ESLint and Prettier).

- [ ] **Step 5: Commit**

```bash
git add services/strategies.ts services/__tests__/strategies.test.ts services/__tests__/strategies_flexible.test.ts services/__tests__/solvency_scenarios.test.ts
git commit -m "fix(strategies): enforce immutability, weight conservation, and cross-year QLD baseline"
```

---

### Task 4: Explicit-Ledger Dual-Valuation Engine (`types.ts`, `services/simulationEngine.ts`)

**Files:**

- Modify: `types.ts:89-117`
- Modify: `services/simulationEngine.ts:1-368`
- Test: `services/__tests__/simulationEngine.test.ts`, `services/__tests__/cash_bankruptcy.test.ts`

**Interfaces:**

- Consumes: `ACCOUNTING_EPSILON`, `clampPledgeRatio`, `getEffectiveLowPrices`, `getExternalStrategyFlow` from `./accounting`; `calculateIRRFromCashFlows` & hardened metrics from `./financeMath`; `StrategyFunction` from `../types`
- Produces:
  - `export type BankruptcyReason = 'LTV_EXCEEDED' | 'NEGATIVE_CASH' | 'NEGATIVE_SHARES'` and `bankruptcyReason: BankruptcyReason | null` on `SimulationResult` in `types.ts`
  - `export interface SimulationOptions { recordEvents?: boolean }` in `types.ts`
  - `export const runBacktest = (marketData: MarketDataRow[], strategyFunc: StrategyFunction, config: AssetConfig, strategyName: string, color?: string, options?: SimulationOptions): SimulationResult`

- [ ] **Step 1: Update & add failing tests across `simulationEngine.test.ts` and `cash_bankruptcy.test.ts`**

1. In `services/__tests__/simulationEngine.test.ts`:
   - Fix all 7 non-bankruptcy borrowing/LTV/interest fixtures that mistakenly used `maxLtv: 10` (lines 102, 127, 152, 176, 224, 247, 272) plus `createBaseConfig` line 22 (`maxLtv: 1, // 100%`) to `maxLtv: 100`.
   - Add tests pinning:
     - Empty `marketData` returns safe empty `SimulationResult` (`bankruptcyReason: null`) without crashing.
     - Single-month backtest (`N = 1`) returns `CAGR = 0`, `IRR = 0`, `Sharpe = 0` with no `NaN`; zero-collateral leverage (`100% QLD`, `qldPledgeRatio = 0`) performs zero borrowing and returns finite metrics _(Review Focus #5)_.
     - `N - 1` elapsed-time horizon: 12 monthly snapshots (`2020-01` .. `2020-12`) growing exactly `+1%/month` report `CAGR ≈ 12.6825%` and `IRR ≈ 12.6825%` (asserted with `Math.abs(irr - cagr) <= 1e-6 * Math.max(1, Math.abs(cagr))`, never `===`), and `realFinalBalance` discounts by `years = 11 / 12`.
     - Final-month DCA / withdrawal merges with terminal equity at `t = N - 1`: 12 flat-price snapshots with monthly DCA (`$100/mo`) and 0% yield report `|IRR| <= 1e-6`.
     - Dual valuation: `ltv` uses `min(low, close)` while `totalValue`, `beta`, and `PERCENT` borrow base use `close`.
     - `calculateRealValue` uses `(finalBalance, inflationRate, years)` — e.g. 10% inflation over 25 snapshots (`24` elapsed months = `2` years) on `$121` yields `$100`.
     - `MATURITY` mode triggers bankruptcy (`bankruptcyReason === 'LTV_EXCEEDED'`) when `debtBalance` alone is below `maxLtv` but `debtBalance + accruedInterest` crosses `maxLtv` _(Review Focus #4)_.
     - Month-0 bankruptcy (`index = 0` LTV breach) asserts `isBankrupt === true`, `bankruptcyReason === 'LTV_EXCEEDED'`, `maxDrawdown === 100`, `calmarRatio === -100`, `cagr === -100`, `irr === -100`, `painIndex === 100`, `worstYearReturn === -100`, `sharpeRatio === 0`, and zeroed balance-sheet positions while preserving breaching `ltv` _(Review Focus #4)_.
     - Explicit journal events include negative-DCA `WITHDRAW` entries and small cash interest `< $0.01` accrues accurately.
     - Investor cash-flow IRR includes leverage borrowing withdrawals as positive inflows (`$10,000` flat 100% cash at 0% yield with `$1,000` borrowed at `t = 0` and 0% loan rate over 13 snapshots gives `|IRR| <= 1e-6`) and honors `yearlyContributionMonth` on non-January start _(Review Focus #1 & #2)_.
     - Zero initial capital + positive monthly DCA produces finite `IRR`, `Sharpe`, `MaxDrawdown`, `CAGR` _(Review Focus #1)_.
     - Fast mode (`{ recordEvents: false }`) leaves `events` empty while matching `recordEvents: true` bit-for-bit on all numeric outputs.
2. In `services/__tests__/cash_bankruptcy.test.ts`:
   - Add tests pinning: same-month negative DCA that dips cash negative before January `strategyRebalance` restores cash `>= 0` survives (`bankruptcyReason === null`); negative cash remaining `< -1e-6` after Phase 2 triggers `bankruptcyReason === 'NEGATIVE_CASH'` and negative shares `< -1e-6` triggers `bankruptcyReason === 'NEGATIVE_SHARES'`, both with `maxDrawdown === 100` and `calmarRatio === -100`; when leverage is enabled alongside negative DCA and January cash or shares turn negative after a prior-month non-zero LTV, assert `bankruptcyReason === 'NEGATIVE_CASH'` / `'NEGATIVE_SHARES'`, no borrowing events (`WITHDRAW` for loan withdrawal / `DEBT_INC`) in that month's journal, and bankruptcy month `ltv === 0` _(Review Focus #3)_.

- [ ] **Step 2: Run targeted engine tests in Docker to verify new tests fail**

Run: `docker compose run --rm test sh -c "bun install && bun run vitest run services/__tests__/simulationEngine.test.ts services/__tests__/cash_bankruptcy.test.ts"`  
Expected: FAIL on `N - 1` horizon, `N = 1` IRR/CAGR, Month-0 `maxDrawdown`/`calmarRatio`, swapped `calculateRealValue`, `Low` vs `Close` valuation, IRR with leverage withdrawals, negative shares, and fast-mode option.

- [ ] **Step 3: Implement `SimulationOptions` in `types.ts` and refactor `services/simulationEngine.ts`**

Follow Spec §5.3–§5.7 verbatim:

- Handle `marketData.length === 0` immediately with empty `history: []` and zeroed `metrics`.
- `recordEvents = options?.recordEvents ?? true`.
- Clamp pledge ratios via `clampPledgeRatio`.
- Track `investorCashFlows = new Array<number>(marketData.length).fill(0)`.
- Pre-check `isBankrupt`: emit absorbed zero state (`shares: {0,0}, cashBalance: 0, debtBalance: 0, accruedInterest: 0, totalValue: 0, ltv: 0, beta: 0`).
- Phase 1 (Banking, `index > 0`): accrue full-precision `interestEarned` whenever `interestEarned > 0`; service loan interest across `MONTHLY`, `MATURITY`, `CAPITALIZED`.
- Phase 2 (Strategy): capture `sharesBeforeStrat`, call `strategyFunc` with cloned state, compute explicit `externalFlow = getExternalStrategyFlow(dataRow.date, index, config)`, record `investorCashFlows[index] -= externalFlow`, log explicit `DEPOSIT` / `WITHDRAW` and trade events when `recordEvents`.
- Phase 3 (Post-Strategy Cash/Shares Check, Leverage Borrowing & Solvency):
  - **First (before leverage borrowing and LTV)**: check `cashBalance < -ACCOUNTING_EPSILON` (`'NEGATIVE_CASH'`, logging `'BANKRUPTCY: Negative Cash Balance'`) or `shares.QQQ < -ACCOUNTING_EPSILON || shares.QLD < -ACCOUNTING_EPSILON` (`'NEGATIVE_SHARES'`). If either triggers, explicitly set `currentState.ltv = 0`, skip leverage borrowing and LTV check (no borrow events or borrow cashflow), and liquidate positions to `0`. Otherwise clamp any `[-ACCOUNTING_EPSILON, 0)` dust on `cashBalance`, `shares.QQQ`, `shares.QLD` to `0`.
  - **Only if `!isBankrupt && leverage.enabled`**:
    - Compute `totalAssetsClose` and `effectiveCollateralClose` at `qqqClose`/`qldClose`.
    - If `isWithdrawalTiming && effectiveCollateralClose > 0`, compute `borrowAmount` (`PERCENT` on `Math.max(0, totalAssetsClose)`, `FIXED` with `Math.pow(1 + inflationRate / 100, Math.floor(index / 12))`), add to `debtBalance`, add `+borrowAmount` to `investorCashFlows[index]`, log `WITHDRAW` + `DEBT_INC` when `recordEvents`.
    - Compute LTV using `getEffectiveLowPrices(dataRow)`: `totalLiability = debtBalance + accruedInterest`, `ltvDenominator = ltvBasis === 'COLLATERAL' ? effectiveCollateralLow : totalAssetsLow`, `ltv = totalLiability <= 0 ? 0 : ltvDenominator > 0 ? (totalLiability / ltvDenominator) * 100 : 9999`. If `ltv > leverage.maxLtv`, mark `'LTV_EXCEEDED'` bankruptcy (preserving breaching `ltv` on that month and liquidating positions to `0`).
  - On bankruptcy trigger: record `bankruptcyDate`, set `bankruptcyReason` (`'LTV_EXCEEDED' | 'NEGATIVE_CASH' | 'NEGATIVE_SHARES'`), log forensic `INFO` event (keeping `'MARGIN CALL / LIQUIDATION'` and `'BANKRUPTCY: Negative Cash Balance'` substrings), retain breaching `ltv` for `'LTV_EXCEEDED'` (and `ltv = 0` for `'NEGATIVE_CASH'` / `'NEGATIVE_SHARES'`), and liquidate `shares = { QQQ: 0, QLD: 0 }`, `cashBalance = 0`, `debtBalance = 0`, `accruedInterest = 0`, `totalValue = 0`, `beta = 0`.
- Phase 4 (Book Valuation, when `!isBankrupt`): compute `totalAssetsClose`, `totalValue = Math.max(0, totalAssetsClose - totalLiability)`, `beta = totalValue > 0 ? (qqqValClose * 1 + qldValClose * 2) / totalValue : 0`.
- Post-loop metrics:
  - `elapsedMonths = Math.max(0, marketData.length - 1)`, `years = elapsedMonths / 12`.
  - Merge terminal equity into last period: `investorCashFlows[marketData.length - 1] += finalState.totalValue`.
  - `const isFirstMonthBankruptcy = isBankrupt && bankruptcyDate === marketData[0].date`.
  - `cagr = isBankrupt ? -100 : elapsedMonths === 0 ? 0 : calculateCAGR(initialInv, finalState.totalValue, years)`.
  - `irr = isBankrupt ? -100 : elapsedMonths === 0 ? 0 : calculateIRRFromCashFlows(investorCashFlows)`.
  - `mdd = isBankrupt ? 100 : calculateMaxDrawdown(history)`.
  - `calmarRatio = isBankrupt ? -100 : mdd > 0 ? irr / mdd : 0`.
  - `painIndex = isFirstMonthBankruptcy ? 100 : calculateUlcerIndex(history)`.
  - `worstYearReturn = isFirstMonthBankruptcy ? -100 : Math.min(...calculateAnnualReturns(history).map((r) => r.return), 0)`.
  - `realFinalBalance = calculateRealValue(finalState.totalValue, config.leverage.inflationRate || 0, years)`.

- [ ] **Step 4: Run targeted tests, full unit test suite, and lint in Docker**

Run: `docker compose run --rm test sh -c "bun install && bun run vitest run services/__tests__/simulationEngine.test.ts services/__tests__/cash_bankruptcy.test.ts services/__tests__/solvency_scenarios.test.ts" && docker compose run --rm test && docker compose run --rm lint`  
Expected: PASS (sync any historical test expectations if `Close` valuation / `N - 1` horizon shifted a non-solvency numerical assertion; all unit tests, ESLint, and Prettier green).

- [ ] **Step 5: Commit**

```bash
git add types.ts services/simulationEngine.ts services/__tests__/simulationEngine.test.ts services/__tests__/cash_bankruptcy.test.ts
git commit -m "feat(engine): implement explicit-ledger dual-valuation accounting, N-1 horizon, and real-cashflow IRR"
```

---

### Task 5: Balance Sheet Reconciliation & Risk Scope Disclosure (`services/accounting.ts`, `services/i18n.tsx`, `components/FinancialReportModal.tsx`)

**Files:**

- Modify: `services/accounting.ts` (add `BalanceSheetRow` and `computeBalanceSheetRow`)
- Modify: `services/i18n.tsx` (export `dictionaries`; add `loanPrincipal` and `accruedInterest`; append account-equity cashflow note to `math_dd_expl`, `math_sharpe_expl`, `math_pain_expl` across all 4 locales: `en`, `fr`, `zh-CN`, `zh-TW`)
- Modify: `components/FinancialReportModal.tsx:82-270`
- Test: `services/__tests__/financialReport.test.ts` (Create)

**Interfaces:**

- Consumes: `SimulationResult`, `PortfolioState`, `MarketDataRow` from `../types`
- Produces:
  - `export interface BalanceSheetRow { qqqVal: number; qldVal: number; totalAssets: number; principalDebt: number; accruedInterest: number; totalLiabilities: number; equity: number }` in `services/accounting.ts`
  - `export const computeBalanceSheetRow = (state: PortfolioState, marketRow: MarketDataRow | undefined): BalanceSheetRow` in `services/accounting.ts`
  - `export const dictionaries: Record<Language, Translations>` in `services/i18n.tsx`

- [ ] **Step 1: Write failing unit tests in `services/__tests__/financialReport.test.ts`**

Test:

- `computeBalanceSheetRow` on a surviving `MATURITY` state (`debtBalance > 0`, `accruedInterest > 0`): `totalLiabilities === debtBalance + accruedInterest` and `Math.abs((totalAssets - totalLiabilities) - equity) <= 1e-9 * Math.max(1, totalAssets) + 1e-9` _(Review Focus #4)_.
- `computeBalanceSheetRow` on a bankrupt liquidated state: `totalAssets === 0`, `totalLiabilities === 0`, `equity === 0`.
- `dictionaries`: across all 4 `SUPPORTED_LANGUAGES`, `loanPrincipal` and `accruedInterest` exist as non-empty strings, and `math_dd_expl`, `math_sharpe_expl`, `math_pain_expl` explicitly note the account-equity / cashflow scope.

- [ ] **Step 2: Run targeted test in Docker to verify it fails**

Run: `docker compose run --rm test sh -c "bun install && bun run vitest run services/__tests__/financialReport.test.ts"`  
Expected: FAIL (`computeBalanceSheetRow` and `dictionaries` not exported / keys missing).

- [ ] **Step 3: Implement `computeBalanceSheetRow`, update `services/i18n.tsx`, and update `components/FinancialReportModal.tsx`**

- Export `dictionaries` from `services/i18n.tsx` and add across all 4 locales:
  - `en`: `loanPrincipal: 'Loan Principal'`, `accruedInterest: 'Accrued Interest'` + append `(Based on account net equity; includes cash inflows/outflows.)` to `math_dd_expl`, `math_sharpe_expl`, `math_pain_expl`.
  - `fr`: `loanPrincipal: 'Principal du prêt'`, `accruedInterest: 'Intérêts courus'` + append `(Calculé sur la valeur nette du compte, flux de trésorerie inclus.)` to `math_dd_expl`, `math_sharpe_expl`, `math_pain_expl`.
  - `zh-CN`: `loanPrincipal: '借款本金'`, `accruedInterest: '应计未付利息'` + append `（当前按账户净资产计算，包含定投及取款等现金流影响。）` to `math_dd_expl`, `math_sharpe_expl`, `math_pain_expl`.
  - `zh-TW`: `loanPrincipal: '借款本金'`, `accruedInterest: '應計未付利息'` + append `（目前依帳戶淨資產計算，包含定投與提款等現金流影響。）` to `math_dd_expl`, `math_sharpe_expl`, `math_pain_expl`.
- Implement `computeBalanceSheetRow` in `services/accounting.ts` and wire it into `components/FinancialReportModal.tsx`:
  - Summary strip `Final Debt`: `latestState.debtBalance + latestState.accruedInterest`.
  - Balance Sheet liabilities section: show `loanPrincipal` (`row.principalDebt`), show `accruedInterest` row when `row.accruedInterest > 0`, and show `totalDebt` (`row.totalLiabilities`).
  - Journal table `Total Debt` column: `state.debtBalance + state.accruedInterest`.

- [ ] **Step 4: Run targeted tests, full unit test suite, and lint in Docker**

Run: `docker compose run --rm test sh -c "bun install && bun run vitest run services/__tests__/financialReport.test.ts services/__tests__/i18n.test.ts" && docker compose run --rm test && docker compose run --rm lint`  
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add services/accounting.ts services/i18n.tsx components/FinancialReportModal.tsx services/__tests__/financialReport.test.ts
git commit -m "fix(report): reconcile balance sheet with accrued interest and disclose equity-based risk scope"
```

---

### Task 6: Independent Invariant Auditor (`services/invariants.ts`), Negative Tests, `fast-check` Property Suite, & Full Verification

**Files:**

- Modify: `package.json` & `bun.lock` (install `fast-check` devDependency inside Docker)
- Create: `services/invariants.ts`
- Create: `services/__tests__/invariants.test.ts`
- Create: `services/__tests__/invariants.property.test.ts`

**Interfaces:**

- Consumes: `runBacktest` from `./simulationEngine`; `getStrategyByType` from `./strategies`; `AssetConfig`, `MarketDataRow`, `SimulationResult`, `StrategyType` from `../types` (**must NOT import `isContributionMonth` or `getExternalStrategyFlow` from `./accounting`**)
- Produces:
  - `export const INVARIANT_REL_TOL = 1e-9`
  - `export const INVARIANT_ABS_TOL = 1e-9`
  - `export const isWithinInvariantTol = (actual: number, expected: number, scale?: number): boolean`
  - `export interface InvariantViolation { code: string; monthIndex?: number; message: string }`
  - `export const auditSimulationResult = (marketData: MarketDataRow[], config: AssetConfig, result: SimulationResult): InvariantViolation[]`
  - `export const assertBitIdenticalFastMode = (fullResult: SimulationResult, fastResult: SimulationResult): InvariantViolation[]`

- [ ] **Step 1: Install `fast-check` inside Docker**

Run: `docker compose run --rm test sh -c "bun install && bun add -d fast-check"`  
Expected: `fast-check` added to `devDependencies` in `package.json` and `bun.lock`.

- [ ] **Step 2: Write failing negative/tampering tests in `services/__tests__/invariants.test.ts`**

Write tests verifying that `auditSimulationResult` catches deliberate tampering on a real valid `SimulationResult`:

- Tamper Month-0 `totalValue` and `cashBalance` consistently by `+$5` → reports `NET_WORTH_BRIDGE` (Month-0 `E_0 === Math.max(0, initialCapital - W_0)` violation).
- Tamper `cashBalance` by `+$1` on month `t >= 1` → reports `BALANCE_SHEET_IDENTITY` and `NET_WORTH_BRIDGE` (and tampering both `cashBalance` and `totalValue` consistently by `+$1` still reports `NET_WORTH_BRIDGE`!).
- Tamper cash interest / accrued interest (e.g., perturb `accruedInterest` by `+$5` in `MATURITY` mode and adjust `totalValue` to match balance sheet) → reports `NET_WORTH_BRIDGE` and `LTV_SOLVENCY`.
- Tamper `debtBalance` by `+$10` → reports `BALANCE_SHEET_IDENTITY`, `NET_WORTH_BRIDGE`, and `LTV_SOLVENCY`.
- Tamper `history.length` (slice off last entry) → reports `LENGTH_MISMATCH`.
- Inject `NaN` into `state.totalValue` or `result.metrics.sharpeRatio` → reports `NON_FINITE`.
- Inject negative `shares.QQQ` or `cashBalance` → reports `NEGATIVE_BALANCE`.
- On a bankrupt result, un-zero a post-bankruptcy month's `cashBalance` or alter `metrics.calmarRatio` from `-100` to `0` → reports `BANKRUPTCY_ABSORPTION`.
- `assertBitIdenticalFastMode` catches a `1e-12` perturbation between full and fast results.

- [ ] **Step 3: Run negative tests in Docker to verify they fail**

Run: `docker compose run --rm test sh -c "bun install && bun run vitest run services/__tests__/invariants.test.ts"`  
Expected: FAIL (cannot resolve `../invariants`).

- [ ] **Step 4: Implement `services/invariants.ts` and write `services/__tests__/invariants.property.test.ts`**

1. Implement `services/invariants.ts`:
   - Tolerance helper: `isWithinInvariantTol(actual, expected, scale = 1)` checks `Math.abs(actual - expected) <= 1e-9 * Math.max(1, Math.abs(scale)) + 1e-9`.
   - **Independent schedule & flow computation** (no import of `isContributionMonth` or `getExternalStrategyFlow` from `services/accounting.ts`): compute calendar month from `date.substring(5, 7)`, contribution schedule, `initialCapital` at `t = 0`, `contributionAmount` on contribution months, pledge-ratio clamping, and effective low prices (`Math.min(low, close)`) directly inside `services/invariants.ts`.
   - Check all 7 per-run invariant categories (`LENGTH_MISMATCH`, `NON_FINITE`, `NEGATIVE_BALANCE`, `BALANCE_SHEET_IDENTITY`, `NET_WORTH_BRIDGE` including Month-0 `E_0 === Math.max(0, initialCapital - W_0)`, `LTV_SOLVENCY` asserting bankruptcy month `ltv === 0` for `NEGATIVE_CASH`/`NEGATIVE_SHARES` and `ltv > maxLtv` for `LTV_EXCEEDED`, `BANKRUPTCY_ABSORPTION` including `bankruptcyReason` and Month-0 `painIndex === 100` / `worstYearReturn === -100`) plus `assertBitIdenticalFastMode`.
2. Implement `services/__tests__/invariants.property.test.ts` using `fast-check`:
   - **All 8 invariants + input immutability + fast-mode bit-identical parity** across arbitrary valid configs (all 5 `StrategyType`, all 3 `interestType`, both `ltvBasis`, positive/zero/negative DCA, monthly/quarterly/yearly intervals, varied `yearlyContributionMonth`, weight sums including `> 100%`, `N = 1` single-month and multi-year horizons) _(Review Focus #5)_.
   - **Low-price stress monotonicity**: lowering `qqqLow`/`qldLow` while holding `Close` fixed never decreases `ltv` on surviving runs and never turns bankruptcy into survival.
   - **Interest-rate monotonicity**: under `FIXED` withdrawals and `CAPITALIZED` / `MATURITY` modes (all 5 strategies), raising `interestRate` never decreases `debtBalance + accruedInterest` on surviving runs and never turns bankruptcy into survival.
   - **Closed-form `NO_REBALANCE` analytical check**: with `cashYieldAnnual = 0`, `contributionAmount = 0`, `leverage.enabled = false`, `finalBalance` matches `initialCapital * (w_qqq * P_qqq,T / P_qqq,0 + w_qld * P_qld,T / P_qld,0 + w_cash)` within `1e-9 * Math.max(1, expected) + 1e-9`.
   - **IRR analytical checks**: surviving runs with zero interim cashflows (`N >= 2`) satisfy `Math.abs(irr - cagr) <= 1e-6 * Math.max(1, Math.abs(cagr))` (relative tolerance assertion, never `===`); for surviving runs with mixed-sign investor cashflows, apply `|NPV(cashFlows, monthlyRate)| <= 1e-9 * scale(monthlyRate)` where `scale(r) = sum_{cf_t != 0} |cf_t| / (1 + r)^t` only when a root exists, and assert `irr === -100` when no root exists and every finite scanned `NPV < 0`.
   - **Full real historical dataset audit**: run all 5 strategies × both leveraged and unleveraged configs on full `MARKET_DATA` (`2000-03` to `2026-11`) and assert `auditSimulationResult(...)` returns `[]`.

- [ ] **Step 5: Run invariant & property tests, then full Docker verification (lint + test + build + E2E)**

Run sequentially in Docker:

1. `docker compose run --rm test sh -c "bun install && bun run vitest run services/__tests__/invariants.test.ts services/__tests__/invariants.property.test.ts"` → Expected: PASS (0 violations).
2. `docker compose run --rm lint` → Expected: 0 ESLint errors/warnings, Prettier check passes across all TS/TSX/MD files.
3. `docker compose run --rm test` → Expected: All Vitest unit & property tests PASS.
4. `docker compose build app` → Expected: `tsc && vite build` succeeds inside Docker image.
5. `docker compose -f docker-compose.e2e.yml up --build --abort-on-container-exit --exit-code-from e2e e2e` (followed by `docker compose -f docker-compose.e2e.yml down`) → Expected: All Playwright E2E specs PASS.

- [ ] **Step 6: Commit**

```bash
git add package.json bun.lock services/invariants.ts services/__tests__/invariants.test.ts services/__tests__/invariants.property.test.ts
git commit -m "test(invariants): add independent invariant auditor, tampering tests, and fast-check property suite"
```
