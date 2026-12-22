# Engine Math & Accounting Hardening Design

**Date**: 2026-12-22  
**Status**: Approved (Revision 3)  
**Scope**: Phase 1 — Harden the mathematical, accounting, and risk-solvency engine with explicit ledger flows, strict invariants, and property-based testing (prerequisite for Phase 2: Monte Carlo / Block Bootstrap & Stress Testing).

---

## 1. Intent & Why

This backtester models long-horizon multi-asset strategies (QQQ, 2x leveraged QLD, and Cash) with periodic contributions/living-expense withdrawals, stock-pledged margin loans, and five rebalancing strategies. Phase 2 will run 10,000+ Monte Carlo / Block Bootstrap risk paths on top of this engine.

Before scaling up to probabilistic risk simulation, the deterministic engine underneath must be mathematically airtight: every dollar entering, growing, paying interest, trading, or leaving the portfolio must balance to zero discrepancy, edge cases must never produce `NaN` or negative phantom holdings, and the valuation semantics must be internally consistent from engine to metrics to financial reports.

An audit of the current codebase uncovered both outright calculation bugs and accounting-model conflicts:

- **Swapped arguments**: `services/simulationEngine.ts` calls `calculateRealValue(finalBalance, years, inflationRate)` while `services/financeMath.ts` expects `(nominalValue, annualInflation, years)`.
- **Off-by-one annualization horizon (`N` vs `N - 1`)**: `services/simulationEngine.ts` computes `years = marketData.length / 12` and passes `totalMonths = marketData.length` to `calculateIRR`. Across `N` monthly closing snapshots (e.g., Jan Close to Dec Close = 12 rows), only `N - 1` monthly intervals (11 months) have elapsed; dividing by `N` understates annualized returns (e.g., +1%/month over 12 rows reports 11.57% instead of 12.68%).
- **Yearly contribution tracking mismatch**: `strategySmart`, `strategyFlexible1`, and `strategyFlexible2` check `monthIndex % contributionIntervalMonths === 0` for `yearInflow`, ignoring `yearlyContributionMonth` used by `strategyNoRebalance` when `contributionIntervalMonths === 12`.
- **Cross-year QLD profit baseline gap**: `strategySmart`, `strategyFlexible1`, and `strategyFlexible2` reset `startQLDVal` using January's closing price rather than the prior December's closing valuation, excluding January's market movement from annual P&L.
- **Unclamped / non-conservative trade math**:
  - Weight sums > 100% (`qqqWeight + qldWeight > 100`) create unbacked capital out of thin air.
  - Selling QLD profit when `sharesToSell > shares.QLD` clamps shares to `0` while still adding the full unclamped `sellAmount` to cash.
  - `strategyNoRebalance` shallow-copies `state` and mutates `state.shares` directly, violating pure-function immutability.
- **Valuation & balance-sheet mismatch**: The engine computes `totalValue` (Net Equity) using `Low` prices, while `FinancialReportModal` values assets at `Close` prices and omits `accruedInterest` from liabilities, breaking `Assets - Liabilities = Equity`.
- **Approximate / lossy event logging & cash flows**:
  - Cash interest under `$0.01` is dropped instead of accrued.
  - External deposits are reverse-engineered via `impliedCashFlow > 1.0`, masking leaks and completely omitting negative-DCA living-expense withdrawals from the journal.
  - `calculateIRR` ignores `yearlyContributionMonth` and omits leverage loan withdrawals, making leveraged living-expense strategies incomparable with cash-withdrawal strategies.
- **NaN & bankruptcy metric edge-case failures**:
  - Bankrupt strategies produce `0 / 0 = NaN` inside `calculateSharpeRatio`.
  - Month-0 bankruptcy (`index = 0`) leaves every `history` entry at `totalValue = 0`, causing `maxDrawdown` to report `0` and `calmarRatio` to report `0` instead of `100` and `-100`.
  - Empty `marketData` crashes `runBacktest`; `peak <= 0` produces `NaN` in `calculateMaxDrawdown`; Newton-Raphson in `calculateIRR` can diverge or produce `NaN` when `1 + rate <= 0`.
  - Negative DCA with stock weights > 0 can push `shares.QQQ` or `shares.QLD` negative without triggering bankruptcy.
  - Bankrupt months freeze pre-bankruptcy `shares`, `cashBalance`, and `debtBalance` while setting `totalValue = 0`, causing balance sheets to show phantom holdings on wiped-out accounts.
  - Two historical rows in `data/qld-history.json` (`2003-09`, `2004-04`) have `low > close` by `$0.01`.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals

1. **Unify dual valuation semantics**: Strictly separate **Close-price book valuation** (Net Equity, trades, rebalancing, Beta, `PERCENT` borrowing base, Balance Sheet) from **Low-price risk valuation** (LTV and margin-call solvency checks).
2. **Fix the `N - 1` elapsed-time annualization horizon** consistently across `CAGR`, `realFinalBalance`, and `IRR`, with clean `0%` handling for single-snapshot (`N = 1`) runs.
3. **Eliminate all identified math, bankruptcy-metric, and accounting bugs** across `simulationEngine.ts`, `strategies.ts`, `financeMath.ts`, and `FinancialReportModal.tsx`.
4. **Establish explicit ledger accounting**: Replace reverse-engineered `impliedCashFlow` with explicit monthly cash-flow records (deposits, living-expense withdrawals, cash interest, debt interest, leverage loan withdrawals, trades) and verify exact month-to-month Net Worth Bridge conservation.
5. **Accurate investor-perspective IRR**: Compute IRR from the actual monthly external investor cash-flow series (initial capital, DCA deposits/withdrawals, leverage loan withdrawals as positive investor inflows, and terminal net equity merged at `t = N - 1`), with NPV-residual convergence and safe bracketed-bisection fallback.
6. **Prepare a verified fast-execution path**: Support `recordEvents: false` in `runBacktest` with bit-identical numeric parity to `recordEvents: true`, ready for Phase 2 Monte Carlo simulations.
7. **Build an independent formal-style test defense**: Add an independent pure-function invariant auditor (`services/invariants.ts`, with negative tampering tests) and a `fast-check` property-based test suite testing all 5 strategies × 3 interest modes × 2 LTV bases across randomized parameters and stress market sequences at `~1e-9` relative tolerance.

### Non-Goals

- Implementing Monte Carlo / Block Bootstrap simulation or new stress-testing UI (Phase 2).
- **Time-Weighted Return (TWR / Unit NAV) separation for drawdown & Sharpe**: `MaxDrawdown`, `SharpeRatio`, `UlcerIndex`, `MaxRecoveryMonths`, and `AnnualReturns` currently evaluate **Account Net Equity** (so living-expense withdrawals appear as drawdowns and recurring deposits boost apparent Sharpe). Separating investment performance onto a Time-Weighted Unit NAV curve is deferred to the dedicated step right before Phase 2 Monte Carlo. Phase 1 documents this scope explicitly here and in the in-app Math Model Modal (`services/i18n.tsx` across all 4 locales).
- Adding new investment strategies, tax modeling, bid-ask spreads, slippage, or trading fees.
- Replacing IEEE 754 `number` arithmetic with `BigInt` / arbitrary-precision decimal libraries.
- Modifying raw historical JSON files (`data/qqq-history.json`, `data/qld-history.json`).

### Anti-Goals

- Breaking the existing `runBacktest` or `StrategyFunction` public API signatures used by `App.tsx` and existing unit tests.
- Silently masking accounting discrepancies by inventing balancing residual deposits.
- Allowing any `NaN`, `Infinity`, or negative holdings/cash to pass undetected into `SimulationResult` or charts.
- Leaving UI strings hardcoded outside `services/i18n.tsx`.

---

## 3. Constraints

- **Docker-only execution**: All dependency installation (`bun add -d fast-check`), builds (`bun run build`), unit tests (`bun run test`), linting/formatting (`bun run lint && bun run check-format`), and Playwright E2E tests (`docker compose -f docker-compose.e2e.yml up --build --abort-on-container-exit --exit-code-from e2e e2e`) MUST run inside Docker containers. Because `docker-compose.yml` mounts an anonymous `/app/node_modules` volume, every custom `docker compose run --rm test sh -c "..."` command MUST prefix `bun install &&`.
- **TypeScript & Style**: Strict mode, zero `any`, Prettier formatting (no semicolons, single quotes, trailing commas, 100-char line width, 2-space indent). All modified Markdown docs must also pass `prettier --check .`.
- **Internationalization**: Every new or updated UI label (e.g., `loanPrincipal`, `accruedInterest`, and the account-equity cashflow note on `math_dd_expl`, `math_sharpe_expl`, `math_pain_expl`) MUST be updated across all 4 locales (`en`, `fr`, `zh-CN`, `zh-TW`) in `services/i18n.tsx`.
- **Historical Solvency Benchmarks**: Re-verify all benchmark scenarios in `services/__tests__/solvency_scenarios.test.ts`:
  - Fixing `startQLDVal` to carry forward prior-December closing value flips `oklrsz25f` (Taiwan 433 `SMART`, 3% rate, `$26,000`/yr = 2.6%, 60% `TOTAL_ASSETS` LTV) from bankrupt to surviving (in `2006-12`, true full-year QLD P&L changes from `-$2,449` loss to `+$2,514` profit, shifting 2009-03 trough LTV from `61.04%` to `59.96%`).
  - **User-decided (Option A)**: Keep the mathematically accurate prior-December `startQLDVal` fix, update `oklrsz25f` to assert survival with a clear comment documenting the corrected historical result, and add a dedicated Taiwan 433 2.7% (`$27,000`/yr) failing benchmark case to maintain bankruptcy regression coverage at the upper solvency boundary.
  - Because fixing `years = (N - 1) / 12` changes historical annualized horizons (`321` snapshots = `320` elapsed months = `26.67` years vs `26.75` years), re-verify and sync any affected historical assertions across the test suite.
- **Green-every-commit**: Every task commit must pass both the full unit test suite (`docker compose run --rm test`) and the lint/format suite (`docker compose run --rm lint`).
- **`hmky3xsko` benchmark naming**: In `services/__tests__/solvency_scenarios.test.ts`, `hmky3xsko`'s label currently claims final assets exceed `$1,000,000` while its actual final value is below `$1,000,000`; rename it in Task 3 to accurately describe its surviving non-bankrupt outcome.
- **No regressions**: Full build, unit + property test suite, lint/format check, and Playwright E2E test suite must all pass cleanly.

---

## 4. Approaches Considered

### Approach 1: In-Place Bug Patching + `fast-check` Property Tests

Fix the bugs and `Close`/`Low` split directly in the existing engine while keeping the diff-based event/deposit inference (`impliedCashFlow > 1.0`), then add `fast-check` tests on top.

- **Tradeoffs**: Smallest immediate diff, but leaves approximate reverse-engineered accounting in place and keeps string event formatting coupled to the hot loop, requiring another refactor before Phase 2 Monte Carlo.

### Approach 2: Explicit Ledger Core + Dual Valuation + Invariant Auditor + `fast-check` _(Selected)_

Keep `runBacktest` and `StrategyFunction` signatures backwards-compatible while refactoring the internal monthly loop into explicit accounting flows: explicit external cash flows (no diff inference), strict `Close` book valuation vs `Low` LTV risk valuation, `N - 1` elapsed-time horizon, full balance-sheet reconciliation including `accruedInterest`, real-cashflow IRR with NPV-residual convergence and bisection fallback, optional `recordEvents?: boolean` fast path, independent `services/invariants.ts` auditor, and `fast-check` property tests.

- **Tradeoffs**: Moderate internal refactor of engine/strategy coordination, but achieves 100% closed-form double-entry reconciliation and simultaneously delivers the zero-allocation fast core needed for Phase 2.

### Approach 3: Approach 2 + Independent Fixed-Point Shadow Oracle

In addition to Approach 2, write a second independent `BigInt` fixed-point reference engine and run differential property tests comparing both engines.

- **Tradeoffs**: Detects sub-cent IEEE 754 drift, but doubles maintenance cost for every future strategy change. Over monthly horizons (200–400 steps), IEEE 754 double precision verified by closed-form conservation equations at `1e-9` relative tolerance is sufficient.

**Decision**: User selected **Approach 2**.

---

## 5. Architecture & Decisions

### 5.1 Valuation Semantics (User-Decided)

- **Risk / Solvency (LTV & Margin Call)**: Always evaluated using conservative intra-month low prices:
  - `effectiveQqqLow = Math.min(row.qqqLow, row.qqqClose)`
  - `effectiveQldLow = Math.min(row.qldLow, row.qldClose)`
  - This enforces `effectiveLow <= close` even on the two rounded historical rows in `data/qld-history.json` without editing raw data.
  - Exceeding `leverage.maxLtv` means forced liquidation of pledged risk assets and immediately triggers portfolio bankruptcy.
- **Book Valuation & Execution**: All other calculations use **Close prices** (`qqqClose`, `qldClose`):
  - Initial purchase, DCA contributions/withdrawals, rebalancing trades, profit/dip calculations.
  - Strategy trade sizing base (**Gross Assets / TAV**, per `docs/functional-requirements.md`): `REBALANCE` target allocation and the `2%` December bear-market trade rule in `SMART`, `FLEXIBLE_1`, and `FLEXIBLE_2` continue to size trades against Gross Assets at Close (`V_assets = QQQ * qqqClose + QLD * qldClose + cashBalance`), distinct from Net Equity (`V_assets - Debt - AccruedInterest`). _(Confirmed from existing requirements doc.)_
  - `PERCENT` annual leverage withdrawal base (`totalAssetsClose`).
  - Monthly Net Equity (`totalValue`), Portfolio Beta, and `FinancialReportModal` Balance Sheet.

### 5.2 Living-Expense Cash Bankruptcy Semantics (User-Decided)

- Within Phase 2 (Strategy), all strategy operations in that month settle together (DCA/living-expense withdrawal and any scheduled rebalance/profit harvest).
- **Post-strategy solvency check (BEFORE Phase 3 leverage borrowing and LTV check)**: Immediately after Phase 2 completes and before Phase 3 begins, if `cashBalance < -EPSILON` (`EPSILON = 1e-6`) → trigger `'NEGATIVE_CASH'` bankruptcy; else if `shares.QQQ < -EPSILON || shares.QLD < -EPSILON` → trigger `'NEGATIVE_SHARES'` bankruptcy.
- Intra-month temporary negative cash that is restored to `>= 0` by that same month's scheduled rebalance or profit harvest inside Phase 2 does **not** trigger bankruptcy.
- Tiny floating-point dust in `[-EPSILON, 0)` on `cashBalance`, `shares.QQQ`, and `shares.QLD` is clamped to `0` before Phase 3 begins.
- When `'NEGATIVE_CASH'` or `'NEGATIVE_SHARES'` bankruptcy triggers, Phase 3 (borrowing and LTV check) is **skipped**: no borrowing occurs, no borrowing events (`WITHDRAW`/`DEBT_INC`) are logged, no borrow inflow is recorded in `investorCashFlows`, and the trigger month's `ltv` is explicitly set to `0` (never carrying over prior month's LTV).

### 5.3 Input Normalization & Immutability

- **Empty `marketData`**: `runBacktest([], ...)` returns a safe empty `SimulationResult` (`history: []`, `isBankrupt: false`, `bankruptcyDate: null`, all metrics `0`) instead of crashing.
- **Weight Normalization** (`normalizeAllocationWeights(qqqWeight, qldWeight)`):
  - Clamp negative inputs to `0`.
  - If `qqq + qld > 100`, scale both proportionally so `qqq + qld = 100` and `cash = 0`.
  - Otherwise `cash = 100 - qqq - qld`.
  - Guarantees `qqq >= 0, qld >= 0, cash >= 0, qqq + qld + cash === 1`.
- **Pledge Ratios**: Default `qqqPledgeRatio ?? 0.7`, `qldPledgeRatio ?? 0.0`, `cashPledgeRatio ?? 0.95`; clamp to `[0, 1]`.
- **Pure Functions**: All 5 strategy functions deep-clone `shares: { ...state.shares }` and `strategyMemory: { ...state.strategyMemory }` and never mutate input `state`, `marketData`, or `config`.

### 5.4 Monthly Pipeline & Explicit Ledger Accounting

Each month `index` (`0 .. N-1`) executes in four deterministic phases:

#### Pre-Check: Bankruptcy Absorption

If `isBankrupt` was already triggered in an earlier month:

- Emit absorbed zero state: `shares: { QQQ: 0, QLD: 0 }`, `cashBalance: 0`, `debtBalance: 0`, `accruedInterest: 0`, `totalValue: 0`, `ltv: 0`, `beta: 0`.
- External investor cash flow for this month = `0`.
- If `recordEvents`: `events = [{ type: 'INFO', description: 'Account Bankrupt' }]`.

#### Phase 1: Banking (`index > 0`)

1. **Cash Interest**:
   - `monthlyCashYieldRate = (1 + cashYieldAnnual / 100)^(1/12) - 1`
   - `interestEarned = cashBalance > 0 ? cashBalance * monthlyCashYieldRate : 0`
   - Always accrue full precision `cashBalance += interestEarned` (no `$0.01` truncation loss). Log `INTEREST_INC` when `recordEvents && interestEarned > 0`.
2. **Debt Interest** (if `leverage.enabled && debtBalance > 0`):
   - `monthlyLoanRate = (1 + leverage.interestRate / 100)^(1/12) - 1`
   - `interestDue = debtBalance * monthlyLoanRate`
   - `MONTHLY`: pay `paidByCash = Math.min(Math.max(0, cashBalance), interestDue)` from cash, capitalize `shortfall = interestDue - paidByCash` into `debtBalance`.
   - `MATURITY`: `accruedInterest += interestDue` (simple interest, principal unchanged).
   - `CAPITALIZED`: `debtBalance += interestDue` (compound interest).

#### Phase 2: Strategy Execution & Shared Helpers

1. **Unified Contribution Schedule (`isContributionMonth(date, monthIndex, config)`)**:
   - Used identically by `strategyNoRebalance`, `strategySmart`, `strategyFlexible1`, `strategyFlexible2`, and `simulationEngine` (for explicit ledger cash flows):
     - `monthIndex === 0` → `false` (Month 0 uses `initialCapital`).
     - `contributionIntervalMonths === 12` → `calendarMonth === (yearlyContributionMonth || 12)`.
     - Otherwise → `monthIndex % contributionIntervalMonths === 0`.
2. **Explicit Strategy External Flow**:
   - `externalStrategyFlow = index === 0 ? config.initialCapital : isContributionMonth(...) ? config.contributionAmount : 0`.
   - Logged explicitly when `recordEvents`:
     - `externalStrategyFlow > 0` → `DEPOSIT` (`+externalStrategyFlow`)
     - `externalStrategyFlow < 0` → `WITHDRAW` (`externalStrategyFlow`, negative amount showing cash outflow from portfolio)
   - Trades (`qqqDiff`, `qldDiff`) logged from exact pre/post share deltas at `Close` prices.
3. **Cross-Year QLD Profit Baseline (`Smart`, `Flexible 1`, `Flexible 2`)**:
   - Store `endQldVal = newState.shares.QLD * marketData.qldClose` in `strategyMemory` at the end of every month.
   - When `currentYear !== memory.currentYear` (new calendar year): set `memory.startQLDVal = memory.endQldVal ?? (state.shares.QLD * marketData.qldClose)` (exact prior-year-end closing value, capturing January's price move), and reset `memory.yearInflow = 0`.
   - When selling 1/3 QLD profit in December, clamp `actualSellAmount = Math.max(0, Math.min(profit / 3, currentQLDVal))` before computing `sharesToSell = actualSellAmount / qldClose` and crediting `actualSellAmount` to Cash (or QQQ in `Flexible 2`), preserving exact dollar-for-dollar conservation in all cases.
4. **Strategy Conservation Identity**:
   - Because all strategy trades execute at `Close` prices, for every built-in strategy on every month:
     $$\Delta\text{Cash}_{\text{strat}} + \Delta S_{\text{QQQ}} \cdot P_{\text{QQQ,close}} + \Delta S_{\text{QLD}} \cdot P_{\text{QLD,close}} = \text{externalStrategyFlow}$$

#### Phase 3: Post-Strategy Cash/Shares Check, Leverage Borrowing & LTV Solvency

1. **Post-Strategy Negative Cash / Negative Shares Check (Before Borrowing & LTV)**:
   - If `cashBalance < -1e-6` → trigger `'NEGATIVE_CASH'` bankruptcy (log `'BANKRUPTCY: Negative Cash Balance'`), set `ltv = 0`, skip leverage borrowing and LTV check completely (no borrowing events or `investorCashFlows` borrow inflow), and liquidate positions to `0`.
   - Else if `shares.QQQ < -1e-6 || shares.QLD < -1e-6` → trigger `'NEGATIVE_SHARES'` bankruptcy, set `ltv = 0`, skip leverage borrowing and LTV check completely, and liquidate positions to `0`.
   - Otherwise clamp any `[-1e-6, 0)` dust on `cashBalance`, `shares.QQQ`, `shares.QLD` to `0` before proceeding to leverage.
2. **Annual Living-Expense Borrowing** (only when `!isBankrupt && leverage.enabled`):
   - Trigger: `isWithdrawalTiming = index === 0 || currentMonth === 0`.
   - Compute `totalAssetsClose = shares.QQQ * qqqClose + shares.QLD * qldClose + cashBalance` and `effectiveCollateralClose = shares.QQQ * qqqClose * qqqPledgeRatio + shares.QLD * qldClose * qldPledgeRatio + cashBalance * cashPledgeRatio`.
   - If `isWithdrawalTiming && effectiveCollateralClose > 0`:
     - `PERCENT`: `borrowAmount = Math.max(0, totalAssetsClose) * (leverage.withdrawValue / 100)`
     - `FIXED`: `yearsPassed = Math.floor(index / 12)`, `borrowAmount = leverage.withdrawValue * (1 + inflationRate / 100)^yearsPassed`
     - If `borrowAmount > 0`: `debtBalance += borrowAmount`, record `borrowAmount` as positive investor cash inflow (`+borrowAmount`) for IRR, and emit `WITHDRAW` + `DEBT_INC` events when `recordEvents`.
3. **LTV Solvency Check (Low Prices)** (only when `!isBankrupt && leverage.enabled`):
   - Compute `totalAssetsLow` and `effectiveCollateralLow` using `effectiveQqqLow` and `effectiveQldLow`.
   - `totalLiability = debtBalance + accruedInterest`.
   - `ltvDenominator = ltvBasis === 'COLLATERAL' ? effectiveCollateralLow : totalAssetsLow`.
   - `ltv = totalLiability <= 0 ? 0 : ltvDenominator > 0 ? (totalLiability / ltvDenominator) * 100 : 9999`.
   - If `ltv > leverage.maxLtv` → trigger `'LTV_EXCEEDED'` bankruptcy.
4. **Bankruptcy Liquidation State & Reason**:
   - Extend `SimulationResult` in `types.ts` with `bankruptcyReason: BankruptcyReason | null` where `export type BankruptcyReason = 'LTV_EXCEEDED' | 'NEGATIVE_CASH' | 'NEGATIVE_SHARES'`.
   - Upon triggering bankruptcy in month `index`: set `isBankrupt = true`, `bankruptcyDate = dataRow.date`, `bankruptcyReason = 'LTV_EXCEEDED' | 'NEGATIVE_CASH' | 'NEGATIVE_SHARES'`, retain the breaching `ltv` when `bankruptcyReason === 'LTV_EXCEEDED'` (and set `ltv = 0` when `bankruptcyReason === 'NEGATIVE_CASH' | 'NEGATIVE_SHARES'`), and liquidate all balance-sheet positions to `0` (`shares = { QQQ: 0, QLD: 0 }`, `cashBalance = 0`, `debtBalance = 0`, `accruedInterest = 0`, `totalValue = 0`, `beta = 0`).
   - Log the exact pre-liquidation forensic figures in the `INFO` alert event.

#### Phase 4: Book Valuation (Close Prices)

When `!isBankrupt`:

- `qqqValClose = shares.QQQ * dataRow.qqqClose`
- `qldValClose = shares.QLD * dataRow.qldClose`
- `totalAssetsClose = qqqValClose + qldValClose + cashBalance`
- `totalLiability = debtBalance + accruedInterest`
- `totalValue = Math.max(0, totalAssetsClose - totalLiability)`
- `beta = totalValue > 0 ? (qqqValClose * 1 + qldValClose * 2) / totalValue : 0`

### 5.5 Financial Metrics, `N - 1` Horizon & Investor Cash-Flow IRR (`services/financeMath.ts`)

- **Elapsed Time Horizon (`N - 1` Intervals, User-Decided)**:
  - `elapsedMonths = Math.max(0, marketData.length - 1)`, `years = elapsedMonths / 12`.
  - Applied uniformly to `CAGR`, `realFinalBalance`, and `IRR`.
  - When `marketData.length <= 1` (`elapsedMonths === 0`), both `CAGR` and `IRR` return `0` (`0%`), never `NaN`.
- **Investor Cash-Flow Vector (`investorCashFlows`, length `N = marketData.length`, indices `0 .. N - 1`)**:
  - For each month `index` (`0 .. N - 1`):
    - `cf[index] = -externalStrategyFlow_index + borrowAmount_index`
      - Month 0 initial capital `$1M` → `-1,000,000` (outflow from investor)
      - Monthly/yearly positive DCA `+$1,000` → `-1,000` (outflow from investor)
      - Negative DCA living expense `-$2,250` → `+2,250` (inflow to investor)
      - Leverage annual borrowing `+$25,000` → `+25,000` (inflow to investor, **user-decided**)
  - Terminal net equity merges directly into the final actual period `t = N - 1`: `cf[N - 1] += finalState.totalValue`. Thus any final-month DCA deposit, living-expense withdrawal, or leverage withdrawal combines cleanly with terminal equity at `t = N - 1`.
  - With zero interim flows on `N >= 2`, `cf = [-initial, 0, ..., 0, +final]` spans `N - 1` elapsed months (`years = (N - 1) / 12`), so `IRR` and `CAGR` agree within numerical tolerance (asserted with tolerance, never strict `===`).
- **`calculateIRRFromCashFlows(cashFlows: number[]): number`**:
  - If `cashFlows.length < 2`, return `0` (never `NaN`).
  - Verify mixed signs exist; otherwise return `0` (or `-100` if outflows exist with zero inflows).
  - Skip zero cash-flow periods (`cf_t === 0`) when evaluating `NPV(r)`, `dNPV(r)`, and discounted scale `scale(r) = sum(|cf_t| / (1 + r)^t)`.
  - **NPV-residual convergence (discounted scale)**: Run damped Newton-Raphson keeping `1 + rate > 1e-6`, accepting convergence strictly when `|NPV(r)| <= 1e-10 * scale(r)` (no fixed absolute tolerance, never solely by step size `|dr|`).
  - **Safe bracketed-bisection fallback**: Scan candidate grid points across `(-0.9999, upper]`, **skipping any grid point where `!Number.isFinite(NPV(x))`** (`NaN` or `±Infinity`), then bisect adjacent opposite-sign brackets until `|NPV(r)| <= 1e-10 * scale(r)`, bracket width `hi - lo <= 1e-15`, or floating-point midpoint saturation (`mid === lo || mid === hi`). If the full scan finds no root and every finite scanned `NPV(x)` is strictly negative (`< 0`), return `-100`; for all other unsolvable cases, return `0`.
  - Keep legacy `calculateIRR(...)` exported as a thin wrapper building the `totalMonths + 1` regular cash-flow array and delegating to `calculateIRRFromCashFlows`.
- **Bankruptcy Metrics Contract (including Month-0 Bankruptcy)**:
  - For ANY bankrupt run — including Month-0 (`index = 0`) bankruptcy — report:
    - `finalBalance = 0`
    - `cagr = -100`
    - `irr = -100`
    - `maxDrawdown = 100`
    - `calmarRatio = -100`
    - finite `sharpeRatio` (`0` when `< 2` valid return observations).
  - Additionally, for **Month-0 bankruptcy** (`isBankrupt && bankruptcyDate === marketData[0].date`), report:
    - `painIndex = 100`
    - `worstYearReturn = -100`
      (preventing all-zero history from reporting misleading `0` risk metrics).
- **Fixed / Guarded Metrics**:
  - `calculateRealValue(finalState.totalValue, config.leverage.inflationRate || 0, years)` — fix swapped argument order; guard `years <= 0` and `annualInflation <= -100`.
  - `calculateSharpeRatio`: skip transitions where `prev <= 0` (fixes `0/0 = NaN` after bankruptcy); return `0` when `< 2` valid return observations or `stdDev === 0`.
  - `calculateMaxDrawdown`: guard empty history and `peak <= 0`; clamp output to `[0, 100]`.
  - `calculateCAGR`: return `0` if `startVal <= 0 || years <= 0`; return `-100` if `endVal <= 0`.
  - `calculateUlcerIndex` & `calculateAnnualReturns`: guard zero denominators and empty inputs.
- **Account-Equity Risk Scope Note**:
  - Update `math_dd_expl`, `math_sharpe_expl`, and `math_pain_expl` across all 4 locales in `services/i18n.tsx` to note that these metrics are computed on account net equity (including cash deposits/withdrawals), with TWR unit-NAV separation planned for the next phase.

### 5.6 Financial Report Balance Sheet Reconciliation (`components/FinancialReportModal.tsx`)

- Balance Sheet liabilities section displays:
  - Principal Debt (`state.debtBalance`)
  - Accrued Interest (`state.accruedInterest`, shown when `> 0`)
  - Total Liabilities (`state.debtBalance + state.accruedInterest`)
- Summary strip `Final Debt` and Journal `Total Debt` column show `debtBalance + accruedInterest`.
- Register `loanPrincipal` and `accruedInterest` across `en`, `fr`, `zh-CN`, `zh-TW` in `services/i18n.tsx`.
- Because both engine valuation and Balance Sheet now use `Close` prices and include `accruedInterest`, `Total Assets - Total Liabilities === Equity` holds to the cent on every row (including `$0 - $0 = $0` for bankrupt rows).

### 5.7 Fast-Mode Option (Phase 2 Foundation)

- Add `SimulationOptions = { recordEvents?: boolean }` as an optional 6th parameter to `runBacktest` (default `{ recordEvents: true }`).
- When `recordEvents === false`, skip all event object & string construction while executing the exact same numeric transitions.
- Bit-identical numerical parity between `recordEvents: true` and `recordEvents: false` is enforced by property tests.

### 5.8 Independent Invariant Auditor & Property-Based Test Suite

Create `services/invariants.ts` exposing pure audit functions. **Crucially, `services/invariants.ts` MUST independently compute the contribution calendar and external cash flows directly from `(date, monthIndex, config)` without importing `isContributionMonth` or `getExternalStrategyFlow` from `services/accounting.ts`**, ensuring shared schedule bugs cannot evade detection.

Unified numerical tolerance: `tol(scale) = 1e-9 * Math.max(1, Math.abs(scale)) + 1e-9`.

1. **Length & Finiteness** (`LENGTH_MISMATCH`, `NON_FINITE`): `history.length === marketData.length`; every state field and metric is `Number.isFinite`.
2. **Non-Negativity** (`NEGATIVE_BALANCE`): `shares.QQQ >= 0`, `shares.QLD >= 0`, `cashBalance >= 0`, `debtBalance >= 0`, `accruedInterest >= 0`, `totalValue >= 0`, `ltv >= 0`, `beta >= 0`.
3. **Balance Sheet Identity** (`BALANCE_SHEET_IDENTITY`):
   - Surviving month `t`: `|totalValue - Math.max(0, Assets_Close(t) - (debtBalance_t + accruedInterest_t))| <= tol(Assets_Close(t))`.
   - Bankrupt month `t`: all position & liability fields and `totalValue` equal `0`.
4. **Month-0 Initial Equity & Net Worth Bridge Conservation Law** (`NET_WORTH_BRIDGE`):
   - **Month 0 (`t = 0`, surviving)**: Verify initial equity `|E_0 - Math.max(0, initialCapital - W_0)| <= tol(Math.max(1, initialCapital, W_0))`.
   - **Subsequent surviving months (`t >= 1`)**: For every consecutive pair of surviving months `(t-1, t)` where equity is non-clamped (`Assets_Close >= Liabilities`):
     $$E_t - E_{t-1} = \underbrace{S_{\text{QQQ},t-1}\Delta P_{\text{QQQ,close},t} + S_{\text{QLD},t-1}\Delta P_{\text{QLD,close},t}}_{\text{Market P\&L}} + I_{\text{cash},t} - I_{\text{debt},t} + C_t - W_t$$
     Must hold within `tol(scale)` where `scale = Math.max(1, E_{t-1}, E_t, Assets_Close(t), |MarketPnL|, |C_t|, |W_t|)` across all 5 strategies, all 3 interest modes, and both LTV bases.
5. **LTV Solvency Invariant** (`LTV_SOLVENCY`): Every surviving leveraged month has `ltv(effectiveLow) <= maxLtv + tol(maxLtv)` and `|recomputedLtv - state.ltv| <= tol(recomputedLtv)`. On the bankruptcy month `t*`: when `bankruptcyReason === 'LTV_EXCEEDED'`, assert `state.ltv > leverage.maxLtv`; when `bankruptcyReason === 'NEGATIVE_CASH' | 'NEGATIVE_SHARES'`, assert `state.ltv === 0`.
6. **Bankruptcy Absorption** (`BANKRUPTCY_ABSORPTION`): Once bankrupt at `t*`, `bankruptcyDate === marketData[t*].date`, `bankruptcyReason` is non-null (`'LTV_EXCEEDED' | 'NEGATIVE_CASH' | 'NEGATIVE_SHARES'`, and `null` when surviving), `metrics.maxDrawdown === 100`, `metrics.cagr === -100`, `metrics.irr === -100`, `metrics.calmarRatio === -100`, if `t* === 0` then `metrics.painIndex === 100` and `metrics.worstYearReturn === -100`, and every month `t > t*` remains liquidated at zero with `ltv === 0`.
7. **Input Immutability**: Deep snapshot equality of `marketData` and `config` before/after `runBacktest`, and of `state` before/after any strategy function.
8. **Fast-Mode Parity**: Bit-identical numeric equality between `recordEvents: true` and `recordEvents: false`.

Create **negative / tampering unit tests** (`services/__tests__/invariants.test.ts`):

- Deliberately tamper with valid simulation results (mutate `cashBalance`, mutate cash/accrued interest, mutate `debtBalance`, alter `history.length`, inject `NaN`, inject negative share/cash, leave post-bankruptcy holdings non-zero) and assert `auditSimulationResult` reports the exact corresponding violation code(s).

Create `services/__tests__/invariants.property.test.ts` powered by `fast-check`:

- Randomized valid `AssetConfig` (all 5 strategies, 3 interest modes, 2 LTV bases, positive/zero/negative DCA, monthly/quarterly/yearly intervals, varied `yearlyContributionMonth`, weights including > 100% edge inputs, inflation, pledge ratios) × randomized synthetic market paths (single-month, bull, bear, crash, flat, high volatility).
- Verify all 8 invariants above on every generated scenario.
- Verify **Risk Monotonicity properties**:
  - Lowering `qqqLow`/`qldLow` (holding `Close` fixed) never reduces `ltv` and never turns a bankrupt run into a surviving run.
  - Raising `leverage.interestRate` under `FIXED` withdrawals and **`CAPITALIZED` / `MATURITY`** interest modes (all 5 strategies) never decreases total liability on surviving runs and never turns a bankrupt run into a surviving run. _(Designer call: scoped to `CAPITALIZED` and `MATURITY` because under `MONTHLY` mode, deducting cash interest can cross `FLEXIBLE_1`/`FLEXIBLE_2`'s discontinuous `cashBalance < targetCash` threshold or reduce cash available for `SMART` dip-buying, legitimately altering holdings and making LTV path-dependent.)_
- Verify **Analytical Closed-Form & IRR Properties**:
  - `NO_REBALANCE` with 0% cash yield, 0 contribution, no leverage matches analytical formula `initialCapital * (w_qqq * P_qqq,T/P_qqq,0 + w_qld * P_qld,T/P_qld,0 + w_cash)` within `tol(expected)`.
  - Surviving runs with zero interim cash flows (`N >= 2`) satisfy `|IRR - CAGR| <= 1e-6 * Math.max(1, Math.abs(CAGR))` (relative tolerance assertion).
  - Surviving runs with mixed-sign investor cash flows: when a root exists on the finite scan domain, assert `|NPV(cashFlows, monthlyRate)| <= 1e-9 * scale(monthlyRate)` where `scale(r) = sum_{cf_t != 0} |cf_t| / (1 + r)^t` (no fixed absolute tolerance); when no root exists and every finite scanned `NPV(x) < 0`, assert `IRR === -100`.

---

## 6. What's Left to the Builder

- Exact formatting of forensic details inside the bankruptcy `INFO` alert event string (while preserving existing substring contracts such as `'BANKRUPTCY: Negative Cash Balance'` and `'MARGIN CALL / LIQUIDATION'`).
- Fixing the existing `simulationEngine.test.ts` test fixtures that mistakenly configured `maxLtv: 10` (7 occurrences, plus `createBaseConfig`'s `maxLtv: 1, // 100%`) on non-bankruptcy borrowing/interest tests, and verifying/updating any historical-value test assertions affected by Close valuation and `N - 1` elapsed months.
- Choosing `fast-check` run counts (`numRuns`) so the Vitest suite remains thorough yet finishes quickly inside Docker CI.
