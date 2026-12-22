# Engine Math & Accounting Hardening Design

**Date**: 2026-12-22  
**Status**: Approved  
**Scope**: Phase 1 — Harden the mathematical, accounting, and risk-solvency engine with explicit ledger flows, strict invariants, and property-based testing (prerequisite for Phase 2: Monte Carlo / Block Bootstrap & Stress Testing).

---

## 1. Intent & Why

This backtester models long-horizon multi-asset strategies (QQQ, 2x leveraged QLD, and Cash) with periodic contributions/living-expense withdrawals, stock-pledged margin loans, and five rebalancing strategies. Phase 2 will run 10,000+ Monte Carlo / Block Bootstrap risk paths on top of this engine.

Before scaling up to probabilistic risk simulation, the deterministic engine underneath must be mathematically airtight: every dollar entering, growing, paying interest, trading, or leaving the portfolio must balance to zero discrepancy, edge cases must never produce `NaN` or negative phantom holdings, and the valuation semantics must be internally consistent from engine to metrics to financial reports.

An audit of the current codebase uncovered both outright calculation bugs and accounting-model conflicts:

- **Swapped arguments**: `services/simulationEngine.ts` calls `calculateRealValue(finalBalance, years, inflationRate)` while `services/financeMath.ts` expects `(nominalValue, annualInflation, years)`.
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
- **NaN / edge-case failures**:
  - Bankrupt strategies produce `0 / 0 = NaN` inside `calculateSharpeRatio`.
  - Empty `marketData` crashes `runBacktest`; `peak <= 0` produces `NaN` in `calculateMaxDrawdown`; Newton-Raphson in `calculateIRR` can diverge or produce `NaN` when `1 + rate <= 0`.
  - Negative DCA with stock weights > 0 can push `shares.QQQ` or `shares.QLD` negative without triggering bankruptcy.
  - Bankrupt months freeze pre-bankruptcy `shares`, `cashBalance`, and `debtBalance` while setting `totalValue = 0`, causing balance sheets to show phantom holdings on wiped-out accounts.
  - Two historical rows in `data/qld-history.json` (`2003-09`, `2004-04`) have `low > close` by `$0.01`.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
1. **Unify dual valuation semantics**: Strictly separate **Close-price book valuation** (Net Equity, trades, rebalancing, Beta, `PERCENT` borrowing base, Balance Sheet) from **Low-price risk valuation** (LTV and margin-call solvency checks).
2. **Eliminate all identified math and accounting bugs** across `simulationEngine.ts`, `strategies.ts`, `financeMath.ts`, and `FinancialReportModal.tsx`.
3. **Establish explicit ledger accounting**: Replace reverse-engineered `impliedCashFlow` with explicit monthly cash-flow records (deposits, living-expense withdrawals, cash interest, debt interest, leverage loan withdrawals, trades) and verify exact month-to-month Net Worth Bridge conservation.
4. **Accurate investor-perspective IRR**: Compute IRR from the actual monthly external investor cash-flow series (initial capital, DCA deposits/withdrawals, leverage loan withdrawals as positive investor inflows, and terminal net equity), with a deterministic bracketed-bisection fallback if Newton-Raphson fails.
5. **Prepare a verified fast-execution path**: Support `recordEvents: false` in `runBacktest` with bit-identical numeric parity to `recordEvents: true`, ready for Phase 2 Monte Carlo simulations.
6. **Build a formal verification-inspired test defense**: Add a standalone pure-function invariant auditor (`services/invariants.ts`) and a `fast-check` property-based test suite testing all 5 strategies × 3 interest modes × 2 LTV bases across randomized parameters and stress market sequences.

### Non-Goals
- Implementing Monte Carlo / Block Bootstrap simulation or new stress-testing UI (Phase 2).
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

- **Docker-only execution**: All dependency installation (`bun add -d fast-check`), builds (`bun run build`), unit tests (`bun run test`), linting/formatting (`bun run lint && bun run check-format`), and Playwright E2E tests (`docker compose -f docker-compose.e2e.yml up e2e`) MUST run inside Docker containers.
- **TypeScript & Style**: Strict mode, zero `any`, Prettier formatting (no semicolons, single quotes, trailing commas, 100-char line width, 2-space indent).
- **Internationalization**: Any new UI label (e.g., `accruedInterest` / `loanPrincipal` in `FinancialReportModal`) MUST be added to all 4 locales (`en`, `fr`, `zh-CN`, `zh-TW`) in `services/i18n.tsx`.
- **Historical Solvency Benchmarks**: Re-verify all benchmark scenarios in `services/__tests__/solvency_scenarios.test.ts`:
  - Fixing `startQLDVal` to carry forward prior-December closing value flips `oklrsz25f` (Taiwan 433 `SMART`, 3% rate, `$26,000`/yr = 2.6%, 60% `TOTAL_ASSETS` LTV) from bankrupt to surviving (in `2006-12`, true full-year QLD P&L changes from `-$2,449` loss to `+$2,514` profit, shifting 2009-03 trough LTV from `61.04%` to `59.96%`).
  - **User-decided (Option A)**: Keep the mathematically accurate prior-December `startQLDVal` fix, update `oklrsz25f` to assert survival with a clear comment documenting the corrected historical result, and add a dedicated Taiwan 433 2.7% (`$27,000`/yr) failing benchmark case to maintain bankruptcy regression coverage at the upper solvency boundary.
  - All other benchmark qualitative outcomes (`2`, `3n492d5zo`, `6qrqgep01`, `hmky3xsko`, `j6nutxp60`) must be re-verified after the Close/Low alignment.
- **No regressions**: Full build, unit test suite, lint/format check, and Playwright E2E test suite must all pass cleanly.

---

## 4. Approaches Considered

### Approach 1: In-Place Bug Patching + `fast-check` Property Tests
Fix the bugs and `Close`/`Low` split directly in the existing engine while keeping the diff-based event/deposit inference (`impliedCashFlow > 1.0`), then add `fast-check` tests on top.
- **Tradeoffs**: Smallest immediate diff, but leaves approximate reverse-engineered accounting in place and keeps string event formatting coupled to the hot loop, requiring another refactor before Phase 2 Monte Carlo.

### Approach 2: Explicit Ledger Core + Dual Valuation + Invariant Auditor + `fast-check` *(Selected)*
Keep `runBacktest` and `StrategyFunction` signatures backwards-compatible while refactoring the internal monthly loop into explicit accounting flows: explicit external cash flows (no diff inference), strict `Close` book valuation vs `Low` LTV risk valuation, full balance-sheet reconciliation including `accruedInterest`, real-cashflow IRR with bisection fallback, optional `recordEvents?: boolean` fast path, standalone `services/invariants.ts` auditor, and `fast-check` property tests.
- **Tradeoffs**: Moderate internal refactor of engine/strategy coordination, but achieves 100% closed-form double-entry reconciliation and simultaneously delivers the zero-allocation fast core needed for Phase 2.

### Approach 3: Approach 2 + Independent Fixed-Point Shadow Oracle
In addition to Approach 2, write a second independent `BigInt` fixed-point reference engine and run differential property tests comparing both engines.
- **Tradeoffs**: Detects sub-cent IEEE 754 drift, but doubles maintenance cost for every future strategy change. Over monthly horizons (200–400 steps), IEEE 754 double precision verified by closed-form conservation equations with relative tolerance is sufficient.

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
  - Strategy trade sizing base (**Gross Assets / TAV**, per `docs/functional-requirements.md`): `REBALANCE` target allocation and the `2%` December bear-market trade rule in `SMART`, `FLEXIBLE_1`, and `FLEXIBLE_2` continue to size trades against Gross Assets at Close (`V_assets = QQQ * qqqClose + QLD * qldClose + cashBalance`), distinct from Net Equity (`V_assets - Debt - AccruedInterest`). *(Confirmed from existing requirements doc.)*
  - `PERCENT` annual leverage withdrawal base (`totalAssetsClose`).
  - Monthly Net Equity (`totalValue`), Portfolio Beta, and `FinancialReportModal` Balance Sheet.

### 5.2 Living-Expense Cash Bankruptcy Semantics (User-Decided)
- Within a single month, all operations in that month settle together (Banking → Strategy including DCA/living-expense withdrawal and any scheduled rebalance/profit harvest → Leverage).
- **End-of-month solvency check**: After all monthly operations complete, if `cashBalance < -EPSILON` (`EPSILON = 1e-6`) OR `shares.QQQ < -EPSILON` OR `shares.QLD < -EPSILON`, the portfolio is bankrupt (living expenses exhausted cash and would force liquidation of risk assets, or negative DCA attempted to short unowned shares).
- Intra-month temporary negative cash that is restored to `>= 0` by that same month's scheduled rebalance or profit harvest does **not** trigger bankruptcy.
- Tiny floating-point dust in `[-EPSILON, 0)` is clamped to `0`.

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
   - When selling 1/3 QLD profit in December, cap `actualSellAmount = Math.min(profit / 3, currentQLDVal)` before computing `sharesToSell = actualSellAmount / qldClose` and crediting `actualSellAmount` to Cash (or QQQ in `Flexible 2`), preserving exact dollar-for-dollar conservation in all cases.
4. **Strategy Conservation Identity**:
   - Because all strategy trades execute at `Close` prices, for every built-in strategy on every month:
     $$\Delta\text{Cash}_{\text{strat}} + \Delta S_{\text{QQQ}} \cdot P_{\text{QQQ,close}} + \Delta S_{\text{QLD}} \cdot P_{\text{QLD,close}} = \text{externalStrategyFlow}$$

#### Phase 3: Leverage Borrowing & Solvency Checks
1. **Annual Living-Expense Borrowing** (when `leverage.enabled`):
   - Trigger: `isWithdrawalTiming = index === 0 || currentMonth === 0`.
   - Compute `totalAssetsClose = shares.QQQ * qqqClose + shares.QLD * qldClose + cashBalance` and `effectiveCollateralClose = shares.QQQ * qqqClose * qqqPledgeRatio + shares.QLD * qldClose * qldPledgeRatio + cashBalance * cashPledgeRatio`.
   - If `isWithdrawalTiming && effectiveCollateralClose > 0`:
     - `PERCENT`: `borrowAmount = Math.max(0, totalAssetsClose) * (leverage.withdrawValue / 100)`
     - `FIXED`: `yearsPassed = Math.floor(index / 12)`, `borrowAmount = leverage.withdrawValue * (1 + inflationRate / 100)^yearsPassed`
     - If `borrowAmount > 0`: `debtBalance += borrowAmount`, record `borrowAmount` as positive investor cash inflow (`+borrowAmount`) for IRR, and emit `WITHDRAW` + `DEBT_INC` events when `recordEvents`.
2. **LTV Solvency Check (Low Prices)**:
   - Compute `totalAssetsLow` and `effectiveCollateralLow` using `effectiveQqqLow` and `effectiveQldLow`.
   - `totalLiability = debtBalance + accruedInterest`.
   - `ltvDenominator = ltvBasis === 'COLLATERAL' ? effectiveCollateralLow : totalAssetsLow`.
   - `ltv = totalLiability <= 0 ? 0 : ltvDenominator > 0 ? (totalLiability / ltvDenominator) * 100 : 9999`.
   - If `ltv > leverage.maxLtv` → trigger LTV bankruptcy.
3. **End-of-Month Negative Cash / Negative Shares Check**:
   - If `!isBankrupt && cashBalance < -1e-6` → trigger Negative Cash bankruptcy (log `'BANKRUPTCY: Negative Cash Balance'`).
   - If `!isBankrupt && (shares.QQQ < -1e-6 || shares.QLD < -1e-6)` → trigger Negative Shares bankruptcy.
   - Clamp any `[-1e-6, 0)` dust on `cashBalance`, `shares.QQQ`, `shares.QLD` to `0`.
4. **Bankruptcy Liquidation State**:
   - Upon triggering bankruptcy in month `index`: set `isBankrupt = true`, `bankruptcyDate = dataRow.date`, keep the breaching `ltv` on that month's state (so the LTV chart shows the breach spike), and liquidate all balance-sheet positions to `0` (`shares = { QQQ: 0, QLD: 0 }`, `cashBalance = 0`, `debtBalance = 0`, `accruedInterest = 0`, `totalValue = 0`, `beta = 0`).
   - Log the exact pre-liquidation forensic figures in the `INFO` alert event.

#### Phase 4: Book Valuation (Close Prices)
When `!isBankrupt`:
- `qqqValClose = shares.QQQ * dataRow.qqqClose`
- `qldValClose = shares.QLD * dataRow.qldClose`
- `totalAssetsClose = qqqValClose + qldValClose + cashBalance`
- `totalLiability = debtBalance + accruedInterest`
- `totalValue = Math.max(0, totalAssetsClose - totalLiability)`
- `beta = totalValue > 0 ? (qqqValClose * 1 + qldValClose * 2) / totalValue : 0`

### 5.5 Financial Metrics & Investor Cash-Flow IRR (`services/financeMath.ts`)
- **Investor Cash-Flow Vector (`investorCashFlows`, length `N + 1`)**:
  - For each month `index` (`0 .. N-1`):
    - `cf[index] = -externalStrategyFlow_index + borrowAmount_index`
      - Month 0 initial capital `$1M` → `-1,000,000` (outflow from investor)
      - Monthly/yearly positive DCA `+$1,000` → `-1,000` (outflow from investor)
      - Negative DCA living expense `-$2,250` → `+2,250` (inflow to investor)
      - Leverage annual borrowing `+$25,000` → `+25,000` (inflow to investor, **user-decided**)
  - Terminal period `t = N`: `cf[N] = finalState.totalValue` (terminal Net Equity, already net of `debtBalance + accruedInterest`).
  - Note: With zero interim flows (`contributionAmount = 0`, no borrowing), `cf = [-initial, 0, ..., 0, +final]` over `N` months (`years = N / 12`), so `IRR === CAGR` identically.
- **`calculateIRRFromCashFlows(cashFlows: number[]): number`**:
  - Verify mixed signs exist; otherwise return `0` (or `-100` if outflows exist with zero inflows).
  - Damped Newton-Raphson keeping `1 + rate > 1e-6`, followed by bracketed bisection fallback on `(-0.9999, upper]` if Newton fails to converge.
  - Keep legacy `calculateIRR(...)` exported as a thin wrapper building the regular cash-flow array and delegating to `calculateIRRFromCashFlows`.
  - Bankrupt strategies continue to report `cagr = -100`, `irr = -100`, `calmarRatio = -100` so failed runs never outrank surviving runs.
- **Fixed / Guarded Metrics**:
  - `calculateRealValue(finalState.totalValue, config.leverage.inflationRate || 0, years)` — fix swapped argument order; guard `years <= 0` and `annualInflation <= -100`.
  - `calculateSharpeRatio`: skip transitions where `prev <= 0` (fixes `0/0 = NaN` after bankruptcy); return `0` when `< 2` valid return observations or `stdDev === 0`.
  - `calculateMaxDrawdown`: guard empty history and `peak <= 0`; clamp output to `[0, 100]`.
  - `calculateCAGR`: return `0` if `startVal <= 0 || years <= 0`; return `-100` if `endVal <= 0`.
  - `calculateUlcerIndex` & `calculateAnnualReturns`: guard zero denominators and empty inputs.

### 5.6 Financial Report Balance Sheet Reconciliation (`components/FinancialReportModal.tsx`)
- Balance Sheet liabilities section displays:
  - Principal Debt (`state.debtBalance`)
  - Accrued Interest (`state.accruedInterest`, shown when `> 0` or alongside total debt)
  - Total Liabilities (`state.debtBalance + state.accruedInterest`)
- Summary strip `Final Debt` and Journal `Total Debt` column show `debtBalance + accruedInterest`.
- Register all new UI strings across `en`, `fr`, `zh-CN`, `zh-TW` in `services/i18n.tsx`.
- Because both engine valuation and Balance Sheet now use `Close` prices and include `accruedInterest`, `Total Assets - Total Liabilities === Equity` holds to the cent on every row (including `$0 - $0 = $0` for bankrupt rows).

### 5.7 Fast-Mode Option (Phase 2 Foundation)
- Add `SimulationOptions = { recordEvents?: boolean }` as an optional 6th parameter to `runBacktest` (default `{ recordEvents: true }`).
- When `recordEvents === false`, skip all event object & string construction while executing the exact same numeric transitions.
- Bit-identical numerical parity between `recordEvents: true` and `recordEvents: false` is enforced by property tests.

### 5.8 Formal Invariant Auditor & Property-Based Test Suite
Create `services/invariants.ts` exposing pure audit functions (reusable in unit tests, property tests, and optional debug diagnostics):
1. **Length & Finiteness**: `history.length === marketData.length`; every state field and metric is `Number.isFinite`.
2. **Non-Negativity**: `shares.QQQ >= 0`, `shares.QLD >= 0`, `cashBalance >= 0`, `debtBalance >= 0`, `accruedInterest >= 0`, `totalValue >= 0`, `ltv >= 0`, `beta >= 0`.
3. **Balance Sheet Identity**:
   - Surviving month `t`: `totalValue === Math.max(0, Assets_Close(t) - (debtBalance_t + accruedInterest_t))` within tolerance (`1e-6 * max(1, Assets_Close)`).
   - Bankrupt month `t`: all position & liability fields and `totalValue` equal `0`.
4. **Net Worth Bridge Conservation Law**:
   For every consecutive pair of surviving months `(t-1, t)` where equity is non-clamped (`Assets_Close >= Liabilities`):
   $$E_t - E_{t-1} = \underbrace{S_{\text{QQQ},t-1}\Delta P_{\text{QQQ,close},t} + S_{\text{QLD},t-1}\Delta P_{\text{QLD,close},t}}_{\text{Market P\&L}} + I_{\text{cash},t} - I_{\text{debt},t} + C_t - W_t$$
   Must hold within relative floating-point tolerance (`1e-6 * scale`) across all 5 strategies, all 3 interest modes, and both LTV bases.
5. **LTV Solvency Invariant**: Every surviving leveraged month has `ltv(Low) <= maxLtv + 1e-9`; LTV-triggered bankruptcy month has `ltv(Low) > maxLtv`.
6. **Bankruptcy Absorption**: Once bankrupt at `t*`, `bankruptcyDate === marketData[t*].date` and every month `t > t*` remains liquidated at zero with `ltv === 0`.
7. **Input Immutability**: Deep snapshot equality of `marketData` and `config` before/after `runBacktest`, and of `state` before/after any strategy function.
8. **Fast-Mode Parity**: Bit-identical numeric equality between `recordEvents: true` and `recordEvents: false`.

Create `services/__tests__/invariants.property.test.ts` powered by `fast-check`:
- Randomized valid `AssetConfig` (all 5 strategies, 3 interest modes, 2 LTV bases, positive/zero/negative DCA, monthly/quarterly/yearly intervals, varied `yearlyContributionMonth`, weights including > 100% edge inputs, inflation, pledge ratios) × randomized synthetic market paths (bull, bear, crash, flat, high volatility).
- Verify all 8 invariants above on every generated scenario.
- Verify **Risk Monotonicity properties**:
  - Lowering `qqqLow`/`qldLow` (holding `Close` fixed) never reduces `ltv` and never turns a bankrupt run into a surviving run.
  - Raising `leverage.interestRate` under `FIXED` withdrawals and **`CAPITALIZED` / `MATURITY`** interest modes (all 5 strategies) never decreases total liability on surviving runs and never turns a bankrupt run into a surviving run. *(Designer call: scoped to `CAPITALIZED` and `MATURITY` because under `MONTHLY` mode, deducting cash interest can cross `FLEXIBLE_1`/`FLEXIBLE_2`'s discontinuous `cashBalance < targetCash` threshold or reduce cash available for `SMART` dip-buying, legitimately altering holdings and making LTV path-dependent rather than monotonic.)*
- Verify **Analytical Closed-Form & IRR Properties**:
  - `NO_REBALANCE` with 0% cash yield, 0 contribution, no leverage matches analytical formula `initialCapital * (w_qqq * P_qqq,T/P_qqq,0 + w_qld * P_qld,T/P_qld,0 + w_cash)` within `1e-6`.
  - Surviving runs with zero interim cash flows satisfy `|IRR - CAGR| < 1e-4`.
  - Surviving runs where IRR is well-defined satisfy `|NPV(cashFlows, monthlyRate)| <= 1e-5 * sum(|cf|)`.

---

## 6. What's Left to the Builder

- Exact internal helper module boundaries (e.g., whether `normalizeAllocationWeights` and `isContributionMonth` live in `services/strategies.ts` or a dedicated `services/accounting.ts` helper imported by both `strategies.ts` and `simulationEngine.ts`).
- Exact formatting of forensic details inside the bankruptcy `INFO` alert event string (while preserving existing substring contracts such as `'BANKRUPTCY: Negative Cash Balance'` and `'MARGIN CALL / LIQUIDATION'`).
- Fixing the existing `simulationEngine.test.ts` test fixtures that mistakenly configured `maxLtv: 10` (10% instead of 100%) on non-bankruptcy borrowing/interest tests, and verifying/updating any historical-value test assertions if needed after switching book valuation from `Low` to `Close`.
- Choosing `fast-check` run counts (`numRuns`) so the Vitest suite remains thorough yet finishes quickly inside Docker CI.
