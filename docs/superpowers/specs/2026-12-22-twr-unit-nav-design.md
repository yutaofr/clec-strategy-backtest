# TWR（单位净值）绩效核算体系设计文档

- **日期**：2026-12-22
- **分支**：`feat/twr-unit-nav`（基于 `main` 提交 `10e42aa`）
- **状态**：已批准开工（按 Subagent-driven 严格串行：任务 0 → 3 后停机复核，任务 4 → 6 完成后开 PR 前复核）
- **前置背景**：Phase 1（PR #35）已完成回测引擎账目、估值口径（Close 记账 / 有效 Low 验 LTV）、`N - 1` 计息期、贴现规模 IRR 求解器与不变量审计器加固；PR #36 已补全破产原因横幅与审计器 Beta/微尘校验。当前遗留口径问题为：回撤、夏普比率、痛苦指数、年度回报、修复期和 CAGR 仍按账户净资产 `totalValue` 计算，定投、取款和质押借款会被混入投资涨跌。

---

## 1. 目标、非目标与核心约束

### 目标

1. 为每个月度状态引入基金份额法（Fund-Unit Method）的 **时间加权单位净值 `unitNav`** 与 **份额数 `units`**，剥离外部资金进出对投资表现指标的污染。
2. 保持回测引擎的核心账目逻辑、策略逻辑、偿付能力判定、LTV/Beta 计算和 IRR 现金流口径完全不变。
3. 在界面、图表、性能对比表、数学模型弹窗与 PDF 报告中，清楚区分 **单位净值（TWR，衡量策略本身表现）** 与 **账户余额 / 资金加权（Account Equity / IRR，衡量投资者口袋里的真实资金变化）** 两种口径，并补充穿仓恢复警示、质押杠杆提示与 CAGR 口径变更说明。
4. 在 `services/invariants.ts` 中新增独立 TWR 递推核验、份额守恒核验、存活方案 7 项 TWR 指标全量独立重算与反向篡改测试，并用属性测试和确定性回归测试验证所有边界条件。
5. 顺手完成多语言文案清理：更新 4 种语言的 `bankruptcyDescNegativeShares`，删除不再使用的 `bankruptcyDesc` 键及旧断言。

### 非目标

- 不改动任何策略买卖规则（`services/strategies.ts`）、不改动破产判定条件（`LTV_EXCEEDED` / `NEGATIVE_CASH` / `NEGATIVE_SHARES`）、不改动 `investorCashFlows` 与 IRR 求解器。
- 不在本阶段引入蒙特卡洛模拟或 Block Bootstrap（排在 TWR 落地之后）。
- 不为 `calculateMaxDrawdown` 添加 `[0, 100]` 截断（沿用既有决议，避免掩盖异常数据）。

### 架构约束

- `services/invariants.ts` 保持零导入 `services/accounting.ts` 与 `services/financeMath.ts`，所有 TWR 递推、份额守恒和指标重算逻辑均在审计器内独立实现。
- 严格模式 TypeScript（禁止 `any`），全量构建、单测、Lint、E2E 均在 Docker 容器中执行。
- 维持 `recordEvents: false` 快模式与全量模式的比特级一致（`unitNav`、`units` 及所有 metrics 均须严格一致）。

---

## 2. 方案对比与选型

在时间加权收益率（TWR）的工程实现上，对比了三种常见方案：

| 方案                                  | 做法                                                                                                                                                                                                                                      | 优点                                                                                                                                                                      | 缺点                                                                                                                                                          |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **A. 期末现金流精确份额法（已选定）** | 在引擎每月 Phase 1（计息/付息）之后、Phase 2（策略执行与外部资金进出）之前直接读取净资产 $E_t^{\text{pre}}$，逐月累乘 $\text{unitNav}_t = \text{unitNav}_{t-1} \cdot (E_t^{\text{pre}} / E_{t-1})$，并记录 `units = totalValue / unitNav` | 与引擎期末收盘价交易时序 100% 对齐；避免 $E_t - F_t$ 相减导致的大额现金流精度抵消；不受 Phase 2b 微尘归零和 Phase 4 `Math.max(0, ...)` 截断污染；符合 GIPS 期末现金流规范 | 需在 `simulationEngine.ts` Phase 1 与 Phase 2 之间捕捉一次 $E_t^{\text{pre}}$                                                                                 |
| B. 事后用 $E_t - F_t$ 反推            | 仅读取最终 `history[t].totalValue`，减去外部现金流 $F_t$ 后算当月收益                                                                                                                                                                     | 无需在循环中间读取状态                                                                                                                                                    | 大额取款/定投时 $(E_t - F_t)$ 易出现浮点大数相消；无法区分 Phase 4 `Math.max(0, ...)` 截断前真实的负净资产 $E_t^{\text{pre}} \le 0$（会误判救援定投清零场景） |
| C. Modified Dietz 近似法              | 假设外部现金流在月中发生，用 $E_{t-1} + 0.5 F_t$ 做分母                                                                                                                                                                                   | 常见于缺乏交易日估值的月报                                                                                                                                                | 与本引擎实际执行规则冲突（引擎在月底收盘价执行定投/取款/借款，当月新存入的钱并未享受当月涨跌和利息），会导致无涨跌纯现金账户产生虚假偏差                      |

**结论**：采用 **方案 A（期末现金流精确份额法）**。

---

## 3. 核心设计详解

### 3.1 外部现金流 vs. 投资表现的分类及理由

下表列出引擎内每一类资金变动在 TWR 下的归属，以及对应的经济理由和 IRR 对称关系：

| 资金项目                                                                          | 引擎阶段                      | TWR 分类                         | 对 `unitNav` 的影响                                            | 对 `units` 的影响                                       | 理由                                                                                                                                                                                                                                                                                                                        |
| --------------------------------------------------------------------------------- | ----------------------------- | -------------------------------- | -------------------------------------------------------------- | ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 初始投入 $C_0$                                                                    | Phase 2 ($t = 0$)             | **外部现金流（申购）**           | 不产生当月涨跌（基准为 `1.0`）                                 | 按 `unitNav_0 = 1` 建仓份额                             | 期初投入本金，尚未经历持有期                                                                                                                                                                                                                                                                                                |
| 正向定投 $C_t > 0$                                                                | Phase 2 ($t \ge 1$)           | **外部现金流（申购）**           | **不计入**当月收益                                             | 按当月 $\text{unitNav}_t$ 增发份额                      | 投资者从外部追加本金，属于资金注入，非投资盈利                                                                                                                                                                                                                                                                              |
| 定期取款 / 负向定投 $C_t < 0$                                                     | Phase 2 ($t \ge 1$)           | **外部现金流（赎回）**           | **不计入**当月亏损                                             | 按当月 $\text{unitNav}_t$ 赎回份额                      | 投资者提现用于消费，属于资金撤出，非投资亏损                                                                                                                                                                                                                                                                                |
| 质押借款提现 $W_t > 0$                                                            | Phase 3 ($t = 0$ 或每年 1 月) | **外部现金流（权益赎回）**       | **借款本金本身不计入**当月亏损；**后续月份的杠杆放大效应计入** | 净资产减少 $W_t$，对应份额减少 $W_t / \text{unitNav}_t$ | 借款用于支付生活费，总资产不变、负债增加 $W_t$、净资产减少 $W_t$，投资者口袋实时收到 $+W_t$ 现金。这相当于投资者赎回 $W_t$ 权益、同时把组合资产杠杆率提高到 $A_t / E_t$。若把借款本金算作亏损，每年 1 月提取生活费都会在回撤图上制造虚假暴跌；而留存权益承担的更高杠杆波动和利息成本，会在后续每个月完整体现在 `unitNav` 中 |
| 现金利息 $+I_{\text{cash}, t}$                                                    | Phase 1 ($t \ge 1$)           | **投资表现**                     | **计入**当月正收益                                             | 不直接改变份额                                          | 组合内现金仓位产生的内生投资收益                                                                                                                                                                                                                                                                                            |
| 贷款利息 $-I_{\text{debt}, t}$（`MONTHLY` / `MATURITY` / `CAPITALIZED` 三种模式） | Phase 1 ($t \ge 1$)           | **投资表现**                     | **全部计入**当月负收益（融资成本）                             | 不直接改变份额                                          | 维持杠杆头寸必须支付的融资代价。无论现金实付（资产减少）、到期单利（`accruedInterest` 增加）还是复利本金化（`debtBalance` 增加），Phase 1 后净资产变化量恒为 $-I_{\text{debt}, t}$，三种付息方式在 TWR 中自然统一                                                                                                           |
| 策略内部买卖（再平衡 / 止盈 / 补仓）                                              | Phase 2                       | **内部资产置换（零外部现金流）** | 零瞬时影响（按 Close 价零滑点成交）                            | 零影响                                                  | 仅改变组合内 QQQ/QLD/Cash 权重，不改变净资产                                                                                                                                                                                                                                                                                |
| 微尘归零（`[-1e-6, 0) -> 0`）                                                     | Phase 2b                      | **账面极小数值修正**             | 不影响当月 $r_t$（因 $E_t^{\text{pre}}$ 在 Phase 2 之前捕捉）  | 吸收进 `units = totalValue / unitNav`                   | 保证 `units * unitNav === totalValue` 精确闭合                                                                                                                                                                                                                                                                              |

**与 IRR 的严格对称性**：

- 组合视角的净外部资金流入：$F_t = C_t - W_t$
- 投资者视角的外部现金流（不含期末残值）：$\text{investorCashFlow}_t = -C_t + W_t = -F_t$
- 两者符号严格相反、口径完全一致：任何流入/流出投资者口袋的资金，在 IRR 中做资金加权计入，在 TWR 中做申购/赎回剥离；任何发生在组合内部的资产涨跌、现金生息与杠杆利息，在两者中均计为真实投资表现。

---

### 3.2 当月时点与单位净值逐月递推公式

在 `services/simulationEngine.ts` 的月度循环（`index = 0 .. N - 1`）中，精确时序如下：

```
上月末收盘状态 (t-1): shares_{t-1}, cash_{t-1}, debt_{t-1}, accrued_{t-1}, E_{t-1}, unitNav_{t-1}, units_{t-1}
  │
  ▼ [Phase 1: 银行计息与偿息 (t >= 1)]
  │   + 现金计息 I_cash (按月复利率)
  │   - 贷款计息 I_debt (MONTHLY / MATURITY / CAPITALIZED)
  │
  ▼ ★ [TWR 估值捕捉点: 现金流发生前 (Pre-Flow), 按当月 Close 估值]
  │   E_t^{pre} = shares_{t-1}.QQQ * qqqClose_t
  │             + shares_{t-1}.QLD * qldClose_t
  │             + cash_t^{after-P1}
  │             - (debt_t^{after-P1} + accrued_t^{after-P1})
  │
  ▼ [Phase 2: 策略执行 (当月期末 Close)]
  │   应用外部定投/取款 C_t，并按 Close 价执行再平衡/交易
  │
  ▼ [Phase 2b: 负现金/负份额破产检查与微尘归零]
  │   cash < -1e-6 -> NEGATIVE_CASH；shares < -1e-6 -> NEGATIVE_SHARES
  │
  ▼ [Phase 3: 质押借款与有效 Low 价 LTV 检查 (当月期末)]
  │   首月或每年 1 月按 Close 资产借款 W_t；按 min(low, close) 检验 LTV > maxLtv -> LTV_EXCEEDED
  │
  ▼ [Phase 4: 清算归零 或 收盘净资产估值 & 更新 unitNav / units]
```

**外部现金流时点约定**：所有外部现金流（$C_t$ 与 $W_t$）均发生在**当月期末（Close 价格成交之后）**。

- 当月新存入的定投资金从下月（$t+1$）开始参与市场涨跌与计息。
- 当月提取的取款或质押借款在当月完整参与了持有期收益与利息，于期末离场。

**常量定义**：

- `services/accounting.ts`：`INITIAL_UNIT_NAV = 1`（单位净值基准 `1.0000`）、`NAV_MIN_EQUITY = ACCOUNTING_EPSILON`（`1e-6`）
- `services/financeMath.ts`：`SHARPE_MIN_STD_DEV = 1e-9`（月度标准差下限）、`RECOVERY_PEAK_REL_TOL = 1e-12`（修复期回到前高的相对容差）

**正常存活月份（$t \ge 1$，且 $E_{t-1} > \text{NAV\_MIN\_EQUITY}$、$\text{unitNav}_{t-1} > 0$、$E_t^{\text{pre}} > 0$）的递推公式**：

$$r_t = \frac{E_t^{\text{pre}} - E_{t-1}}{E_{t-1}} = \frac{E_t^{\text{pre}}}{E_{t-1}} - 1$$

$$\text{unitNav}_t = \text{unitNav}_{t-1} \times (1 + r_t) = \text{unitNav}_{t-1} \times \frac{E_t^{\text{pre}}}{E_{t-1}}$$

$$\text{units}_t = \frac{E_t}{\text{unitNav}_t}$$

其中 $E_t = \text{totalValue}_t = \max(0,\; \text{totalAssetsClose}_t - \text{totalLiability}_t)$。

**份额守恒恒等式**：

- 外部现金流 $F_t = C_t - W_t$ 在期末按 $\text{unitNav}_t$ 申购/赎回份额 $\Delta \text{units}_t = F_t / \text{unitNav}_t$：
  $$(\text{units}_t - \text{units}_{t-1}) \times \text{unitNav}_t = E_t - E_t^{\text{pre}} = C_t - W_t + \delta_{\text{dust}, t}$$
  其中 $\delta_{\text{dust}, t} \in [0,\; \text{dustTol}_t]$ 为 Phase 2b 单向微尘归零（`[-1e-6, 0) -> 0`）可能引入的极小正偏移。
- 引擎直接采用 `units_t = totalValue / unitNav_t` 计算份额，既满足份额守恒，又能消除多期累加舍入漂移，并让 `units_t * unitNav_t === totalValue_t` 在所有 `unitNav_t > 0` 的月份精确成立。

---

### 3.3 边界条件处理规则

| 场景                                                                  | 触发条件                                                                                                                                                                                                                                           | `unitNav_t`                                            | `units_t`                                                          | 对风险/收益指标与口径的影响                                                                                                                                                                                                                                                                                                                                     |
| --------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ | ------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **1. 首月正常存活**                                                   | $t = 0$，未破产，$E_0 > \text{NAV\_MIN\_EQUITY}$（含首月即借款 $W_0 > 0$ 但 $E_0 > 10^{-6}$）                                                                                                                                                      | `1`                                                    | `E_0`                                                              | 建仓基准日，尚无持有期收益                                                                                                                                                                                                                                                                                                                                      |
| **2. 首月零资金 / 无负债空仓存活**                                    | $t = 0$，未破产，$E_0 \le \text{NAV\_MIN\_EQUITY}$ **且** 首期末无负债（`debtBalance_0 + accruedInterest_0 <= 0`，如 `initialCapital = 0` 待后续定投）                                                                                             | `1`                                                    | `E_0`（通常为 `0`）                                                | 处于未入金休眠态，不计入有效建仓起点                                                                                                                                                                                                                                                                                                                            |
| **3. 首月即破产**                                                     | $t = 0$ 触发 `LTV_EXCEEDED` / `NEGATIVE_CASH` / `NEGATIVE_SHARES`                                                                                                                                                                                  | `0`（后续月份保持 `0`）                                | `0`                                                                | `cagr = -100`，`irr = -100`，`maxDrawdown = 100`，`calmarRatio = -100`，`painIndex = 100`，`worstYearReturn = -100`，`sharpeRatio = 0`，`maxRecoveryMonths = elapsedMonths`（`N - 1`，单月为 `0`）；首年年度回报柱状图与历史回撤曲线均显示 `-100%`                                                                                                              |
| **4. 中途破产当月 ($t = t^* \ge 1$)**                                 | 触发任一破产原因（`LTV_EXCEEDED` / `NEGATIVE_CASH` / `NEGATIVE_SHARES`）                                                                                                                                                                           | `0`                                                    | `0`                                                                | 若 $E_{t^*-1} > 10^{-6}$ 且 $\text{unitNav}_{t^*-1} > 0$，当月 TWR 收益率为 `-1`（`-100%`），计入夏普样本；当年年度回报与回撤均落至 `-100%`；`cagr = -100`，`maxDrawdown = 100`，`calmarRatio = -100`                                                                                                                                                           |
| **5. 破产之后 ($t > t^*$)**                                           | `isBankrupt === true`                                                                                                                                                                                                                              | `0`（吸收态）                                          | `0`                                                                | 跳过夏普月度收益样本（避免把 `0 -> 0` 当成 `0%` 低波动收益）；痛苦指数与修复期继续按 `-100%` 水下状态累计；破产后完整自然年年度回报记为 `0%`（沿用现有 `start <= 0 -> 0` 规则）                                                                                                                                                                                 |
| **6a. 存活、上期末无负债且净资产接近 0（空仓 / 休眠期）**             | $t \ge 1$，未破产，$\text{unitNav}_{t-1} > 0$，$E_{t-1} \le \text{NAV\_MIN\_EQUITY}$ **且** 上期末无负债（`prev.debtBalance + prev.accruedInterest <= 0`），且当月未触发规则 6b                                                                    | **冻结**：$\text{unitNav}_t = \text{unitNav}_{t-1}$    | `E_t / unitNav_t`（若当月重新入金 $E_t > 0$ 则按冻结净值重建份额） | 当月无风险资金在场，**跳过夏普月度收益样本**，避免除零、无穷大或插入虚假 `0%` 收益；若此前从未入金，`firstActiveIndex` 指向首次 $E_t > 10^{-6}$ 的月份，前期空仓月不稀释 `painIndex` 也不拉长 `cagr` 年化分母                                                                                                                                                   |
| **6b. 存活、当月末净资产接近 0 且仍有负债（当月生效，含首月与末月）** | 任意月份 $t \ge 0$（**含首月 $t = 0$ 与最后一个月 $t = N - 1$**），未破产，当月末 $E_t \le \text{NAV\_MIN\_EQUITY}$ **且** 当月末仍有负债（`debtBalance_t + accruedInterest_t > 0`，例如 `maxLtv > 100` 时过度借款或亏损令净资产耗尽但未触发强平） | **`0`（当月立即归零，且后续所有月份维持 `0` 吸收态）** | `0`                                                                | 带负债归零意味着权益当月已穿仓，严禁冻结净值。当月起归 `0` 并在横幅、表格与 PDF 中标明“曾穿仓（单位净值已归零）”（注明“当前余额不代表原有投资已恢复”）；`maxDrawdown = 100%`、`cagr = -100%`、`calmarRatio = -1`；若首月触发，同时有 `painIndex = 100`、`worstYearReturn = -100`、`maxRecoveryMonths = N - 1`                                                   |
| **7. 存活但现金流前净资产归零/转负（“救援定投”清零）**                | $t \ge 1$，未破产，$E_{t-1} > \text{NAV\_MIN\_EQUITY}$、$\text{unitNav}_{t-1} > 0$，但 $E_t^{\text{pre}} \le 0$（例如高杠杆暴跌致原有权益穿仓，但同月大额定投 $C_t$ 救活账户通过 Phase 3 LTV 检查）                                                | **`0`（吸收态清零，后续月份维持 `0`）**                | `0`                                                                | 原有 1 份单位净值在定投到达前已发生 100% 亏损（$r_t = -1$）。在 TWR 视角下真实反映该次穿仓：`maxDrawdown = 100%`，`cagr = -100%`，`worstYearReturn = -100%`，`calmarRatio = -1`；账户与 MWR 视角下 `finalBalance` 与 `irr` 依然记录救援后的真实余额与投资者回报；界面横幅/表格/PDF 触发“曾穿仓（单位净值已归零）”中性警示，并注明“当前余额不代表原有投资已恢复” |
| **8. 极端数值下溢 / 溢出保护**                                        | 正常递推中 `nextNav <= 0` 或 `!Number.isFinite(nextNav)` 或 `!Number.isFinite(units)`                                                                                                                                                              | `0`                                                    | `0`                                                                | 防止 IEEE 754 极小下溢或除以极小净值导致 `Infinity` / `NaN`                                                                                                                                                                                                                                                                                                     |
| **9. 全程从未入金，或首次入金就在最后一个月**                         | 全程未入金（`firstActiveIndex === -1`），或首次入金发生在最后一个月（`firstActiveIndex === N - 1`，有效持有期 `activeElapsedMonths === 0` 且未破产、未穿仓）                                                                                       | 全程 `1`                                               | 末月按 `E_{N-1} / 1` 建仓（全程未入金则为 `0`）                    | **`cagr` 明确返回 `0`**（避免 `0 / 0` 或无穷大年化），`sharpeRatio = 0`、`maxDrawdown = 0`、`painIndex = 0`、`maxRecoveryMonths = 0`、`calmarRatio = 0`                                                                                                                                                                                                         |

> **产品约定说明（关于破产记 `-100%`）**：
> 在本产品中，任何原因触发清算破产（`LTV_EXCEEDED`、`NEGATIVE_CASH`、`NEGATIVE_SHARES`）都会将 `unitNav` 清零并把 `cagr` / `irr` / `worstYearReturn` 记为 `-100%`、`maxDrawdown` 记为 `100%`。需要注意：**破产记 `-100%` 是一项统一的产品风控约定，未必代表市场价格真实跌去 100%**——例如在纯现金或低风险组合中，若生活费取款超出可用现金或某项持仓不足以支付取款，即使市场横盘或上涨也会触发 `NEGATIVE_CASH` / `NEGATIVE_SHARES` 破产，此时 `-100%` 表示的是策略现金流断裂、偿付失败。

**`firstActiveIndex` 统一判定规则**（纯函数 `findFirstActiveNavIndex(history)`）：

- 返回第一个满足 `state.totalValue > NAV_MIN_EQUITY || state.unitNav === 0` 的索引；若不存在则返回 `-1`。
- 常规场景（`initialCapital > 0`）下 `firstActiveIndex === 0`，与全历史窗口完全一致；仅在 `initialCapital = 0` 延迟定投时把统计起点准确对准首次实际入金月份。

---

### 3.4 绩效指标口径切分表（已全部确认）

`SimulationResult.metrics` 保留现有 11 个字段，各指标的口径与精确公式如下：

| 指标字段                           | 展示名（示例）          | 口径                      | 计算规则                                                                                                                                                                                                                                                                                                                                                             | 理由                                                                                                                                              |
| ---------------------------------- | ----------------------- | ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `cagr`                             | 年化回报 (TWR)          | **单位净值 (TWR)**        | 破产为 `-100`；`firstActiveIndex === -1` 返回 `0`；`activeElapsedMonths = N - 1 - firstActiveIndex`，当 `activeElapsedMonths <= 0` 时：若末月 `unitNav <= 0` 返回 `-100`，否则（含首次入金就在最后一个月）返回 **`0`**；其余按 `activeYears = activeElapsedMonths / 12` 计算 `calculateCAGR(history[firstActiveIndex].unitNav, history[N - 1].unitNav, activeYears)` | 衡量策略自身复利能力，与 `IRR (MWR)` 构成行业标准双视角；无现金流时 `CAGR === IRR` 精确成立；`initialCapital = 0` 定期定投也能算出真实策略年化    |
| `maxDrawdown`                      | 最大回撤                | **单位净值 (TWR)**        | 破产为 `100`；其余基于 `unitNav` 计算峰谷回撤（首月 `unitNav === 0` 时初始峰值取 `1`）；不加 `[0, 100]` 截断                                                                                                                                                                                                                                                         | 彻底消除取款造成的虚假回撤，以及定投对真实大跌的掩盖                                                                                              |
| `sharpeRatio`                      | 夏普比率                | **单位净值 (TWR)**        | 仅取活跃月（`prev.totalValue > 1e-6 && prev.unitNav > 0`）的月度 TWR 收益率 $r_t$；沿用 `(avg*12 - cashYieldAnnual/100) / (std*sqrt(12))`；样本 `< 2` 或 **月度标准差 `stdDevMonthly <= 1e-9` 时返回 `0`**（`totalValue` 模式同样适用）                                                                                                                              | 剥离存取款对均值和波动的干扰；`1e-9` 下限防止 4% 纯现金因 `1e-16` 浮点抖动除出天文数字                                                            |
| `painIndex`                        | 痛苦指数 (Ulcer)        | **单位净值 (TWR)**        | 基于 `history[firstActiveIndex..N-1]` 的 `unitNav` 回撤均方根；初始峰值取 `firstActiveIndex > 0 ? history[firstActiveIndex - 1].unitNav : 1`（`firstActiveIndex === -1` 返回 `0`）                                                                                                                                                                                   | 衡量策略真实水下深度与持续痛苦，纯现金月取款为 `0`                                                                                                |
| `maxRecoveryMonths`                | 最大回撤修复期          | **单位净值 (TWR)**        | 基于 `unitNav` 跌破前高后的最长未创新高月数；**当 `val >= peak * (1 - 1e-12)` 即视为回到前高**，同时更新 `peak = Math.max(peak, val)` 防止峰值漂移（`totalValue` 模式同样适用）；首月破产（`history[0].unitNav === 0`）返回 `Math.max(0, history.length - 1)`                                                                                                        | 反映策略自身走出回撤所需时间；`1e-12` 相对容差避免 `1 - 1e-16` 浮点误差造成永不修复                                                               |
| `worstYearReturn` 及年度回报柱状图 | 最差年度回报 / 年度回报 | **单位净值 (TWR)**        | 基于 `unitNav` 的自然年涨跌幅（`calculateAnnualReturns`）；`unitNav` 模式下 `index === 0 && state.unitNav === 0`（首月破产）以 `INITIAL_UNIT_NAV = 1` 为期初基准，自然产出首年 `-100%`，后续破产年因 `prevVal === 0` 返回 `0%`；`ResultsDashboard.tsx` 改直接调用 `calculateAnnualReturns`                                                                           | 真实反映策略在每个自然年的投资盈亏，卡片指标与柱状图共用单一数据源                                                                                |
| `calmarRatio`                      | 卡玛比率                | **TWR / TWR**             | 破产为 `-100`；存活时若 `maxDrawdown > 0` 则取 **`cagr / maxDrawdown`**（均为 TWR 口径；存活穿仓场景下为 `-100 / 100 = -1`），否则 `0`                                                                                                                                                                                                                               | 分子分母同处 TWR 口径，避免时点敏感的 `IRR` 与时点无关的 `MaxDD(TWR)` 混算，也消除存活穿仓时得出正卡玛的悖论；无现金流时与 `IRR / MaxDD` 完全一致 |
| `irr`                              | 内部收益率 (IRR / MWR)  | **账户外部现金流（MWR）** | 保持不变（`calculateIRRFromCashFlows(investorCashFlows)`，破产为 `-100`）                                                                                                                                                                                                                                                                                            | 衡量投资者真实口袋里的资金加权年化回报，直接捕捉回报顺序风险（Sequence-of-Returns Risk）                                                          |
| `finalBalance`                     | 期末余额                | **账户净资产 ($)**        | 保持不变（`finalState.totalValue`）                                                                                                                                                                                                                                                                                                                                  | 投资者账户最终拥有的真实美元净值                                                                                                                  |
| `realFinalBalance`                 | 真实购买力              | **账户净资产 ($)**        | 保持不变（`calculateRealValue(finalBalance, inflationRate, years)`）                                                                                                                                                                                                                                                                                                 | 剔除通胀后的真实账户购买力                                                                                                                        |
| `inflationRate`                    | 通胀率                  | **配置元数据 (%)**        | 保持不变                                                                                                                                                                                                                                                                                                                                                             | 展示参数                                                                                                                                          |

---

### 3.5 界面、PDF 报告区分方案与历史基准变化

#### A. 界面与报告口径区分与风险提示方案（全部支持 `en` / `fr` / `zh-CN` / `zh-TW` 四种语言）

1. **横幅警示（`components/SolvencyBanner.tsx` & `services/solvencyBanner.ts`）**：
   - 在 `services/solvencyBanner.ts` 新增纯函数 `hasSurvivingNavWipeout(res)`（`!res.isBankrupt && res.history.some((h) => h.unitNav === 0)`）与 `getNavWipeoutDate(res)`。
   - **中性穿仓文案约定**（四语言、横幅、表格、PDF 统一；键名与徽章一律不使用 `recovered`）：
     - 短标签（`statusNavWipedOut`）：中文为“曾穿仓（单位净值已归零）”（繁：“曾穿倉（單位淨值已歸零）”），英文为 `'Equity wiped out (Unit NAV = 0)'`，法文为 `'Fonds propres épuisés (VL = 0)'`。
     - 说明文案（`solvencyWipeoutDesc` / `solvencyWipeoutSubNotice`）：明确写出“当前余额不代表原有投资已恢复”（英：`'current balance does not mean the original investment recovered'`，法：`'le solde actuel ne signifie pas que l’investissement initial a été récupéré'`）。
   - **三态展示逻辑**：
     - **红灯（存在破产策略）**：沿用破产原因精准文案；若同组内还有其他策略触发“净值归 0 但账户存活”，在红灯横幅内追加琥珀色副提示，列出策略名、穿仓日期与“曾穿仓（单位净值已归零）”，并注明“当前余额不代表原有投资已恢复”。
     - **琥珀灯（无破产，但存在净值归 0 且账户存活的策略）**：**严禁再显示“全部通过”**（`solvencyAllSurvived`），改为琥珀色穿仓警示横幅，展示上述中性说明并附策略胶囊（`策略名 (日期 · 曾穿仓（单位净值已归零）)`），同时保留右侧三栏统计摘要。
     - **绿灯（全部存活且无净值归 0）**：保持现有“全部通过”提示。
2. **绩效对比表（`components/PerformanceTable.tsx`）**：
   - 调整列分组并利用现有垂直分割线（`border-l`）清晰区分两种口径：
     - 左侧基础列：`策略`、`存活状态`
     - 中间 TWR 策略列：`最大回撤`、`修复期`、`痛苦指数`、`最差年份`、`卡玛比率`、`夏普比率`、`年化 (TWR)`
     - 右侧账户/资金流列（左边界 `border-l` 分隔）：`内部收益率 (IRR)`、`期末余额 ($)`
   - 在表头区展示口径说明图例，区分左侧 **单位净值 (TWR)** 与右侧 **账户资金流 (MWR / $)**。
   - **穿仓状态徽章**：`存活状态` 列对 `hasSurvivingNavWipeout(res)` 渲染琥珀色徽章 `t('statusNavWipedOut')`（“曾穿仓（单位净值已归零）”，悬停 `title` 显示首次穿仓日期），排序优先级为 `破产 > 曾穿仓 > 正常存活`。
   - **质押杠杆提示条**：当结果中包含任意 `isLeveraged === true` 的策略时，在表格顶部渲染醒目的杠杆提示条（同时给 `年化 (TWR)`、`夏普比率`、`卡玛比率` 表头加提示 `title`），说明这三项受质押杠杆放大影响，引导用户同时查看 **IRR、期末余额和 LTV**。
3. **指标卡片与页面内 CAGR 口径说明（`components/ResultsDashboard.tsx` & `components/MetricCard.tsx`）**：
   - 利用现有的 `SectionHeading` `note` 能力，在 `风险与回撤视角` 和 `风险收益比视角` 下标注 **单位净值 (TWR) 口径**。
   - **质押杠杆卡片提示**：当存在 `isLeveraged === true` 策略时，在 **CAGR (TWR)**、**夏普比率**、**卡玛比率** 三张 `MetricCard` 上通过现有 `subValue` 属性展示杠杆影响提示（引导同时看 IRR、期末余额和 LTV）。
   - **页面内 CAGR 口径变更说明**：在 `绝对收益视角`（`Best Balance` / `Best CAGR (TWR)` / `Best IRR` 卡片区上方）直接展示四语言说明条，清楚告知用户：
     1. `CAGR` 已切换为 **单位净值（TWR）** 口径；
     2. 有定投时数字通常会低于旧版，因为旧版把持续追加的定投本金也算成了投资涨幅，而 TWR 剥离了外部本金；同时引导与 `IRR` 对照，分别观察“策略自身复利”与“定投摊薄成本后的资金加权回报”。
   - 卡片标题保留 `CAGR` 关键字（如 `Best CAGR (TWR)`）以兼容 `e2e/calculation.spec.ts`。
4. **图表区（`components/ResultsDashboard.tsx` & `components/ChartTooltip.tsx`）**：
   - **历史回撤图（`#drawdown-chart`）**：数据源与 Y 轴刻度改调用 `services/financeMath.ts` 的纯函数 `computeDrawdownSeries(history)`（基于 `unitNav`；若 `history[0].unitNav === 0` 则以 `INITIAL_UNIT_NAV = 1` 为初始峰值，首月破产曲线自动落在 `-100%`），副标题标注 **单位净值 (TWR)** 口径。
   - **年度回报柱状图**：删去组件内联的 `totalValue` 重算逻辑，改直接调用 `calculateAnnualReturns(res.history)`（基于 `unitNav`），副标题标注 **单位净值 (TWR)** 口径。
   - **资产增长趋势图（`#portfolio-growth-chart`）**：
     - **默认视图保持账户净资产（`$`，`totalValue`）**，保持 `window.__CHART_GLOBAL_MAX` 为美元最大值，完全兼容 `e2e/chart_values.spec.ts`、`e2e/chart_axis.spec.ts`、`e2e/huge_value_axis.spec.ts` 与 PDF 截图。
     - 在卡片顶部**已有标题/工具栏 `div` 内**新增切换按钮：**`账户净资产 ($)` / `单位净值 (TWR)`**（严禁在图表容器之后新增 `div`，保持 `#portfolio-growth-chart > div:last-child` 为动态高度容器以兼容 `e2e/dynamic_height.spec.ts`）。
     - **单位净值图专属刻度与提示格式（不带 `$`，小数位随刻度间距动态决定）**：切换至 `单位净值 (TWR)` 时，Y 轴独立调用 `getCleanAxisConfig(0, dataMaxNav)`（内部保留足够小数位以免如 `step = 0.025` 时将 `1.025` 提前四舍五入成 `1.02`），并使用 `services/chartAxis.ts` 的 `formatUnitNavTick(val, step)` 按刻度间距 `step` 自动确定小数位数（例如 `step = 0.025` 显示 `1.000`、`1.025`、`1.050`、`1.075`；`step = 0.25` 显示 `0`、`0.25`、`0.50`；`step = 5` 显示 `0`、`5`、`10`，**绝不带 `$` 符号**）；悬停提示使用 `ChartTooltip` 新增的 `formatType="nav"`（格式化为 `val.toFixed(4)`，无 `$` 与 `%`）。
   - **LTV 追踪图、Beta 敞口图、现金仓位分析图**：均保持 **账户资产负债表** 口径。
5. **详细财务报告弹窗（`components/FinancialReportModal.tsx`）**：
   - 资产负债表与月度流水账保持 **账户实盘账目（$）** 不变。
   - 在半年度资产负债表卡片顶部 `LTV %` 旁补充展示当期 `单位净值`（`state.unitNav.toFixed(4)`）。
6. **数学模型弹窗（`components/MathModelModal.tsx` & `services/i18n.tsx`）**：
   - 顶部新增 **单位净值 (TWR)** 说明卡片，写明外部现金流定义（$F_t = C_t - W_t$）、现金流前净资产 $E_t^{\text{pre}}$ 与月度递推公式。
   - 更新 4 种语言的 `math_cagr_*`（同步解释口径变化及定投下低于旧版的原因）、`math_dd_*`、`math_sharpe_*`（注明月标准差 `<= 1e-9` 返回 `0`）、`math_calmar_*`（更新为 `CAGR (TWR) / MaxDD (TWR)`）、`math_pain_*` 文案，并同步更新 `services/__tests__/financialReport.test.ts` 的 4 语言断言。
7. **PDF 报告（`services/reportService.ts`）**：
   - 在 `Executive Summary` 中若存在 `hasSurvivingNavWipeout(r)` 的策略，输出醒目提示行，标注策略名、穿仓日期、`Equity wiped out (Unit NAV = 0)` 及 `"current balance does not mean the original investment recovered"`；若存在杠杆策略，补充一行杠杆口径提醒（引导结合 `IRR`、`Final Balance`、`LTV` 查看）。
   - `Performance Metrics` 表格上方新增口径注释行，增加 `Status` 列（显示 `Survived` / `Equity wiped out (Unit NAV = 0)` / `Bankrupt`），表头明确区分 `CAGR (TWR)`、`IRR (MWR)`、`Max DD (TWR)`、`Sharpe (TWR)`、`Calmar (TWR)`、`Pain (TWR)`。
   - **增长图标题跟随当前视图**：`generateProfessionalReport(results, { growthMode })` 根据用户当前在页面选中的视图输出 `'Portfolio Growth (Account Net Equity)'`（默认 `'equity'`）或 `'Portfolio Growth (Unit NAV · TWR)'`（`'nav'`）；回撤图固定为 `'Historical Drawdown (Unit NAV · TWR)'`。
   - 在末页 `AI Analysis Data` JSON 中，**保持现有顶层数组 `AIDataItem[]` 结构不变**，在每个 `AIDataItem` 对象上新增 `navWipeout: boolean`、`navWipeoutDate: string | null` 和覆盖全部 9 项指标的 `metricBasis` 字段（按指标键标注 `'TWR_UNIT_NAV'` / `'MWR_CASH_FLOW'` / `'ACCOUNT_EQUITY'`）。

#### B. 历史基准与现有测试实证变化

以下数据在 Docker 容器内直接基于全量历史行情 `MARKET_DATA`（**`2000-03` 至 `2026-11`**，共 321 个月度快照、320 个计息月）跑出，展示口径切换前（Account Equity）与切换后（TWR Unit NAV，其中 `Calmar = TWR CAGR / TWR MaxDD`）的精确数值变化：

| 场景                             | 存活 | 期末余额（不变） | IRR（不变） |      CAGR 旧 → TWR |      MaxDD 旧 → TWR |      Sharpe 旧 → TWR |     Pain 旧 → TWR |       最差年 旧 → TWR |  修复月 旧 → TWR | Calmar 旧 → TWR |
| -------------------------------- | ---- | ---------------: | ----------: | -----------------: | ------------------: | -------------------: | ----------------: | --------------------: | ---------------: | --------------: |
| 默认 `Conservative` (+5k/月)     | 存活 |     \$21,508,886 |      10.33% | 12.19% → **6.86%** | 71.10% → **79.53%** |      0.54 → **0.32** | 25.56 → **44.19** | -48.61% → **-51.73%** |     89 → **197** | 0.15 → **0.09** |
| 默认 `Aggressive` (+5k/月)       | 存活 |     \$24,849,548 |      11.00% | 12.80% → **6.50%** | 80.10% → **87.46%** |      0.51 → **0.30** | 30.47 → **52.30** | -59.11% → **-61.91%** |     89 → **204** | 0.14 → **0.07** |
| `id=2` 台湾433 借 2.5%/年        | 存活 |      \$4,463,063 |       7.29% | 5.77% → **10.67%** | 77.27% → **64.19%** |      0.21 → **0.42** | 46.22 → **31.06** | -40.44% → **-40.44%** |    213 → **156** | 0.09 → **0.17** |
| `3n492d5zo` 美国433 借 1.9%/年   | 存活 |      \$4,128,217 |       6.63% |  5.46% → **9.02%** | 74.38% → **63.61%** |      0.20 → **0.35** | 45.27 → **33.23** | -43.27% → **-42.83%** |    213 → **164** | 0.09 → **0.14** |
| `oklrsz25f` 台湾433 借 2.6%/年   | 存活 |      \$4,421,349 |       7.32% | 5.73% → **10.97%** | 78.43% → **64.35%** |      0.21 → **0.43** | 47.05 → **31.09** | -40.59% → **-40.49%** |    213 → **155** | 0.09 → **0.17** |
| `tw433_27000_fail` / `6qrqgep01` | 破产 |              \$0 |       -100% |  -100% → **-100%** |     100% → **100%** | 仅按破产前活跃月变化 |    保持高水下痛苦 |     -100% → **-100%** | 保持破产后未修复 | -100 → **-100** |
| `hmky3xsko` 80/20 月取 \$2,250   | 存活 |        \$908,512 |       2.48% | -0.36% → **7.02%** | 80.96% → **71.16%** |     -0.12 → **0.27** | 59.45 → **32.68** | -41.78% → **-37.29%** |    313 → **163** | 0.03 → **0.10** |
| `j6nutxp60` 80/20 月取 \$2,333   | 存活 |        \$725,000 |       2.04% | -1.20% → **7.05%** | 81.70% → **71.18%** |     -0.17 → **0.28** | 62.73 → **32.70** | -42.32% → **-37.30%** |    320 → **163** | 0.02 → **0.10** |
| 纯现金 0% 利息 月取 \$2,000      | 存活 |        \$360,000 |       0.00% | -3.76% → **0.00%** |  64.00% → **0.00%** |    -11.56 → **0.00** |  36.98 → **0.00** |    -5.91% → **0.00%** |      320 → **0** | 0.00 → **0.00** |

**关键现象解读**：

1. **`solvency_scenarios.test.ts` 全部 7 条历史基准断言不受破坏**：这些基准只校验 `isBankrupt`、`bankruptcyDate` 和 `finalBalance`，均保持账户余额与 LTV 口径，数值一分不变。
2. **默认定投方案（`Conservative` / `Aggressive`）不再被定投“美化”**：以前每月 \$5,000 定投掩盖了 2000-03 泡沫高点后的真实 80%+ 跌幅，把恢复期从 197–204 个月“填坑”缩成了 89 个月，还把追加本金算进 CAGR（12.19% 虚高）；切换后 `TWR CAGR`（6.86%）与 `IRR`（10.33%）的差异清晰呈现了“定投抄底”的贡献。
3. **80/20 取款方案（`hmky3xsko` / `j6nutxp60`）消除虚假负夏普**：两套几乎相同的策略，TWR 指标高度一致（~7.0% CAGR、71.2% MaxDD、0.27–0.28 Sharpe、163 月修复期），同时 `IRR`（2.48% / 2.04%）与 `TWR`（7.02% / 7.05%）的落差精准量化了 2000-03 高点退休的**回报顺序风险**。
4. **质押借款方案（台湾/美国 433）呈现真实杠杆 ROE**：2009 年底部净资产仅剩约 \$22 万、负债约 \$29 万（杠杆 ~2.3x，利率 3%），随后的大牛市让留存净资产实现高杠杆复利（`unitNav` 达 `14.93`，`TWR CAGR = 10.67%`），同时 2002–2009 年间的生活费提取不再被算作市场暴跌，真实最大回撤回归 2002-09 的 64.19%。因此界面与报告中会明确提醒用户：杠杆放大了 TWR 指标，务必结合 `IRR`、`期末余额` 和 `LTV` 综合判断。
5. **现有单测需同步更新处**：
   - `services/__tests__/simulationEngine.test.ts:667`：`initialCapital = 0` + 每月定投（QQQ +1%/月）的测试此前校验 `expect(result.metrics.cagr).toBe(0)`，更新为精确校验年化涨幅 `(1.01^12 - 1) * 100 ≈ 12.6825%`。
   - `services/__tests__/financialReport.test.ts:85-99`：4 语言弹窗文案测试从校验旧“账户净资产口径”说明更新为校验新“单位净值 (TWR) 口径”说明。
   - `services/__tests__/financeMath.test.ts`、`strategies.test.ts`、`strategies_flexible.test.ts`、`financialReport.test.ts` 中手工构造的 `PortfolioState` 字面量补齐 `unitNav` 与 `units` 字段；`services/__tests__/financeMath.test.ts:210-219`（测账户净资产 `0 -> 100 -> 120` 归零保护）显式传入 `basis = 'totalValue'`，并新增 `'unitNav'` 模式的首月破产、休眠期、夏普 `1e-9` 下限与修复期 `1e-12` 容差测试。

---

### 3.6 数据结构与函数接口变更清单

- **`types.ts`**：
  - `PortfolioState` 新增必填字段：`unitNav: number`、`units: number`。
- **`services/accounting.ts`**：
  - 导出常量 `INITIAL_UNIT_NAV = 1`、`NAV_MIN_EQUITY = ACCOUNTING_EPSILON`。
- **`services/financeMath.ts`**：
  - 导出类型 `export type MetricBasis = 'unitNav' | 'totalValue'`。
  - 导出常量 `SHARPE_MIN_STD_DEV = 1e-9`、`RECOVERY_PEAK_REL_TOL = 1e-12`。
  - `calculateMaxDrawdown(history, basis = 'unitNav')`
  - `calculateSharpeRatio(history, annualRiskFreeRate = 0, basis = 'unitNav')`（`stdDevMonthly <= SHARPE_MIN_STD_DEV` 返回 `0`）
  - `calculateMaxRecoveryTime(history, basis = 'unitNav')`（`val >= peak * (1 - RECOVERY_PEAK_REL_TOL)` 视为回到前高并 `peak = Math.max(peak, val)`，两口径通用）
  - `calculateAnnualReturns(history, basis = 'unitNav')`
  - `calculateUlcerIndex(history, basis = 'unitNav')`
  - 新增纯函数：`findFirstActiveNavIndex(history)`、`computeDrawdownSeries(history)`。
  - `basis = 'unitNav'` 模式下严格读取 `state.unitNav`（不做静默回退到 `totalValue`），所有回撤/痛苦/修复/年度回报函数在 `history[0].unitNav === 0` 时统一以 `INITIAL_UNIT_NAV = 1` 为初始基准（无需外部传入 `isFirstMonthBankruptcy` 标记），`calculateSharpeRatio` 按 `prev.totalValue > NAV_MIN_EQUITY && prev.unitNav > 0` 过滤活跃月。
- **`services/simulationEngine.ts`**：
  - 前置加固（任务 0）：LTV 计算结果非有限数（例如 `cashPledgeRatio = 5e-324` 导致除极小抵押品溢出为 `Infinity`）时统一记为 `9999`；`services/invariants.ts` 的 `computeExpectedLtv` 同步保持一致。
  - Phase 1 结束后、Phase 2 之前计算 `preFlowEquity`。
  - Phase 4 计算并写入 `currentState.unitNav` 与 `currentState.units`（严格区分当月生效的规则 6b 带负债归 `0`、规则 6a 无负债冻结与规则 7 现金流前穿仓归 `0`）。
  - 汇总 `metrics` 时统一按 3.4 节口径计算。
- **`services/chartAxis.ts`**：
  - 导出 `getStepDecimalPlaces(step)` 与 `formatUnitNavTick(val, step)`，并同步修正 `getCleanAxisConfig` 刻度舍入位数以保留如 `step = 0.025` 的完整有效小数位。
- **`services/solvencyBanner.ts`**：
  - 新增纯函数 `hasSurvivingNavWipeout(res)`、`getNavWipeoutDate(res)`。

---

## 4. 测试与不变量审计方案

### 4.1 单元测试（`services/__tests__/financeMath.test.ts` & `services/__tests__/simulationEngine.test.ts`）

1. **核心必测 1：纯现金、零利息、每月取款（存活）**：
   - 配置：`initialCapital = 1,000,000`，100% Cash，`cashYieldAnnual = 0`，`contributionAmount = -2,000`，每月取款（存活）。
   - 断言：每一期 `unitNav === 1`，`units === totalValue`，`maxDrawdown === 0`，`painIndex === 0`，`worstYearReturn === 0`，`maxRecoveryMonths === 0`，`sharpeRatio === 0`，`cagr === 0`（TWR），`irr === 0`，`calmarRatio === 0`，同时 `finalBalance === 1,000,000 - 2,000 * (N - 1)` 严格递减。
2. **核心必测 2：无存取款、无借款时，TWR 口径与账户余额口径完全一致**：
   - 配置：`initialCapital > 0`，`contributionAmount = 0`，`leverage.enabled = false`，覆盖 5 种策略和含涨跌波动的行情序列（含 `MARKET_DATA`）。
   - 断言：每期 `unitNav` 与 `totalValue / initialCapital` 在 `1e-9` 相对容差内一致；对 `maxDrawdown`、`sharpeRatio`、`painIndex`、`maxRecoveryMonths`、`calculateAnnualReturns` 分别用 `basis = 'unitNav'` 与 `basis = 'totalValue'` 调用，其中浮点指标（含夏普比率）使用相对容差 **`1e-9 * Math.max(1, Math.abs(expected))`** 比对、`maxRecoveryMonths` 精确相等，且 `|cagr - irr| <= 1e-6 * max(1, |cagr|)`。
3. **4% 利息纯现金（无存取款 / 有定投 / 有取款）与夏普 `1e-9` 下限**：
   - 分别测试 100% Cash、`cashYieldAnnual = 4%` 在无存取款、每月定投 `+2,000`、每月取款 `-2,000`（存活）三种配置下的结果。
   - 断言：三种场景均满足 **`sharpeRatio === 0`**（严禁出现浮点除零天文数字）、`maxDrawdown === 0`、`painIndex === 0`、`maxRecoveryMonths === 0`、`cagr` 与 `irr` 均精确等于 `4%`（容差 `1e-6`）。
4. **修复期 `1e-12` 相对容差边界测试**：
   - 在 `'unitNav'` 和 `'totalValue'` 两种模式下分别测试：`[1.0, 0.5, 1.0 - 5e-13, 1.0]` 在第 2 期即视为修复（`maxRecoveryMonths === 1` 且 `peak` 维持 `1.0` 不被拉低），而 `[1.0, 0.5, 1.0 - 1e-6]` 仍未修复（`maxRecoveryMonths === 2`）。
5. **零初始资金 + 定期定投 & 首次入金就在最后一个月**：
   - `initialCapital = 0`，100% QQQ（每月恒涨 +1%），分别测月度定投与每年 12 月定投：首次入金前 `unitNav` 冻结在 `1` 且不污染夏普样本，首次入金后精确复利，`cagr === (1.01^12 - 1) * 100`，`maxDrawdown === 0`。
   - 首次入金就在最后一个月（例如 `initialCapital = 0`，3 期数据，仅末月定投 `+1,000`）：`firstActiveIndex === N - 1`，断言 **`cagr === 0`**、`sharpeRatio === 0`、`maxDrawdown === 0`、`painIndex === 0`，无 `NaN`/`Infinity`。
6. **质押借款与三种付息模式（`MONTHLY` / `MATURITY` / `CAPITALIZED`）**：
   - 借款当月（零市场涨跌、零利率）：`unitNav` 不因借款提现 $W_t$ 下跌（`unitNav === 1`），`units` 按 $E_t / 1$ 精确缩减。
   - 有利率场景：三种付息模式下，单月贷款利息均同幅拉低 `unitNav`；次月若标的涨跌，杠杆放大倍数精确等于上期末 $A_{t-1} / E_{t-1}$。
7. **边界条件全覆盖（含 `maxLtv > 100` 负债归零）**：
   - **首月破产**（`LTV_EXCEEDED` 与 `NEGATIVE_CASH`）：`unitNav_0 === 0`、`units_0 === 0`，`maxDrawdown === 100`、`painIndex === 100`、`worstYearReturn === -100`、`calmarRatio === -100`、`cagr === -100`、`maxRecoveryMonths === N - 1`，`computeDrawdownSeries` 全为 `-100`，`calculateAnnualReturns` 首年为 `-100`。
   - **中途破产**（3 种破产原因各测一条）：破产当月 `unitNav = 0, units = 0`，破产后所有月维持 `0`，夏普包含破产月 `-1` 且跳过破产后 `0 -> 0`。
   - **无负债取空再入金（规则 6a 休眠复活）**：使用**测试专用的自定义 `strategyFunc`** 构造“先取空至 `0` → 空仓数月 → 重新入金”场景，仅验证 `unitNav` 冻结、空仓月不计入夏普样本与再入金后按冻结净值重建份额复利（不送 `auditSimulationResult`，因审计器按标准定投日历核对）。
   - **`maxLtv > 100` 负债归零（规则 6b，当月生效）**：配置 `maxLtv = 150`，覆盖四类情形：
     - 首月归零：首月借款令 $E_0 \le 10^{-6}$ 且 $L_0 > 0$（存活），断言 **`unitNav_0 === 0`**、`units_0 === 0`，次月标的上涨令 $E_1 > 0$ 后仍保持 `unitNav_1 === 0`，且 `cagr === -100`、`maxDrawdown === 100`、`painIndex === 100`、`worstYearReturn === -100`、`maxRecoveryMonths === N - 1`、`calmarRatio === -1`、`hasSurvivingNavWipeout(res) === true`；
     - 中途当月归零：中途某月 $t$ 借款将净资产压至 $\le 10^{-6}$ 且留存 $L_t > 0$（存活），断言 **当月 $t$ 立即 `unitNav_t === 0`、`units_t === 0`**，后续即便标的上涨令净资产转正仍永久保持 `0`；
     - 最后一个月才归零：前序月份正常存活，直到 $t = N - 1$ 才满足 $E_{N-1} \le 10^{-6}$ 且 $L_{N-1} > 0$（存活），断言末月 `unitNav_{N-1} === 0`、`units_{N-1} === 0`、`maxDrawdown === 100`、`cagr === -100`、`calmarRatio === -1`、`hasSurvivingNavWipeout(res) === true`；
     - 高 `maxLtv` 市场暴跌致 $E_t^{\text{pre}} \le 0$（存活）：当月即归 `0` 并保持吸收态。
   - **极小抵押率 LTV 有限性回归（任务 0）**：配置 `cashPledgeRatio = 5e-324`（`Number.MIN_VALUE`）、`ltvBasis = 'COLLATERAL'`，断言引擎与审计器均将溢出 LTV 记为有限数 `9999`，且 `invariants.property.test.ts` 连续运行 30 次退出码均为 `0`。
   - **救援定投清零（规则 7）**：构造高杠杆暴跌致 $E_t^{\text{pre}} \le 0$、同月大额定投使 `LTV <= maxLtv` 存活，断言 `isBankrupt === false`、`finalBalance > 0`、`hasSurvivingNavWipeout(res) === true`，但该月起 `unitNav === 0`、`units === 0`、`maxDrawdown === 100`、`cagr === -100`、`calmarRatio === -1`。
   - **快慢模式比特级一致**：`recordEvents: false` 与 `true` 下 `unitNav`、`units` 及全部 `metrics` 使用 `Object.is` 严格相等。

### 4.2 不变量审计器扩展（`services/invariants.ts`、`invariants.test.ts`、`invariants.property.test.ts`）

1. **`services/invariants.ts` 新增校验项**（零导入 `accounting.ts` 与 `financeMath.ts`，完全独立实现）：
   - 有限性与非负性列表加入 `unitNav` 和 `units`。
   - 破产当月与破产后吸收态断言 `unitNav === 0` 且 `units === 0`。
   - **独立 TWR 递推核验（`TWR_NAV_MISMATCH`）**：
     - 独立基于 `history[t-1]`、`marketData[t]`、现金利息与贷款利息重算 `expectedPreFlowEquity`、`expectedUnitNav` 与 `expectedUnits`（完整实现规则 6a 无负债冻结、规则 6b 带负债归 `0` 与规则 7 穿仓归 `0`），按 `1e-9` 相对/绝对容差比对。
     - 校验 `state.unitNav > 0` 时 `state.units * state.unitNav` 在 `1e-9` 容差内等于 `state.totalValue`；`state.unitNav === 0` 时 `state.units === 0`。
   - **份额守恒核验（`UNIT_CONSERVATION`）**：
     - 跳过 `state.unitNav === 0`（含破产与穿仓归零）的月份。由于规则 6b 在当月即对 $E_t \le 10^{-6}$ 且 $L_t > 0$ 清零 `unitNav`，所有 `state.unitNav > 0` 的存活月份自然满足 `totalAssets >= totalLiabilities`。
     - 首月 $t = 0$（存活且 `unitNav_0 > 0`）：校验 `units_0 * unitNav_0` 与 `C_0 - W_0` 在单向微尘容差（`isWithinEquityDustTol(..., dustTol)`）内一致。
     - 后续存活月份 $t \ge 1$（`state.unitNav > 0` 且 `prev.unitNav > 0`）：校验 `(units_t - units_{t-1}) * unitNav_t` 与外部净现金流 `C_t - W_t`（若处于无负债极小正余额休眠月 $0 < E_{t-1} \le 10^{-6}$ 则计入极小市值/利息变动）在单向微尘容差 `dustTol` 内一致。
   - **存活方案 7 项 TWR 指标全量独立重算（`METRIC_MISMATCH`）**：
     - 对所有存活方案（`!result.isBankrupt`），审计器完全独立重算 **`cagr`、`maxDrawdown`、`sharpeRatio`、`painIndex`、`maxRecoveryMonths`、`worstYearReturn`、`calmarRatio`**（含 `SHARPE_MIN_STD_DEV = 1e-9` 与 `RECOVERY_PEAK_REL_TOL = 1e-12`），浮点指标用 `1e-9` 容差比对、`maxRecoveryMonths` 用整数精确相等比对，偏差立即报出 `METRIC_MISMATCH`。
   - `assertBitIdenticalFastMode` 新增 `unitNav` 与 `units` 的 `Object.is` 比对。
2. **反向篡改测试（`services/__tests__/invariants.test.ts`）**：
   - 分别篡改 `state.unitNav`、`state.units`（触发 `TWR_NAV_MISMATCH` 与 `UNIT_CONSERVATION`）、注入 `NaN` / 负值、篡改破产月 `unitNav`/`units` 为非零。
   - **逐项篡改存活方案的 7 项指标**（`cagr`、`maxDrawdown`、`sharpeRatio`、`painIndex`、`maxRecoveryMonths`、`worstYearReturn`、`calmarRatio` 各写一条篡改断言），确认全部报出 `METRIC_MISMATCH`。
3. **属性测试（`services/__tests__/invariants.property.test.ts`）**：
   - 覆盖 5 种策略 × 随机行情 × 随机正负定投 × 随机杠杆与三种付息模式的 `fast-check` 模糊测试，全部通过新的 `TWR_NAV_MISMATCH`、`UNIT_CONSERVATION` 与 `METRIC_MISMATCH` 审计。
   - 新增属性：任意无外部现金流（$C_t = 0, W_t = 0, C_0 > 0$）的存活随机组合，TWR 指标与 Account Equity 指标全量一致。

### 4.3 UI、报告单测与 E2E 测试

- `services/__tests__/solvencyBanner.test.ts`：覆盖 `hasSurvivingNavWipeout`、`getNavWipeoutDate`、所有新增 4 语言文案键（中性穿仓提示 `statusNavWipedOut`、质押杠杆提示、CAGR 口径变更说明、更新后的 `bankruptcyDescNegativeShares`），并确认旧 `bankruptcyDesc` 键已移除且不存在 `recovered` 命名。
- `services/__tests__/reportService.test.ts`：验证新 PDF 表头、存活穿仓状态（`Equity wiped out (Unit NAV = 0)`）与警示行、杠杆提醒、增长图标题随 `growthMode`（`'equity'` / `'nav'`）切换，以及末页 `AI Analysis Data` 保持顶层数组并包含 `metricBasis`、`navWipeout`、`navWipeoutDate`。
- 全量 Playwright E2E（`docker compose -f docker-compose.e2e.yml up --build --abort-on-container-exit --exit-code-from e2e e2e`，任务 5 与任务 6 均须跑通），并补充 E2E 用例验证：
  - `#portfolio-growth-chart` 切换至 `单位净值 (TWR)` 后 Y 轴刻度与 tooltip 均不带 `$`（切回账户净资产后恢复 `$`）；
  - 页面内 CAGR 口径变更说明可见。

---

## 5. 顺带文案清理（i18n 与测试）

在本次修改 `services/i18n.tsx` 时一并完成以下清理：

1. **更新 `bankruptcyDescNegativeShares`**（四语言统一表达“某项持仓不足以支付取款”）：
   - `en`: `'The following strategies had insufficient holdings in an asset to cover withdrawals and were liquidated:'`
   - `fr`: `'Les stratégies suivantes disposaient de positions insuffisantes sur un actif pour couvrir les retraits et ont été liquidées :'`
   - `zh-CN`: `'以下策略某项持仓不足以支付取款并已被清算：'`
   - `zh-TW`: `'以下策略某項持倉不足以支付提款並已被清算：'`
2. **删除不再使用的 `bankruptcyDesc` 键**：
   - 从 `services/i18n.tsx` 的 `en`、`fr`、`zh-CN`、`zh-TW` 四个字典中移除 `bankruptcyDesc`。
   - 从 `services/__tests__/solvencyBanner.test.ts`（第 83–86 行）移除对 `dict.bankruptcyDesc` 的遗留断言。

---

## 6. 留给实施阶段自行决定的细节

以下视觉排版与代码组织细节不影响数学口径或接口契约，留给实施阶段合理处理：

- `#portfolio-growth-chart` 模式切换按钮的具体 Tailwind 样式与响应式换行。
- `PerformanceTable.tsx` 表头口径图例和杠杆提示条的具体配色细节。
- `FinancialReportModal.tsx` 中 `unitNav` 在半年度卡片顶部栏的具体排布位置。
- `MathModelModal.tsx` 7 张卡片在桌面双栏网格中的视觉间距。
