# Accounting Review Fixes (1.8.2)

**Goal:** Fix the confirmed findings of the 2026-12-29 accounting review of 1.8.1 without changing any other result.

**Method:** Tests first; every fix starts from a test that fails on 1.8.1. Then the full Docker suite, and a bulk comparison of 1.8.1 and 1.8.2 that allows differences only where a fix explains them.

| Finding                                                                         | Fix                                                                    | Results that may change                          |
| ------------------------------------------------------------------------------- | ---------------------------------------------------------------------- | ------------------------------------------------ |
| H1: a January withdrawal above total assets was rebalanced into negative shares | `strategyRebalance` and the kernel rebalance only a positive balance   | Ruin on shortfalls under about $0.0005; log text |
| H2: a loan that breaks the LTV limit counted as money received                  | The kernel adds a loan to `withdrawn` only after the LTV check         | Chance of loss, plans with pledged loans         |
| H3: the limit search skipped paths after stepping back                          | `isConfirmed` simulates every path not proven at that exact amount     | Limits, in rare cases, downwards                 |
| H4: year-end rules traded in an opening December                                | SMART, FLEXIBLE_1 and FLEXIBLE_2 skip the first month                  | Backtests that start in December                 |
| M1: Sharpe subtracted a compounded yearly rate from a simple yearly return      | Compare monthly return with the monthly cash rate                      | Sharpe Ratio, slightly up                        |
| M2: worst year was capped at 0%                                                 | `calculateWorstYearReturn`: funded period, no opening month on its own | Worst year when every year gained                |
| M3: negative amounts and rates were accepted                                    | Editor and import set them to 0                                        | Such profiles only                               |
| Cash interest label showed yearly rate / 12                                     | Show the compounded monthly rate                                       | Log text                                         |

**Not changed, on purpose**

- Plans that never held QLD still buy the dip. 60/0/40 with SMART gets its QLD this way.
- Borrowing in the first month and again in January, the inflation index of loans, and no borrowing against collateral with a pledge ratio of 0.
