# Monte Carlo Implementation Plan

> **For agentic workers:** executed natively in one session, tests first. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Run 5,000 resampled market paths per profile in the browser and report ruin, loss, balance range and drawdown.

**Architecture:** Pure sampler + allocation-free kernel + summary, run inside one Web Worker; a React panel under the backtest results starts, cancels and shows it.

**Tech Stack:** TypeScript, Vite workers, Recharts, Vitest, fast-check, Playwright. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-23-monte-carlo-design.md`

## Global Constraints

- 5,000 paths; years 10 / 20 / 30 (default 30); mean block 12 months; default seed 2026.
- `runBacktest` and `strategies.ts` behaviour unchanged.
- 5 profiles × 5,000 × 30 years: under 1 s on desktop, under 3 s with 5× CPU slowdown.
- All UI strings in `services/i18n.tsx`, 4 languages.

## Review Focus

- Borrowing from an account that was empty and debt-free last month: unit NAV must follow the engine's prior-month-debt rule.
- Cash-only plan with zero yield: final equals invested, must not count as a loss through rounding.
- Every path ruined: chart and table must still render.
- Profile edited or panel unmounted mid-run: the worker stops and no stale result appears.
- Worker fails to load: error with retry, backtest unaffected.

## Tasks

- [x] **1. Sampler** — `services/monteCarlo/sampler.ts`: `buildReturnFactors(MarketDataRow[]): Float64Array`, `createRandom(seed, stream): () => number`, `fillPath(...)`. Test: `services/__tests__/monteCarloSampler.test.ts`.
- [x] **2. Kernel** — `kernel.ts`: `compilePlan(strategyType, config)`, `runPath(plan, prices, months, outcome, yearly, offset, stride)`. Test: exact equality with `runBacktest` in `monteCarloKernel.test.ts`.
- [x] **3. Runner** — `runner.ts`: `runMonteCarlo(request, factors, onProgress): PlanSummary[]`. Test: percentiles, loss, ruin, determinism, in `monteCarloRunner.test.ts`.
- [x] **4. Worker and client** — `worker.ts`, `client.ts`: `startMonteCarlo(request, handlers, createWorker?): () => void`. Test with a fake worker.
- [x] **5. Panel** — `chart.ts`, `components/MonteCarloPanel.tsx`, `App.tsx`, `i18n.tsx`; benchmark profiles extracted to `services/benchmarks.ts`. Test: chart helper, dictionary keys, `e2e/monte_carlo.spec.ts`.
- [x] **6. Verify** — unit tests, lint, format, build, E2E, normal and slowed-CPU timing; open PR.
- [x] **7. Ruin timing, reasons and bad-luck drawdown** — `PlanSummary.ruin: RuinSummary | null`, `buildRuinChart`, `formatDrawdown`; panel split into `components/monteCarlo/`. Test: `monteCarloRunner.test.ts`, `monteCarloChart.test.ts`, `e2e/monte_carlo.spec.ts`.
- [x] **8. Withdrawal and loan limits, simpler page** — `limits.ts`: `findPlanLimit(plan, settings, factors): PlanLimit | null`, `findPartialWithdrawalSources(plan)`; worker posts `limit` per plan, then `done`; one table (cards on phones), charts behind a details toggle, copy rewritten in four languages. Test: answers checked against `runMonteCarlo` for every strategy in `monteCarloLimits.test.ts`; `e2e/monte_carlo.spec.ts`.
