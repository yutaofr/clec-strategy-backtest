# TWR (Unit NAV) Performance Accounting Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (execute Tasks 0 → 6 strictly sequentially, one task at a time, never in parallel; STOP after Task 3 for user review, and STOP again after Task 6 before opening the PR). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement exact end-of-period Fund-Unit Time-Weighted Return (`unitNav` and `units`) in the simulation engine, switch all strategy-quality risk/return metrics (`cagr`, `maxDrawdown`, `sharpeRatio`, `painIndex`, `maxRecoveryMonths`, `worstYearReturn`, `calmarRatio`) to Unit NAV (TWR) while preserving Account Equity / Money-Weighted cash-flow metrics (`finalBalance`, `realFinalBalance`, `irr`, `ltv`, `beta`), harden independent invariant auditing (TWR recursion, unit conservation, and 7-metric independent recomputation), clearly distinguish both bases across the UI and PDF report (with surviving-wipeout warnings, leveraged TWR guidance, and on-page CAGR basis-change disclosures across all 4 locales), and finish the bundled `bankruptcyDesc*` i18n cleanup.

**Architecture:** Add TWR constants to `services/accounting.ts` and required `unitNav`/`units` fields to `PortfolioState` in `types.ts`; upgrade `services/financeMath.ts` with explicit `MetricBasis = 'unitNav' | 'totalValue'`, `SHARPE_MIN_STD_DEV = 1e-9`, `RECOVERY_PEAK_REL_TOL = 1e-12`, `findFirstActiveNavIndex`, and `computeDrawdownSeries`; wire `preFlowEquity` capture (between Phase 1 and Phase 2) and monthly `unitNav`/`units` recursion (including debt-guarded Rule 6a/6b and Rule 7 wipeout) into `services/simulationEngine.ts`; extend `services/invariants.ts` with completely standalone TWR recursion, unit conservation (`UNIT_CONSERVATION`), and surviving 7-metric recomputation (`METRIC_MISMATCH`) without importing `accounting.ts` or `financeMath.ts`; update 4-locale `services/i18n.tsx`, `services/solvencyBanner.ts`, Dashboard/Table/Banner/Modal components, and `services/reportService.ts`; verify with unit, tampering, property (`fast-check`), production build, and Playwright E2E tests inside Docker.

**Tech Stack:** TypeScript (strict), React 18, Vite, Recharts, jsPDF, Vitest, `fast-check`, Playwright, Docker + Bun (`docker compose run --rm ...`).

**Spec:** `docs/superpowers/specs/2026-12-22-twr-unit-nav-design.md`

---

## Global Constraints

- **Docker-only execution with fresh `bun install`**: Every dependency install, build, lint/format check, unit test, and Playwright E2E test MUST run inside Docker. Because `docker-compose.yml` mounts an anonymous `/app/node_modules` volume, EVERY custom `docker compose run --rm test sh -c "..."` or `lint sh -c "..."` command MUST start with `bun install &&`. Never run `bun`, `vitest`, `npx`, or host builds directly on the host.
- **Full unit suite, TypeScript typecheck (`bunx tsc --noEmit`), and lint before every commit**: Every task (Tasks 0 → 6) MUST pass inside Docker: `bun install && bunx tsc --noEmit`, `bun install && bun run test` (full unit suite), AND `bun install && bun run lint && bun run prettier --check .` before committing, so every commit on `feat/twr-unit-nav` stays 100% type-safe, green, and formatted.
- **E2E command & gates**: Run E2E with `docker compose -f docker-compose.e2e.yml up --build --abort-on-container-exit --exit-code-from e2e e2e`. Run the existing E2E suite before committing Task 5, and run the full E2E suite (including the new TWR E2E test) before committing Task 6.
- **Strict sequential execution & review checkpoints**: Execute Tasks 0 → 1 → 2 → 3 → [STOP & send commit hashes for user review] → 4 → 5 → 6 → [STOP & send results before PR]. Always judge test pass/fail by process exit code (`0`), never solely by Vitest stdout lines.
- **TypeScript & Prettier**: Strict mode, zero `any`, no semicolons, single quotes, trailing commas, 2-space indent, 100-char line width. Never export non-component helpers from `.tsx` files (`react-refresh/only-export-components`).
- **No `[0, 100]` clamp on `calculateMaxDrawdown`**: Preserve existing standing decision so unexpected data errors are never masked.
- **Auditor independence**: `services/invariants.ts` MUST NOT import from `services/accounting.ts` or `services/financeMath.ts`. All TWR recursion, unit conservation, and 7-metric recomputation rules must be implemented independently inside `services/invariants.ts`.
- **No changes to strategy rules, solvency thresholds, IRR cashflows, or raw market data**: Do NOT modify `services/strategies.ts` logic, LTV/bankruptcy triggers, `investorCashFlows`, `data/qqq-history.json`, or `data/qld-history.json` (which starts at `2000-03` through `2026-11`).
- **4-locale completeness**: Every new or modified UI string MUST be defined across all 4 locales (`en`, `fr`, `zh-CN`, `zh-TW`) in `services/i18n.tsx`.

---

## Review Focus

- **LTV non-finite guard (`cashPledgeRatio = 5e-324`, `ltvBasis = 'COLLATERAL'`)**: Both `simulationEngine.ts` and `invariants.ts` (`computeExpectedLtv`) must clamp non-finite LTV (`Infinity`/`NaN`) to `9999`, verified by a deterministic regression test and 30 consecutive exit-code-0 runs of `invariants.property.test.ts`. _(Pinned in Task 0)_
- **Sharpe `1e-9` stdDev floor on constant-yield cash**: Pure cash at 4% annual yield (with no flows, monthly deposits, or monthly withdrawals) must return `sharpeRatio === 0` rather than an IEEE 754 `~1e12` blowup. _(Pinned in Task 1 & Task 2)_
- **Recovery peak `1e-12` relative tolerance**: `val >= peak * (1 - 1e-12)` triggers recovery with `peak = Math.max(peak, val)` (no downward peak drift) in BOTH `'unitNav'` and `'totalValue'` modes. _(Pinned in Task 1 & Task 3)_
- **Same-month Rule 6b (`maxLtv > 100`, including Month 0 & final month) & Rule 7 rescue-deposit wipeout**: Near-zero equity (`<= 1e-6`) freezes `unitNav` ONLY when prior-month liabilities (`debtBalance + accruedInterest`) are `0`; whenever end-of-month `totalValue <= 1e-6 && totalLiability > 0` on ANY surviving month `t >= 0` (including Month 0 and last month `N - 1`), `unitNav` drops to `0` and `units = 0` immediately on month `t` and stays absorbed at `0` forever. _(Pinned in Task 2 & Task 3)_
- **Last-month-only first funding (`firstActiveIndex === N - 1`)**: Must return `cagr === 0` (never `NaN` or `Infinity`). _(Pinned in Task 1 & Task 2)_
- **Auditor unit conservation & 7-metric tampering**: `(units_t - units_{t-1}) * unitNav_t === C_t - W_t` (with unidirectional `dustTol`, excluding `unitNav === 0` months) and independent recomputation of all 7 surviving TWR metrics (`cagr`, `maxDrawdown`, `sharpeRatio`, `painIndex`, `maxRecoveryMonths`, `worstYearReturn`, `calmarRatio`) must each have passing & negative tampering tests. _(Pinned in Task 3)_
- **Neutral wipeout wording, step-aware NAV ticks, dynamic PDF growth title & dynamic-height E2E preservation**: Surviving-wipeout banner/table/PDF use neutral wording ("曾穿仓（单位净值已归零）" / "当前余额不代表原有投资已恢复", zero `recovered` keys/badges), banner MUST NOT show "all passed"; leveraged runs warn on `CAGR`/`Sharpe`/`Calmar` cards & table; on-page CAGR basis-change notice is visible; `#portfolio-growth-chart` Unit NAV mode uses step-aware `formatUnitNavTick(val, step)` (no `$`) while keeping toggle inside existing top header `div`; PDF growth chart title follows active `growthMode` (`'equity'` vs `'nav'`) and `AI Analysis Data` keeps top-level `AIDataItem[]` array format. _(Pinned in Task 4, Task 5 & Task 6)_

---

## File Structure

| File                                  | Action | Responsibility                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ------------------------------------- | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `types.ts`                            | Modify | Add required `unitNav: number` and `units: number` to `PortfolioState`.                                                                                                                                                                                                                                                                                                                                                                                     |
| `services/accounting.ts`              | Modify | Export `INITIAL_UNIT_NAV = 1` and `NAV_MIN_EQUITY = ACCOUNTING_EPSILON`.                                                                                                                                                                                                                                                                                                                                                                                    |
| `services/financeMath.ts`             | Modify | Add `MetricBasis`, `SHARPE_MIN_STD_DEV = 1e-9`, `RECOVERY_PEAK_REL_TOL = 1e-12`, `findFirstActiveNavIndex`, `computeDrawdownSeries`; upgrade `calculateMaxDrawdown`, `calculateSharpeRatio`, `calculateMaxRecoveryTime`, `calculateAnnualReturns`, `calculateUlcerIndex` to default to `'unitNav'` with Month-0 (`unitNav[0] === 0`) baseline `1.0`.                                                                                                        |
| `services/simulationEngine.ts`        | Modify | Capture `preFlowEquity` between Phase 1 and Phase 2; compute monthly `unitNav` and `units` (Rules 1–9 including debt-guarded Rule 6a/6b and Rule 7); switch all 7 metrics (`cagr`, `maxDrawdown`, `sharpeRatio`, `painIndex`, `maxRecoveryMonths`, `worstYearReturn`, `calmarRatio`) to Unit NAV (TWR).                                                                                                                                                     |
| `services/invariants.ts`              | Modify | Standalone (no `accounting.ts` / `financeMath.ts` imports) TWR `unitNav`/`units` recursion audit (`TWR_NAV_MISMATCH`), unit conservation check (`UNIT_CONSERVATION`), surviving 7-metric recomputation (`METRIC_MISMATCH`), and `assertBitIdenticalFastMode` coverage.                                                                                                                                                                                      |
| `services/solvencyBanner.ts`          | Modify | Add `hasSurvivingNavWipeout(res)` and `getNavWipeoutDate(res)` pure helpers.                                                                                                                                                                                                                                                                                                                                                                                |
| `services/i18n.tsx`                   | Modify | Add 4-locale (`en`, `fr`, `zh-CN`, `zh-TW`) TWR vs. Account Equity labels, surviving-wipeout banner/table copy, leveraged TWR guidance for cards & table, on-page CAGR basis-change notice, Unit NAV chart toggle labels, updated `MathModelModal` Unit NAV + metric explanations; update `bankruptcyDescNegativeShares` and delete unused `bankruptcyDesc`.                                                                                                |
| `components/SolvencyBanner.tsx`       | Modify | 3-state banner (red bankruptcy + optional amber wipeout sub-notice; amber surviving-wipeout warning without "all passed"; green all-passed).                                                                                                                                                                                                                                                                                                                |
| `components/PerformanceTable.tsx`     | Modify | Group TWR columns left of vertical divider (`...Sharpe`, `CAGR (TWR)`) and MWR/Account columns right (`IRR`, `Balance`), add basis legend, amber neutral `"Equity wiped out (Unit NAV = 0)"` (`statusNavWipedOut`) status badge + sort order, and leverage guidance callout + column tooltips when leveraged.                                                                                                                                               |
| `components/ChartTooltip.tsx`         | Modify | Support `formatType="nav"` (`val.toFixed(4)`, no `$` or `%`).                                                                                                                                                                                                                                                                                                                                                                                               |
| `services/chartAxis.ts`               | Modify | Export `getStepDecimalPlaces(step)` & `formatUnitNavTick(val, step)` (decimal places derived from tick `step`, no `$`); preserve step precision in `getCleanAxisConfig` ticks (e.g. `step = 0.025` keeps `1.025`).                                                                                                                                                                                                                                          |
| `components/ResultsDashboard.tsx`     | Modify | Use `computeDrawdownSeries` for `#drawdown-chart` and `calculateAnnualReturns` for Annual Returns chart; add `Account Equity ($)` / `Unit NAV (TWR)` toggle inside `#portfolio-growth-chart` top header with `formatUnitNavTick(val, step)` (no `$`) and `unitNavConfig`; pass `{ growthMode }` to `generateProfessionalReport`; add TWR section notes, on-page CAGR basis-change notice, and `subValue` leverage hint on `CAGR`, `Sharpe`, `Calmar` cards. |
| `components/MathModelModal.tsx`       | Modify | Add Unit NAV (TWR) card at the top of the modal grid alongside updated TWR/IRR formulas.                                                                                                                                                                                                                                                                                                                                                                    |
| `components/FinancialReportModal.tsx` | Modify | Display `Unit NAV` (`state.unitNav.toFixed(4)`) next to `LTV %` in semi-annual balance sheet headers.                                                                                                                                                                                                                                                                                                                                                       |
| `services/reportService.ts`           | Modify | Accept optional `{ growthMode?: 'equity'                                                                                                                                                                                                                                                                                                                                                                                                                    | 'nav' }`so growth chart title follows active view; add`Status` column (`Equity wiped out (Unit NAV = 0)`), neutral wipeout & leverage notes in Executive Summary/table, TWR/MWR column headers & chart captions, and per-item `metricBasis`, `navWipeout`, `navWipeoutDate`inside existing`AIDataItem[]` JSON array. |
| `services/__tests__/*.test.ts`        | Modify | Add Task 0 LTV finiteness test, `chartAxis.test.ts` step-precision tests, update existing `PortfolioState` test fixtures, `simulationEngine.test.ts:667`, `financialReport.test.ts`, `solvencyBanner.test.ts`, `reportService.test.ts`, and add full TWR unit, tampering, and `fast-check` property suites.                                                                                                                                                 |
| `e2e/twr_nav_view.spec.ts`            | Create | Playwright E2E test verifying `#portfolio-growth-chart` Unit NAV toggle (no `$` on ticks/tooltip, restoring `$` on switch back) and on-page CAGR basis-change notice.                                                                                                                                                                                                                                                                                       |

---

### Task 0: Non-Finite LTV Guard & Property-Test Stability Hardening

**Files:**

- Modify: `services/simulationEngine.ts`
- Modify: `services/invariants.ts`
- Modify: `services/__tests__/simulationEngine.test.ts`

- [ ] **Step 1: Write failing regression test for subnormal `cashPledgeRatio = 5e-324` with `ltvBasis = 'COLLATERAL'`**
  - In `services/__tests__/simulationEngine.test.ts`, add a deterministic regression test configuring 100% cash (`qqqWeight: 0, qldWeight: 0`), `initialCapital = 10000`, `leverage.enabled = true`, `cashPledgeRatio = 5e-324` (`Number.MIN_VALUE`), `ltvBasis = 'COLLATERAL'`, `withdrawType = 'FIXED'`, `withdrawValue = 1000`, `maxLtv = 80`.
  - Assert that LTV overflows cleanly to finite `9999` (never `Infinity` or `NaN`), triggers `LTV_EXCEEDED` bankruptcy on Month 0 with `result.history[0].ltv === 9999`, and `auditSimulationResult(data, config, result)` returns `[]` (zero violations).

- [ ] **Step 2: Guard non-finite LTV in both `services/simulationEngine.ts` and `services/invariants.ts`**
  - In `services/simulationEngine.ts` (Phase 3 LTV calculation):
    ```ts
    const rawLtv = ltvDenominator > 0 ? (totalLiability / ltvDenominator) * 100 : 9999
    currentState.ltv = totalLiability <= 0 ? 0 : Number.isFinite(rawLtv) ? rawLtv : 9999
    ```
  - In `services/invariants.ts` (`computeExpectedLtv`):
    ```ts
    const rawLtv = denominator > 0 ? (totalLiability / denominator) * 100 : 9999
    return Number.isFinite(rawLtv) ? rawLtv : 9999
    ```

- [ ] **Step 3: Run 30 consecutive property-test iterations (strict exit code 0), full tests, typecheck, and lint in Docker, then commit Task 0**
  - Run:
    ```bash
    docker compose run --rm test sh -c "bun install && for i in \$(seq 1 30); do echo \"=== Property run \$i/30 ===\"; bun run vitest run services/__tests__/invariants.property.test.ts || exit 1; done"
    docker compose run --rm test sh -c "bun install && bunx tsc --noEmit && bun run test"
    docker compose run --rm lint sh -c "bun install && bun run lint && bun run prettier --check ."
    ```
  - Verify EVERY command returns exit code `0` (do not rely on Vitest summary text alone).
  - Commit: `fix: clamp non-finite LTV overflow to 9999 in engine and auditor`

---

### Task 1: Domain Types, Accounting Constants & TWR Math Library

**Files:**

- Modify: `types.ts`
- Modify: `services/accounting.ts`
- Modify: `services/financeMath.ts`
- Modify: `services/simulationEngine.ts` (temporary explicit `'totalValue'` bridge + initial `unitNav`/`units` fields so all existing engine tests stay 100% green at Task 1 commit)
- Modify: `services/__tests__/financeMath.test.ts`
- Modify: `services/__tests__/strategies.test.ts`, `services/__tests__/strategies_flexible.test.ts`, `services/__tests__/financialReport.test.ts` (populate `unitNav: 1, units: ...` on `PortfolioState` literals for strict TypeScript)

- [ ] **Step 1: Add `unitNav` and `units` to `PortfolioState` and constants to `services/accounting.ts`**
  - In `types.ts`, add `unitNav: number` and `units: number` to `PortfolioState`.
  - In `services/accounting.ts`, export:
    - `export const INITIAL_UNIT_NAV = 1`
    - `export const NAV_MIN_EQUITY = ACCOUNTING_EPSILON`
  - Update explicit `PortfolioState` literals in `services/__tests__/strategies.test.ts`, `services/__tests__/strategies_flexible.test.ts`, and `services/__tests__/financialReport.test.ts` to include `unitNav` and `units` (`0` for bankrupt fixtures, `1` / `totalValue` for active fixtures).
  - In `services/simulationEngine.ts` (temporary bridge for Task 1 only, replaced cleanly in Task 2), initialize `unitNav: INITIAL_UNIT_NAV, units: 0` on `currentState` (and `unitNav: 0, units: 0` in bankrupt branches) and temporarily pass explicit `'totalValue'` to `calculateMaxDrawdown`, `calculateSharpeRatio`, `calculateMaxRecoveryTime`, `calculateAnnualReturns`, `calculateUlcerIndex` so every existing engine test passes unchanged at Task 1 commit.

- [ ] **Step 2: Write failing unit tests in `services/__tests__/financeMath.test.ts` for all TWR math functions & edge guards**
  - Add a small helper `makeState(overrides)` in `financeMath.test.ts` producing valid `PortfolioState` records (`unitNav`, `units`, `totalValue`, `date`).
  - Update ALL 11 existing `as PortfolioState[]` fixtures in `services/__tests__/financeMath.test.ts` (lines `83, 93, 107, 116, 152, 172, 183, 191, 199, 215, 223`) that previously omitted `unitNav`: explicitly pass `'totalValue'` to preserve legacy account-equity coverage (including lines `210-219` `0 -> 100 -> 120`), and add full parallel `'unitNav'` coverage using `makeState`.
  - Add failing tests covering:
    - `SHARPE_MIN_STD_DEV = 1e-9`: near-constant monthly returns with `~1e-15` IEEE 754 jitter (simulating 4% cash yield) return `0` in BOTH `'unitNav'` and `'totalValue'` modes (never astronomical values).
    - `calculateSharpeRatio(..., 'unitNav')`: skips dormant months where `prev.totalValue <= 1e-6`, includes bankruptcy transition `unitNav: 1 -> 0` (`-100%`), skips post-bankruptcy `0 -> 0`, and never silently falls back to `totalValue` if `unitNav` is `NaN`.
    - `RECOVERY_PEAK_REL_TOL = 1e-12`: `[1.0, 0.5, 1.0 - 5e-13, 1.0]` recovers at index 2 (`maxRecoveryMonths = 1`) with `peak` remaining `1.0` (verified by following with `1.0 - 2e-12` which counts as underwater!), in BOTH `'unitNav'` and `'totalValue'` modes; `[1.0, 0.5, 1.0 - 1e-6]` does NOT recover (`maxRecoveryMonths = 2`).
    - `findFirstActiveNavIndex`: returns `0` for `initialCapital > 0`, `0` for Month-0 bankruptcy (`unitNav = 0`), `k` for `initialCapital = 0` with first deposit at month `k`, and `-1` for all-empty (`totalValue = 0, unitNav = 1`).
    - `calculateMaxDrawdown`, `calculateUlcerIndex`, `calculateMaxRecoveryTime`, `calculateAnnualReturns`, and `computeDrawdownSeries` on `'unitNav'` mode for:
      - Normal rising/falling NAV series
      - Month-0 bankruptcy (`unitNav = [0, 0, 0]`): `maxDrawdown = 100`, `ulcerIndex = 100`, `maxRecoveryMonths = 2` (`N - 1`), `annualReturns` Year 0 = `-100%` (later years `0%`), `computeDrawdownSeries` = `[-100, -100, -100]`
      - `initialCapital = 0` delayed funding (`firstActiveIndex = k`): Ulcer Index averages over `k..N-1` without empty-month dilution; `initialCapital = 0` followed by Month-1 bankruptcy (`unitNav = [1, 0, 0]`) yields `ulcerIndex = 100`, `maxDrawdown = 100`, `annualReturns` = `-100%`
      - Empty never-funded series (`firstActiveIndex = -1`): all return `0` (and `computeDrawdownSeries` returns all `0`).

- [ ] **Step 3: Implement TWR math library in `services/financeMath.ts`**
  - Export `MetricBasis = 'unitNav' | 'totalValue'`, `SHARPE_MIN_STD_DEV = 1e-9`, `RECOVERY_PEAK_REL_TOL = 1e-12`.
  - Import `INITIAL_UNIT_NAV`, `NAV_MIN_EQUITY` from `./accounting`.
  - Implement `findFirstActiveNavIndex(history: PortfolioState[]): number`:
    - First index `i` where `(Number.isFinite(s.totalValue) && s.totalValue > NAV_MIN_EQUITY) || s.unitNav === 0`, else `-1`.
  - Implement `getSeriesValue(state: PortfolioState, basis: MetricBasis): number`:
    - Strictly returns `basis === 'unitNav' ? state.unitNav : state.totalValue` (no silent fallback!).
  - Implement `computeDrawdownSeries(history: PortfolioState[]): number[]`:
    - Operates on `unitNav`. If `history.length === 0` returns `[]`.
    - Initializes `peak = history[0].unitNav === 0 ? INITIAL_UNIT_NAV : -Infinity`.
    - For each state: if `unitNav > peak` update `peak`; compute `peak <= 0 ? 0 : Math.max(-100, ((unitNav - peak) / peak) * 100)`.
  - Update `calculateMaxDrawdown(history, basis = 'unitNav')`:
    - When `basis === 'unitNav' && history[0]?.unitNav === 0`, initialize `peak = INITIAL_UNIT_NAV`; otherwise `peak = -Infinity`. Preserve no `[0, 100]` clamp!
  - Update `calculateSharpeRatio(history, annualRiskFreeRate = 0, basis = 'unitNav')`:
    - In `'unitNav'` mode, collect `(curr - prev) / prev` ONLY when `Number.isFinite(prevState.totalValue) && prevState.totalValue > NAV_MIN_EQUITY && Number.isFinite(prev) && prev > 0 && Number.isFinite(curr)`.
    - In `'totalValue'` mode, keep existing `prev > 0` filter.
    - Guard `if (!Number.isFinite(stdDevMonthly) || stdDevMonthly <= SHARPE_MIN_STD_DEV) return 0`.
  - Update `calculateMaxRecoveryTime(history, basis = 'unitNav')`:
    - In `'unitNav'` mode, if `history[0]?.unitNav === 0`, return `Math.max(0, history.length - 1)`.
    - For both modes: recovery condition `peak === -Infinity || val >= peak * (1 - RECOVERY_PEAK_REL_TOL)`; on recovery set `peak = Math.max(peak, val)`, update `maxRecovery`, reset `currentUnderperformingMonths = 0`; else increment `currentUnderperformingMonths`.
  - Update `calculateAnnualReturns(history, basis = 'unitNav')`:
    - For first entry of a year at `index === 0`: in `'unitNav'` mode, if `val === 0` set `start = INITIAL_UNIT_NAV`, else `start = val`; in `'totalValue'` mode keep `start = val`.
    - For `index > 0`, `start = getSeriesValue(history[index - 1], basis)`.
    - Preserve `data.start <= 0 ? 0` guard for post-bankruptcy years and `'totalValue'` mode.
  - Update `calculateUlcerIndex(history, basis = 'unitNav')`:
    - In `'unitNav'` mode: find `firstActive = findFirstActiveNavIndex(history)`; if `firstActive === -1` return `0`; initialize `peak = firstActive > 0 ? history[firstActive - 1].unitNav : INITIAL_UNIT_NAV` (fallback to `INITIAL_UNIT_NAV` if non-finite or `<= 0`); loop `i = firstActive .. history.length - 1` and divide by `history.length - firstActive`.
    - In `'totalValue'` mode: preserve existing full-history loop.

- [ ] **Step 4: Run targeted tests, typecheck, full unit suite, and lint in Docker, then commit Task 1**
  - Run:
    ```bash
    docker compose run --rm test sh -c "bun install && bun run vitest run services/__tests__/financeMath.test.ts"
    docker compose run --rm test sh -c "bun install && bunx tsc --noEmit && bun run test"
    docker compose run --rm lint sh -c "bun install && bun run lint && bun run prettier --check ."
    ```
  - Commit: `feat: add PortfolioState unitNav/units fields and TWR math primitives`

---

### Task 2: Engine TWR Recursion, Metric Switch & Core Regression Tests

**Files:**

- Modify: `services/simulationEngine.ts`
- Modify: `services/__tests__/simulationEngine.test.ts`

- [ ] **Step 1: Write failing TWR engine regression tests in `services/__tests__/simulationEngine.test.ts`**
  - Update `simulationEngine.test.ts:667` (`ZeroInit`, `initialCapital = 0`, monthly QQQ +1%/mo DCA over 12 snapshots) to expect `result.metrics.cagr` close to `(Math.pow(1.01, 12) - 1) * 100` (instead of `0`) and `result.metrics.maxDrawdown === 0`.
  - Add deterministic regression tests covering every requirement from the spec:
    1. **Pure cash, 0% yield, monthly withdrawal (`-2,000`/mo, surviving)**: every month `unitNav === 1`, `units === totalValue`, `maxDrawdown === 0`, `painIndex === 0`, `worstYearReturn === 0`, `maxRecoveryMonths === 0`, `sharpeRatio === 0`, `cagr === 0`, `irr === 0`, `calmarRatio === 0`, while `finalBalance === initialCapital - 2000 * (N - 1)`.
    2. **Pure cash, 4% annual yield — 3 sub-cases (no flows, monthly `+2,000` deposit, monthly `-2,000` withdrawal, surviving)**: assert `sharpeRatio === 0` (verifies `1e-9` stdDev guard!), `maxDrawdown === 0`, `painIndex === 0`, `maxRecoveryMonths === 0`, `cagr` ≈ `4%` and `irr` ≈ `4%` within `1e-6`.
    3. **Zero external cash flows (`C_t = 0, W_t = 0` for `t >= 1`, `C_0 > 0, leverage.enabled = false`) across all 5 strategies on volatile multi-year `MARKET_DATA` slice**: assert `unitNav_t` matches `totalValue_t / initialCapital` within `1e-9` relative tolerance, and all 5 metrics (`maxDrawdown`, `sharpeRatio`, `painIndex`, `maxRecoveryMonths`, `calculateAnnualReturns`) match between `'unitNav'` and `'totalValue'` — specifically using relative tolerance `1e-9 * Math.max(1, Math.abs(expected))` for `sharpeRatio` and floating metrics and strict equality for `maxRecoveryMonths`, plus `|cagr - irr| <= 1e-6 * max(1, |cagr|)`.
    4. **Zero initial capital + yearly December DCA (QQQ +1%/mo)**: pre-deposit months freeze `unitNav === 1` without distorting Sharpe; post-deposit TWR `cagr` matches `(1.01^12 - 1) * 100`.
    5. **First funding on the very last month (`initialCapital = 0`, 3 snapshots, deposit only at `t = 2`)**: assert `cagr === 0`, `sharpeRatio === 0`, `maxDrawdown === 0`, `painIndex === 0`, all finite.
    6. **Leveraged borrowing & 3 interest modes (`MONTHLY`, `MATURITY`, `CAPITALIZED`)**:
       - Zero-rate flat market with annual borrow `W_t`: `unitNav` stays `1.0` across borrowing months while `units === totalValue`; `maxDrawdown === 0`.
       - Non-zero loan interest rate: all 3 modes reduce Month-1 `unitNav` identically by `-interestDue / E_0`; subsequent market move amplifies `unitNav` return by exact prior leverage `A_{t-1} / E_{t-1}`.
    7. **Month-0 bankruptcy (`LTV_EXCEEDED` and `NEGATIVE_CASH`) & mid-run bankruptcy (all 3 reasons)**: `unitNav === 0`, `units === 0` on and after bankruptcy month; Month-0 bankruptcy has `maxRecoveryMonths === N - 1`, `painIndex === 100`, `worstYearReturn === -100`, `maxDrawdown === 100`, `cagr === -100`, `calmarRatio === -100`.
    8. **Debt-free empty-then-refunded dormant revival (Rule 6a — test-only custom `strategyFunc`)**: construct a test-only custom `StrategyFunction` that withdraws 100% of unleveraged cash to `0`, stays empty for 2 months, and then re-deposits; verify ONLY `unitNav`/`units` recursion (frozen during empty months, excluded from Sharpe, rebuilding `units` at frozen `unitNav` and resuming compounding) — do NOT pass this custom-strategy run to `auditSimulationResult`.
    9. **`maxLtv > 100` (`maxLtv = 150`) same-month debt-carrying zero-equity wipeout (Rule 6b)**:
       - Subcase 9a (**Month-0 wipeout**): Month-0 borrow brings `E_0 <= 1e-6` with `L_0 > 0` (surviving at `maxLtv = 150`), and Month-1 market rises so `E_1 > 0`: assert `isBankrupt === false`, **`unitNav_0 === 0`**, `units_0 === 0`, stays `0` at Month 1, `maxDrawdown === 100`, `painIndex === 100`, `worstYearReturn === -100`, `maxRecoveryMonths === N - 1`, `cagr === -100`, `calmarRatio === -1`.
       - Subcase 9b (**Mid-run same-month wipeout**): Month `t >= 1` borrow brings `E_t <= 1e-6` with `L_t > 0` (surviving at `maxLtv = 150`), and Month `t + 1` market rises so `E_{t+1} > 0`: assert **`unitNav_t === 0` and `units_t === 0` immediately on month `t`**, staying `0` at `t + 1`, `maxDrawdown === 100`, `cagr === -100`, `calmarRatio === -1`.
       - Subcase 9c (**Last-month-only wipeout**): prior months stay positive and only the very last month `t = N - 1` hits `E_{N-1} <= 1e-6` with `L_{N-1} > 0` (surviving at `maxLtv = 150`): assert `unitNav_{N-1} === 0`, `units_{N-1} === 0`, `maxDrawdown === 100`, `cagr === -100`, `calmarRatio === -1`.
       - Subcase 9d (**Market-crash wipeout**): leveraged crash brings `E_t^{pre} <= 0` with `maxLtv = 150` (surviving): `unitNav_t === 0`, `units_t === 0` absorbing, `calmarRatio === -1`.
    10. **Rescue-deposit wipeout (Rule 7)**: leveraged crash drives `E_t^{pre} < 0`, same-month large DCA deposit brings `LTV <= maxLtv` so account survives (`isBankrupt === false`, `finalBalance > 0`), assert `unitNav === 0` and `units === 0` from month `t` onward, `maxDrawdown === 100`, `cagr === -100`, `calmarRatio === -1`, while `irr` remains finite and distinct from `-100`.
    11. **Fast-mode bit-identical parity (`recordEvents: false` vs `true`)**: verify `unitNav`, `units`, and all metrics match with `Object.is`.

- [ ] **Step 2: Implement TWR recursion and metric switch in `services/simulationEngine.ts`**
  - Import `INITIAL_UNIT_NAV`, `NAV_MIN_EQUITY` from `./accounting` and `findFirstActiveNavIndex` from `./financeMath`.
  - On `isBankrupt` fast-forward branch (`index > bankruptcyIndex`): push `unitNav: 0, units: 0`.
  - For `index > 0`, immediately AFTER Phase 1 (Banking: cash interest + debt service) and BEFORE Phase 2 (`strategyFunc`), compute:
    ```ts
    const preFlowAssets =
      currentState.shares.QQQ * dataRow.qqqClose +
      currentState.shares.QLD * dataRow.qldClose +
      currentState.cashBalance
    const preFlowLiability = currentState.debtBalance + currentState.accruedInterest
    const preFlowEquity = preFlowAssets - preFlowLiability
    ```
  - In Phase 4 (with `totalLiability = currentState.debtBalance + currentState.accruedInterest`):
    - If `isBankrupt`: `currentState.unitNav = 0`, `currentState.units = 0`.
    - Else if `currentState.totalValue <= NAV_MIN_EQUITY && totalLiability > 0` (**Same-month Rule 6b, applies to ALL months `index >= 0` including Month 0 and last month**):
      `currentState.unitNav = 0`, `currentState.units = 0`.
    - Else if `index === 0`: `currentState.unitNav = INITIAL_UNIT_NAV`, `currentState.units = currentState.totalValue / INITIAL_UNIT_NAV`.
    - Else (surviving `index >= 1`, using `prev = history[index - 1]` and `prevTotalLiability = prev.debtBalance + prev.accruedInterest`):
      - If `prev.unitNav <= 0`: absorbing wipeout → `currentState.unitNav = 0`, `currentState.units = 0`.
      - Else if `prev.totalValue <= NAV_MIN_EQUITY`:
        - If `prevTotalLiability > 0` (defensive guard): `currentState.unitNav = 0`, `currentState.units = 0`.
        - Else (Rule 6a, debt-free dormant): `currentState.unitNav = prev.unitNav`, `currentState.units = currentState.totalValue / currentState.unitNav`.
      - Else (`prev.totalValue > NAV_MIN_EQUITY && prev.unitNav > 0`):
        - If `preFlowEquity <= 0` (Rule 7): `currentState.unitNav = 0`, `currentState.units = 0`.
        - Else:
          - `const nextUnitNav = prev.unitNav * (preFlowEquity / prev.totalValue)`
          - `const nextUnits = nextUnitNav > 0 ? currentState.totalValue / nextUnitNav : 0`
          - If `!Number.isFinite(nextUnitNav) || nextUnitNav <= 0 || !Number.isFinite(nextUnits)` (Rule 8): `currentState.unitNav = 0`, `currentState.units = 0`.
          - Else: `currentState.unitNav = nextUnitNav`, `currentState.units = nextUnits`.
  - Switch final metrics block to Unit NAV (TWR):
    - `const firstActiveIndex = findFirstActiveNavIndex(history)`
    - `const activeElapsedMonths = firstActiveIndex === -1 ? 0 : Math.max(0, history.length - 1 - firstActiveIndex)`
    - `cagr`:
      - If `isBankrupt`: `-100`
      - Else if `firstActiveIndex === -1`: `0`
      - Else if `finalState.unitNav <= 0`: `-100`
      - Else if `activeElapsedMonths === 0`: `0` (includes last-month-only first funding!)
      - Else: `calculateCAGR(history[firstActiveIndex].unitNav, finalState.unitNav, activeElapsedMonths / 12)`
    - `maxDrawdown = isBankrupt ? 100 : calculateMaxDrawdown(history)`
    - `calmarRatio = isBankrupt ? -100 : mdd > 0 ? cagr / mdd : 0`
    - `sharpeRatio`: `calculateSharpeRatio(history, config.cashYieldAnnual)` (finite guard -> `0`)
    - `maxRecoveryMonths = calculateMaxRecoveryTime(history)` (already handles Month-0 `unitNav === 0 -> elapsedMonths`)
    - `worstYearReturn = isFirstMonthBankruptcy ? -100 : Math.min(...calculateAnnualReturns(history).map((r) => r.return), 0)`
    - `painIndex = isFirstMonthBankruptcy ? 100 : calculateUlcerIndex(history)`
    - Keep `finalBalance`, `realFinalBalance`, `irr`, `inflationRate` unchanged.

- [ ] **Step 3: Run targeted tests, typecheck, full unit suite, and lint in Docker, then commit Task 2**
  - Run:
    ```bash
    docker compose run --rm test sh -c "bun install && bun run vitest run services/__tests__/simulationEngine.test.ts services/__tests__/solvency_scenarios.test.ts"
    docker compose run --rm test sh -c "bun install && bunx tsc --noEmit && bun run test"
    docker compose run --rm lint sh -c "bun install && bun run lint && bun run prettier --check ."
    ```
  - Commit: `feat: compute monthly unitNav/units TWR series and switch strategy metrics`

---

### Task 3: Independent TWR Auditor, Unit Conservation & Property Tests

**Files:**

- Modify: `services/invariants.ts`
- Modify: `services/__tests__/invariants.test.ts`
- Modify: `services/__tests__/invariants.property.test.ts`

- [ ] **Step 1: Write failing tampering tests (`invariants.test.ts`) and property tests (`invariants.property.test.ts`)**
  - In `services/__tests__/invariants.test.ts`, add negative tampering tests verifying `auditSimulationResult` reports exact error codes:
    - Mutating `state.unitNav` on a surviving month → `TWR_NAV_MISMATCH`.
    - Mutating `state.units` (while keeping `totalValue` intact) → `TWR_NAV_MISMATCH` and `UNIT_CONSERVATION`.
    - Mutating `state.unitNav` / `state.units` to `NaN` or negative → `NON_FINITE` / `NEGATIVE_BALANCE`.
    - Mutating `state.unitNav` or `state.units` to non-zero on a bankruptcy or post-bankruptcy month → `BANKRUPTCY_ABSORPTION`.
    - Mutating `state.unitNav` on a `maxLtv = 150` debt-carrying zero-equity month to remain frozen (`1.0` instead of `0`) → `TWR_NAV_MISMATCH`.
    - Mutating EACH of the 7 surviving TWR metrics individually (`cagr`, `maxDrawdown`, `sharpeRatio`, `painIndex`, `maxRecoveryMonths`, `worstYearReturn`, `calmarRatio`) → **`METRIC_MISMATCH`** (7 distinct assertions!).
    - Positive test: dust-clamped month (`[-1e-6, 0) -> 0`) passes `UNIT_CONSERVATION` with zero violations.
    - Fast-mode parity tampering: mutating `fastResult.history[t].unitNav` or `fastResult.history[t].units` → `FAST_MODE_PARITY`.
  - In `services/__tests__/invariants.property.test.ts`, add a `fast-check` property asserting that for arbitrary surviving zero-flow (`contributionAmount = 0`, `leverage.enabled = false`, `initialCapital > 0`) portfolios across all 5 strategies, TWR metrics (`basis = 'unitNav'`) and Account Equity metrics (`basis = 'totalValue'`) match — specifically using `Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b))` for `sharpeRatio` and all floating metrics and `===` for `maxRecoveryMonths`! (All existing randomized property tests automatically exercise the newly added `TWR_NAV_MISMATCH`, `UNIT_CONSERVATION`, and `METRIC_MISMATCH` checks.)

- [ ] **Step 2: Extend `services/invariants.ts` with completely standalone TWR, unit-conservation, and 7-metric checks**
  - Keep ZERO imports from `services/accounting.ts` or `services/financeMath.ts`. Define local constants: `INITIAL_NAV = 1`, `SHARPE_MIN_STD = 1e-9`, `RECOVERY_REL_TOL = 1e-12` (alongside existing `DUST_EPSILON = 1e-6`).
  - Add `unitNav` and `units` to:
    - per-state `stateNumbers` finiteness checks (`NON_FINITE`)
    - `nonNegativeChecks` (`NEGATIVE_BALANCE`)
    - bankruptcy & post-bankruptcy `mustBeZero` checks (`BANKRUPTCY_ABSORPTION`)
    - Month-0 bankruptcy checks (`if (bankruptcyIndex === 0)`): also assert `result.metrics.maxRecoveryMonths === Math.max(0, result.history.length - 1)` alongside existing `painIndex === 100` and `worstYearReturn === -100`
    - `assertBitIdenticalFastMode` (`FAST_MODE_PARITY`)
  - Add independent per-month TWR recursion check (`TWR_NAV_MISMATCH`):
    - If `state.totalValue <= DUST_EPSILON && totalLiabilities > 0` (**Same-month Rule 6b, applies to all `t >= 0` including Month 0 and last month**): expect `unitNav = 0, units = 0`.
    - Else at `t = 0` (surviving): expect `unitNav = 1`, `units = state.totalValue / 1`.
    - Else at `t >= 1` (surviving): independently compute `prevLiability = prev.debtBalance + prev.accruedInterest` and `preFlowEquity = prevAssets - prevLiabilities + priceGain + cashInterest - interestDue`; mirror absorbing `prev.unitNav <= 0`, Rule 6a, Rule 7, Rule 8, and normal recursion to obtain `expectedUnitNav` and `expectedUnits`; assert `state.unitNav` vs `expectedUnitNav` and `state.units` vs `expectedUnits` with `isWithinInvariantTol`.
    - Also assert `state.unitNav > 0` ⇒ `isWithinInvariantTol(state.units * state.unitNav, state.totalValue, bsScale)` and `state.unitNav === 0` ⇒ `state.units === 0`.
  - Add independent unit conservation check (`UNIT_CONSERVATION`):
    - Skip when `state.unitNav === 0` (bankrupt or wiped-out month; same-month Rule 6b ensures `totalAssets >= totalLiabilities` on all `unitNav > 0` months).
    - At `t = 0`: assert `isWithinEquityDustTol(state.units * state.unitNav, config.initialCapital - borrowAmount, bridgeScale0, dustTol)`.
    - At `t >= 1` (when `prev.unitNav > 0`):
      - `actualUnitFlow = (state.units - prev.units) * state.unitNav`
      - `expectedFlow = dcaFlow - borrowAmount` (if debt-free sub-dust dormant `0 < prev.totalValue <= DUST_EPSILON && prevLiability <= 0`, add `priceGain + cashInterest` since `unitNav` was frozen over sub-dust holdings; when `prev.totalValue === 0` that term is exact `0`)
      - Assert `isWithinEquityDustTol(actualUnitFlow, expectedFlow, bridgeScale, dustTol)`.
  - Add standalone `auditSurvivingTwrMetrics(result, config, violations)` (runs when `!result.isBankrupt && result.history.length > 0` and all states are finite):
    - Independently compute from `result.history`:
      - `expectedFirstActive` (first `i` with `totalValue > DUST_EPSILON || unitNav === 0`)
      - `expectedCagr` (handling `firstActive === -1 -> 0`, `endNav <= 0 -> -100`, `activeElapsedMonths === 0 -> 0`)
      - `expectedMaxDrawdown` (on `unitNav`, peak initialized from `unitNav[0] === 0 ? 1 : -Infinity`, no `[0, 100]` clamp)
      - `expectedSharpe` (active months `prev.totalValue > DUST_EPSILON && prev.unitNav > 0`, population stdDev `<= 1e-9 -> 0`, `rf = config.cashYieldAnnual`)
      - `expectedPainIndex` (over `firstActive..N-1` with initial peak `firstActive > 0 && Number.isFinite(history[firstActive - 1].unitNav) && history[firstActive - 1].unitNav > 0 ? history[firstActive - 1].unitNav : 1`)
      - `expectedMaxRecoveryMonths` (`unitNav[0] === 0 ? N - 1`, else `val >= peak * (1 - 1e-12)` with `peak = Math.max(peak, val)`)
      - `expectedWorstYearReturn` (calendar-year `unitNav` returns, `Math.min(..., 0)`)
      - `expectedCalmar` (`expectedMaxDrawdown > 0 ? expectedCagr / expectedMaxDrawdown : 0`)
    - Compare all 6 floating metrics with `isWithinInvariantTol(..., Math.max(1, Math.abs(expected), Math.abs(actual)))` and `maxRecoveryMonths` with `===`, emitting `METRIC_MISMATCH` on mismatch.

- [ ] **Step 3: Run invariant tests, property tests, typecheck, full unit suite, and lint in Docker, then commit Task 3 and STOP for user review**
  - Run:
    ```bash
    docker compose run --rm test sh -c "bun install && bun run vitest run services/__tests__/invariants.test.ts services/__tests__/invariants.property.test.ts"
    docker compose run --rm test sh -c "bun install && bunx tsc --noEmit && bun run test"
    docker compose run --rm lint sh -c "bun install && bun run lint && bun run prettier --check ."
    ```
  - Commit: `test: add independent TWR recursion, unit conservation, and 7-metric auditor checks`
  - **CHECKPOINT: STOP after Task 3 commit and report all commit hashes (docs + Tasks 0–3) to the user for review before starting Task 4.**

---

### Task 4: Four-Locale i18n, Solvency Helpers & Bundled Copy Cleanup

**Files:**

- Modify: `services/solvencyBanner.ts`
- Modify: `services/i18n.tsx`
- Modify: `services/__tests__/solvencyBanner.test.ts`
- Modify: `services/__tests__/financialReport.test.ts`

- [ ] **Step 1: Write failing unit tests in `solvencyBanner.test.ts` and `financialReport.test.ts`**
  - In `services/__tests__/solvencyBanner.test.ts`:
    - Add tests for `hasSurvivingNavWipeout(res)` and `getNavWipeoutDate(res)`: returns `false`/`null` for normal surviving runs and bankrupt runs (`isBankrupt = true`), and returns `true`/first-zero-NAV-date for surviving runs containing `unitNav === 0`.
    - Update i18n completeness test to assert all new 4-locale TWR/wipeout/leverage/CAGR-change keys are non-empty strings across `en`, `fr`, `zh-CN`, `zh-TW`.
    - Assert updated `bankruptcyDescNegativeShares` phrasing across all 4 locales conveys insufficient holdings to cover withdrawals.
    - Remove legacy `dict.bankruptcyDesc` assertion and instead assert `dict.bankruptcyDesc === undefined` across all 4 locales.
  - In `services/__tests__/financialReport.test.ts`:
    - Update lines 85–99 from asserting old account-equity disclaimer to asserting the new 4-locale **Unit NAV (TWR)** disclosures on `math_cagr_expl`, `math_dd_expl`, `math_sharpe_expl`, `math_calmar_expl`, `math_pain_expl`, and the new `math_twr` / `math_twr_expl` / `math_twr_formula` keys!

- [ ] **Step 2: Implement `services/solvencyBanner.ts` helpers and 4-locale `services/i18n.tsx` updates**
  - In `services/solvencyBanner.ts`, export `hasSurvivingNavWipeout` and `getNavWipeoutDate`.
  - In `services/i18n.tsx`, across ALL 4 locales (`en`, `fr`, `zh-CN`, `zh-TW`):
    - **Bundled cleanup**:
      - Delete `bankruptcyDesc` from all 4 locales.
      - Update `bankruptcyDescNegativeShares`:
        - `en`: `'The following strategies had insufficient holdings in an asset to cover withdrawals and were liquidated:'`
        - `fr`: `'Les stratégies suivantes disposaient de positions insuffisantes sur un actif pour couvrir les retraits et ont été liquidées :'`
        - `zh-CN`: `'以下策略某项持仓不足以支付取款并已被清算：'`
        - `zh-TW`: `'以下策略某項持倉不足以支付提款並已被清算：'`
    - **TWR vs. Account Equity labels & notes**:
      - Update `bestCagr` (`Best CAGR (TWR)` / `Meilleur CAGR (TWR)` / `最高年化回报 (CAGR · TWR)` / `最高年化回報 (CAGR · TWR)` — keep `CAGR` visible for `e2e/calculation.spec.ts`!).
      - Update `col_cagr` (`CAGR (TWR)` / `CAGR (TWR)` / `年化 (TWR)` / `年化 (TWR)`), `col_irr` (`IRR (MWR)` / `TRI (MWR)` / `内部收益率 (IRR)` / `內部收益率 (IRR)`).
      - Add `twrRiskSectionNote`, `twrRatioSectionNote`, `tableBasisLegend`, `drawdownBasisSubtitle`, `annualReturnsBasisSubtitle`, `growthModeEquity`, `growthModeUnitNav`, `portfolioGrowthUnitNav`, `unitNavLabel`.
    - **On-page CAGR basis-change notice (`cagrBasisChangeNotice`)**:
      - Explain CAGR now uses Unit NAV (TWR) and why DCA runs show lower CAGR than before (added contributions no longer counted as profit; compare with IRR for DCA timing).
    - **Neutral surviving wipeout warning keys (NO `recovered` in key names or badges!)**:
      - `solvencyWipeoutAlert`, `solvencyWipeoutDesc` (explicitly states "当前余额不代表原有投资已恢复" / "current balance does not mean the original investment recovered" in all 4 locales), `solvencyWipeoutSubNotice`, `statusNavWipedOut` ("曾穿仓（单位净值已归零）" / "曾穿倉（單位淨值已歸零）" / "Equity wiped out (Unit NAV = 0)" / "Fonds propres épuisés (VL = 0)").
    - **Leveraged TWR guidance keys**:
      - `leverageTwrCardHint` (for `CAGR`, `Sharpe`, `Calmar` cards) and `leverageTwrTableHint` (for `PerformanceTable` callout & column tooltips), guiding users to review alongside `IRR`, `Final Balance`, and `LTV`.
    - **MathModelModal keys**:
      - Add `math_twr`, `math_twr_expl`, `math_twr_formula`.
      - Update `math_cagr`, `math_cagr_expl`, `math_cagr_formula`, `math_dd_expl`, `math_dd_formula`, `math_sharpe_expl`, `math_calmar`, `math_calmar_expl`, `math_calmar_formula`, `math_pain_expl` to accurately reflect Unit NAV (TWR), `stdDev <= 1e-9 -> 0`, and `Calmar = CAGR (TWR) / MaxDD (TWR)`.

- [ ] **Step 3: Run targeted tests, typecheck, full unit suite, and lint in Docker, then commit Task 4**
  - Run:
    ```bash
    docker compose run --rm test sh -c "bun install && bun run vitest run services/__tests__/solvencyBanner.test.ts services/__tests__/financialReport.test.ts services/__tests__/i18n.test.ts"
    docker compose run --rm test sh -c "bun install && bunx tsc --noEmit && bun run test"
    docker compose run --rm lint sh -c "bun install && bun run lint && bun run prettier --check ."
    ```
  - Commit: `feat: add 4-locale TWR/wipeout/leverage copy and clean up legacy bankruptcyDesc`

---

### Task 5: Dashboard UI, Charts, Table, Banner & Modals

**Files:**

- Modify: `services/chartAxis.ts`
- Modify: `services/__tests__/chartAxis.test.ts`
- Modify: `components/SolvencyBanner.tsx`
- Modify: `components/PerformanceTable.tsx`
- Modify: `components/ChartTooltip.tsx`
- Modify: `components/ResultsDashboard.tsx`
- Modify: `components/MathModelModal.tsx`
- Modify: `components/FinancialReportModal.tsx`

- [ ] **Step 1: Add step-aware `formatUnitNavTick` & tick precision preservation in `services/chartAxis.ts` + tests**
  - Export `getStepDecimalPlaces(step)` and `formatUnitNavTick(val, step)` (no `$`; decimal places derived from `step`, e.g. `step = 0.025` → 3 decimals: `1.000`, `1.025`, `1.050`, `1.075`).
  - Update `getCleanAxisConfig` tick rounding to preserve at least `getStepDecimalPlaces(cleanStep)` decimal digits (so `1.025` with `step = 0.025` is never rounded to `1.02`).
  - Add unit tests in `services/__tests__/chartAxis.test.ts` covering `step = 0.025`, `0.25`, `0.2`, `2.5`, `5` and verifying `formatUnitNavTick` never outputs `$`.

- [ ] **Step 2: Upgrade `components/SolvencyBanner.tsx` for 3-state neutral surviving wipeout alerts**
  - Compute `wipedOutStrategies = results.filter(hasSurvivingNavWipeout)`.
  - State 1 (`hasBankruptcy`): keep red bankruptcy alert; if `wipedOutStrategies.length > 0`, render an amber sub-block listing each wiped-out strategy (`name (wipeoutDate · statusNavWipedOut)`) with `solvencyWipeoutSubNotice` ("当前余额不代表原有投资已恢复").
  - State 2 (`!hasBankruptcy && wipedOutStrategies.length > 0`): render amber warning banner (`solvencyWipeoutAlert` + `solvencyWipeoutDesc` + strategy pills using `statusNavWipedOut`) together with the same 3-column summary stats strip (`worstDrawdownAcrossAll`, `longestUnderwater`, `peakLtvObserved`/`peakBetaObserved`) used in the red and green states — **MUST NOT render `solvencyAllSurvived` ("全部通过")**.
  - State 3 (`!hasBankruptcy && wipedOutStrategies.length === 0`): keep green `solvencyAllSurvived` banner.

- [ ] **Step 3: Upgrade `components/PerformanceTable.tsx` for basis grouping, neutral wipeout badge & leverage guidance**
  - Reorder columns cleanly around the existing vertical divider (`border-l`):
    - Left: `strategyName`, `isBankrupt` (status)
    - TWR group: `maxDrawdown`, `maxRecoveryMonths`, `painIndex`, `worstYearReturn`, `calmarRatio`, `sharpeRatio`, `cagr`
    - Right of `border-l` (Account / MWR group): `irr`, `finalBalance`
  - Add compact basis legend in the table header/subheader bar (`tableBasisLegend`).
  - When `results.some((r) => r.isLeveraged)`, render the amber/slate leverage guidance bar (`leverageTwrTableHint`) above the table and attach `title={t('leverageTwrCardHint')}` on `cagr`, `sharpeRatio`, and `calmarRatio` `<th>` cells.
  - In `col_status` cell: render amber badge `t('statusNavWipedOut')` ("曾穿仓（单位净值已归零）", with `title={getNavWipeoutDate(res)}`) when `hasSurvivingNavWipeout(res)`; sort status as `isBankrupt ? 2 : hasSurvivingNavWipeout(res) ? 1 : 0`.

- [ ] **Step 4: Upgrade `components/ChartTooltip.tsx`, `components/ResultsDashboard.tsx`, `components/MathModelModal.tsx`, and `components/FinancialReportModal.tsx`**
  - In `components/ChartTooltip.tsx`: extend `formatType` union with `'nav'`, formatting `val.toFixed(4)` (no `$`, no `%`).
  - In `components/ResultsDashboard.tsx`:
    - Import `formatUnitNavTick` from `../services/chartAxis`.
    - Add `growthMode` state (`'equity' | 'nav'`, default `'equity'`).
    - Keep `dataMaxVal` & `window.__CHART_GLOBAL_MAX` computed on `totalValue` (`$` equity) so `e2e/chart_axis.spec.ts` stays untouched; compute `dataMaxNav` & `unitNavConfig = getCleanAxisConfig(0, Math.max(1, dataMaxNav))` separately for `'nav'` mode, derive `activeGrowthConfig = growthMode === 'nav' ? unitNavConfig : growthConfig`, build `chartData` from `growthMode === 'nav' ? (res.history[idx]?.unitNav ?? 0) : (res.history[idx]?.totalValue ?? 0)` with `row['_yAnchor'] = activeGrowthConfig.maxBound`, and compute zoomed `currentGrowthConfig` from `visibleChartData` using `activeGrowthConfig` as the unzoomed fallback; select `tickFormatter` (`formatCompactCurrencyTick` vs `(val) => formatUnitNavTick(val, currentGrowthConfig.step)`) and tooltip `formatType` (`'currency'` vs `'nav'`) by `growthMode`.
    - Place the `Account Equity ($)` / `Unit NAV (TWR)` segmented toggle inside `#portfolio-growth-chart`'s **existing top header `div`** (`data-testid="growth-mode-equity"` / `data-testid="growth-mode-nav"`), keeping `#portfolio-growth-chart > div:last-child` as the dynamic-height chart wrapper (preserving `e2e/dynamic_height.spec.ts`).
    - Replace inline `drawdownData` and Y-axis `ticks` loops with `computeDrawdownSeries(res.history)` from `services/financeMath.ts`; add `drawdownBasisSubtitle`.
    - Replace inline `annualReturnsData` reduce with `calculateAnnualReturns(res.history)` from `services/financeMath.ts`; add `annualReturnsBasisSubtitle`.
    - Pass `note={t('twrRiskSectionNote')}` to `perspective_risk`, `note={t('twrRatioSectionNote')}` to `perspective_ratio`, and render the on-page `cagrBasisChangeNotice` (`data-testid="cagr-basis-notice"`) in the `perspective_return` section.
    - When `leveragedProfiles.length > 0`, pass `subValue={t('leverageTwrCardHint')}` to `bestCAGR`, `bestSharpe`, and `bestCalmar` `MetricCard`s.
  - In `components/MathModelModal.tsx`: prepend `{ title: t('math_twr'), expl: t('math_twr_expl'), formula: t('math_twr_formula') }` to the `metrics` array.
  - In `components/FinancialReportModal.tsx`: show `{t('unitNavLabel')}: {state.unitNav.toFixed(4)}` alongside `marginLtv` in each semi-annual balance sheet card header.

- [ ] **Step 5: Verify TypeScript typecheck, full unit suite, lint, build, AND existing Playwright E2E suite in Docker, then commit Task 5**
  - Run:
    ```bash
    docker compose run --rm test sh -c "bun install && bunx tsc --noEmit && bun run test"
    docker compose run --rm lint sh -c "bun install && bun run lint && bun run prettier --check ."
    docker compose run --rm test sh -c "bun install && bun run build"
    docker compose -f docker-compose.e2e.yml up --build --abort-on-container-exit --exit-code-from e2e e2e
    ```
  - Commit: `feat: distinguish TWR unit NAV and account equity across dashboard, table, banner, and modals`

---

### Task 6: PDF Report Upgrades, E2E Coverage & Final Full Verification

**Files:**

- Modify: `components/ResultsDashboard.tsx` (pass `{ growthMode }` into `generateProfessionalReport`)
- Modify: `services/reportService.ts`
- Modify: `services/__tests__/reportService.test.ts`
- Create: `e2e/twr_nav_view.spec.ts`

- [ ] **Step 1: Write failing PDF report tests in `services/__tests__/reportService.test.ts`**
  - Update mock result fixture in `reportService.test.ts` to include `history` (`unitNav` values) and add test cases covering:
    - Surviving wiped-out strategy (`isBankrupt: false`, `history` containing `unitNav: 0`) + leveraged strategy.
    - Table headers contain `Status`, `CAGR (TWR)`, `IRR (MWR)`, `Max DD (TWR)`, `Sharpe (TWR)`, `Calmar (TWR)`, `Pain (TWR)`.
    - Surviving wiped-out strategy displays `'Equity wiped out (Unit NAV = 0)'` in table body and neutral warning line (`'current balance does not mean the original investment recovered'`) in Executive Summary.
    - Leveraged run includes guidance note referencing `IRR`, `Final Balance`, and `LTV`.
    - Growth chart title dynamically follows `options.growthMode`: default / `'equity'` prints `'Portfolio Growth (Account Net Equity)'`, while `{ growthMode: 'nav' }` prints `'Portfolio Growth (Unit NAV · TWR)'`.
    - `AI Analysis Data` JSON passed to `splitTextToSize` parses as a **top-level array** (`Array.isArray(parsed) === true`), and each item includes `navWipeout`, `navWipeoutDate`, and `metricBasis` mapping all 9 metrics to `'TWR_UNIT_NAV' | 'MWR_CASH_FLOW' | 'ACCOUNT_EQUITY'`.

- [ ] **Step 2: Upgrade `services/reportService.ts` and wire `{ growthMode }` in `components/ResultsDashboard.tsx`**
  - Import `hasSurvivingNavWipeout`, `getNavWipeoutDate` from `./solvencyBanner`.
  - Add optional `options?: { growthMode?: 'equity' | 'nav' }` to `generateProfessionalReport`, and pass `{ growthMode }` from `ResultsDashboard.tsx`'s `handleDownloadReport`.
  - Add `navWipeout`, `navWipeoutDate`, and `metricBasis` to `AIDataItem` (preserving top-level `AIDataItem[]` array), with `metricBasis` explicitly covering all 9 keys of `AIDataItem['metrics']`: `finalBalance` (`'ACCOUNT_EQUITY'`), `irr` (`'MWR_CASH_FLOW'`), and `cagr`, `maxDrawdown`, `sharpeRatio`, `calmarRatio`, `painIndex`, `worstYearReturn`, `maxRecoveryMonths` (`'TWR_UNIT_NAV'`).
  - In Executive Summary: emit neutral surviving-wipeout warning line when any strategy satisfies `hasSurvivingNavWipeout` (`'Equity wiped out (Unit NAV = 0) — current balance does not mean the original investment recovered'`), and emit leverage guidance line when any strategy has `isLeveraged`.
  - In Performance Metrics section: add methodology subtitle line distinguishing TWR vs. MWR/Account metrics; add `Status` column (`Bankrupt` / `Equity wiped out (Unit NAV = 0)` / `Survived`) right after `Strategy` (9 columns `0..8`), update column headers to `CAGR (TWR)`, `IRR (MWR)`, `Max DD (TWR)`, `Sharpe (TWR)`, `Calmar (TWR)`, `Pain (TWR)`, and update `columnStyles` for the 9-column layout (column `0`: bold `zpix` preserved for `reportService.test.ts:108`; column `1` `Status`: left-aligned; numeric columns `2..8`: right-aligned).
  - Set growth chart capture title dynamically: `options?.growthMode === 'nav' ? 'Portfolio Growth (Unit NAV · TWR)' : 'Portfolio Growth (Account Net Equity)'`; drawdown chart capture title `'Historical Drawdown (Unit NAV · TWR)'`.

- [ ] **Step 3: Add Playwright E2E test `e2e/twr_nav_view.spec.ts`**
  - Navigate to `/`, switch to English (`EN`), click `Run Comparison`.
  - Assert on-page CAGR basis-change notice (`[data-testid="cagr-basis-notice"]`) is visible.
  - Scroll `#portfolio-growth-chart` into view, verify default Equity mode shows `$` in Y-axis ticks and tooltip.
  - Click `[data-testid="growth-mode-nav"]` (`Unit NAV (TWR)`), verify `#portfolio-growth-chart` Y-axis ticks contain NO `$`, hover chart surface and verify tooltip value contains NO `$` and NO `%` and parses as a finite number.
  - Click `[data-testid="growth-mode-equity"]`, verify `$` ticks return cleanly.

- [ ] **Step 4: Run full Docker verification suite (typecheck, lint, unit tests, production build, full Playwright E2E, `git status` audit) and commit Task 6**
  - Run:
    ```bash
    docker compose run --rm test sh -c "bun install && bunx tsc --noEmit && bun run test"
    docker compose run --rm lint sh -c "bun install && bun run lint && bun run prettier --check ."
    docker compose run --rm test sh -c "bun install && bun run build"
    docker compose -f docker-compose.e2e.yml up --build --abort-on-container-exit --exit-code-from e2e e2e
    git status
    ```
  - Commit: `feat: update PDF report TWR metadata/warnings and add Unit NAV E2E test`
  - **CHECKPOINT: STOP after Task 6 commit and report all commit hashes and verification results for user final review before opening the PR.**
