# TWR（单位净值）绩效核算体系设计文档

- **日期**：2026-12-22
- **分支**：`feat/twr-unit-nav`（基于 `main` 提交 `10e42aa`）
- **状态**：待审阅（仅设计文档，尚未修改业务代码）
- **前置背景**：Phase 1（PR #35）已完成回测引擎账目、估值口径（Close 记账 / 有效 Low 验 LTV）、`N - 1` 计息期、贴现规模 IRR 求解器与不变量审计器加固；PR #36 已补全破产原因横幅与审计器 Beta/微尘校验。当前遗留口径问题为：回撤、夏普比率、痛苦指数、年度回报、修复期和 CAGR 仍按账户净资产 `totalValue` 计算，定投、取款和质押借款会被混入投资涨跌。

---

## 1. 目标、非目标与核心约束

### 目标

1. 为每个月度状态引入基金份额法（Fund-Unit Method）的 **时间加权单位净值 `unitNav`** 与 **份额数 `units`**，剥离外部资金进出对投资表现指标的污染。
2. 保持回测引擎的核心账目逻辑、策略逻辑、偿付能力判定、LTV/Beta 计算和 IRR 现金流口径完全不变。
3. 在界面、图表、性能对比表、数学模型弹窗与 PDF 报告中，清楚区分 **单位净值（TWR，衡量策略本身表现）** 与 **账户余额 / 资金加权（Account Equity / IRR，衡量投资者口袋里的真实资金变化）** 两种口径。
4. 在 `services/invariants.ts` 中新增独立 TWR 重算审计与反向篡改测试，并用属性测试和确定性回归测试验证所有边界条件。
5. 顺手完成多语言文案清理：更新 4 种语言的 `bankruptcyDescNegativeShares`，删除不再使用的 `bankruptcyDesc` 键及旧断言。

### 非目标

- 不改动任何策略买卖规则（`services/strategies.ts`）、不改动破产判定条件（`LTV_EXCEEDED` / `NEGATIVE_CASH` / `NEGATIVE_SHARES`）、不改动 `investorCashFlows` 与 IRR 求解器。
- 不在本阶段引入蒙特卡洛模拟或 Block Bootstrap（排在 TWR 落地之后）。
- 不为 `calculateMaxDrawdown` 添加 `[0, 100]` 截断（沿用既有决议，避免掩盖异常数据）。

### 架构约束

- `services/invariants.ts` 保持零导入 `services/accounting.ts`，所有 TWR 校验逻辑在审计器内独立重算。
- 严格模式 TypeScript（禁止 `any`），全量构建、单测、Lint、E2E 均在 Docker 容器中执行。
- 维持 `recordEvents: false` 快模式与全量模式的比特级一致（`unitNav`、`units` 及所有 metrics 均须严格一致）。

---

## 2. 方案对比与选型

在时间加权收益率（TWR）的工程实现上，对比了三种常见方案：

| 方案                                | 做法                                                                                                                                                                                                                                      | 优点                                                                                                                                                                      | 缺点                                                                                                                                                          |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **A. 期末现金流精确份额法（推荐）** | 在引擎每月 Phase 1（计息/付息）之后、Phase 2（策略执行与外部资金进出）之前直接读取净资产 $E_t^{\text{pre}}$，逐月累乘 $\text{unitNav}_t = \text{unitNav}_{t-1} \cdot (E_t^{\text{pre}} / E_{t-1})$，并记录 `units = totalValue / unitNav` | 与引擎期末收盘价交易时序 100% 对齐；避免 $E_t - F_t$ 相减导致的大额现金流精度抵消；不受 Phase 2b 微尘归零和 Phase 4 `Math.max(0, ...)` 截断污染；符合 GIPS 期末现金流规范 | 需在 `simulationEngine.ts` Phase 1 与 Phase 2 之间捕捉一次 $E_t^{\text{pre}}$                                                                                 |
| B. 事后用 $E_t - F_t$ 反推          | 仅读取最终 `history[t].totalValue`，减去外部现金流 $F_t$ 后算当月收益                                                                                                                                                                     | 无需在循环中间读取状态                                                                                                                                                    | 大额取款/定投时 $(E_t - F_t)$ 易出现浮点大数相消；无法区分 Phase 4 `Math.max(0, ...)` 截断前真实的负净资产 $E_t^{\text{pre}} \le 0$（会误判救援定投清零场景） |
| C. Modified Dietz 近似法            | 假设外部现金流在月中发生，用 $E_{t-1} + 0.5 F_t$ 做分母                                                                                                                                                                                   | 常见于缺乏交易日估值的月报                                                                                                                                                | 与本引擎实际执行规则冲突（引擎在月底收盘价执行定投/取款/借款，当月新存入的钱并未享受当月涨跌和利息），会导致无涨跌纯现金账户产生虚假偏差                      |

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

**常量定义**（放在 `services/accounting.ts`）：

- `INITIAL_UNIT_NAV = 1`（单位净值基准为 `1.0000`）
- `NAV_MIN_EQUITY = ACCOUNTING_EPSILON`（即 `1e-6`，与引擎现有一致）

**正常存活月份（$t \ge 1$，且 $E_{t-1} > \text{NAV\_MIN\_EQUITY}$、$\text{unitNav}_{t-1} > 0$、$E_t^{\text{pre}} > 0$）的递推公式**：

$$r_t = \frac{E_t^{\text{pre}} - E_{t-1}}{E_{t-1}} = \frac{E_t^{\text{pre}}}{E_{t-1}} - 1$$

$$\text{unitNav}_t = \text{unitNav}_{t-1} \times (1 + r_t) = \text{unitNav}_{t-1} \times \frac{E_t^{\text{pre}}}{E_{t-1}}$$

$$\text{units}_t = \frac{E_t}{\text{unitNav}_t}$$

其中 $E_t = \text{totalValue}_t = \max(0,\; \text{totalAssetsClose}_t - \text{totalLiability}_t)$。

**份额守恒恒等式**：

- 外部现金流 $F_t = C_t - W_t$ 在期末按 $\text{unitNav}_t$ 申购/赎回份额 $\Delta \text{units}_t = F_t / \text{unitNav}_t$：
  $$\text{units}_{t-1} + \frac{F_t}{\text{unitNav}_t} = \frac{E_{t-1}}{\text{unitNav}_{t-1}} + \frac{F_t}{\text{unitNav}_t} = \frac{E_t^{\text{pre}} + F_t}{\text{unitNav}_t} = \frac{E_t}{\text{unitNav}_t} = \text{units}_t$$
- 引擎直接采用 `units_t = totalValue / unitNav_t` 计算份额，既与份额加减完全等价，又能消除多期累加舍入漂移，并让 `units_t * unitNav_t === totalValue_t` 在所有 `unitNav_t > 0` 的月份精确成立。

---

### 3.3 边界条件处理规则

| 场景                                                   | 触发条件                                                                                                                                                                                            | `unitNav_t`                                         | `units_t`                                                          | 对风险/收益指标的影响                                                                                                                                                                                                                                            |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- | ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **1. 首月正常存活**                                    | $t = 0$，未破产，$E_0 > \text{NAV\_MIN\_EQUITY}$（含首月即借款 $W_0 > 0$ 但 $E_0 > 10^{-6}$）                                                                                                       | `1`                                                 | `E_0`                                                              | 建仓基准日，尚无持有期收益                                                                                                                                                                                                                                       |
| **2. 首月零资金 / 空仓存活**                           | $t = 0$，未破产，$E_0 \le \text{NAV\_MIN\_EQUITY}$（如 `initialCapital = 0` 待后续定投，或 $C_0 = W_0$）                                                                                            | `1`                                                 | `E_0`（通常为 `0`）                                                | 处于未入金休眠态，不计入有效建仓起点                                                                                                                                                                                                                             |
| **3. 首月即破产**                                      | $t = 0$ 触发 `LTV_EXCEEDED` / `NEGATIVE_CASH` / `NEGATIVE_SHARES`                                                                                                                                   | `0`（后续所有月份保持 `0`）                         | `0`                                                                | `cagr = -100`，`irr = -100`，`maxDrawdown = 100`，`calmarRatio = -100`，`painIndex = 100`，`worstYearReturn = -100`，`sharpeRatio = 0`，`maxRecoveryMonths = elapsedMonths`（即 `N - 1`，单月为 `0`）；首年年度回报柱状图与历史回撤曲线分别显示 `-100%`          |
| **4. 中途破产当月 ($t = t^* \ge 1$)**                  | 触发任一破产原因（`LTV_EXCEEDED` / `NEGATIVE_CASH` / `NEGATIVE_SHARES`）                                                                                                                            | `0`                                                 | `0`                                                                | 若 $E_{t^*-1} > 10^{-6}$ 且 $\text{unitNav}_{t^*-1} > 0$，当月 TWR 收益率为 `-1`（`-100%`），计入夏普样本；当年年度回报与回撤均落至 `-100%`；`cagr = -100`，`maxDrawdown = 100`，`calmarRatio = -100`                                                            |
| **5. 破产之后 ($t > t^*$)**                            | `isBankrupt === true`                                                                                                                                                                               | `0`（吸收态）                                       | `0`                                                                | 跳过夏普月度收益样本（避免把 `0 -> 0` 当成 `0%` 低波动收益）；痛苦指数与修复期继续按 `-100%` 水下状态累计；破产后完整自然年年度回报记为 `0%`（沿用现有 `start <= 0 -> 0` 规则）                                                                                  |
| **6. 存活但上期末净资产接近 0（空仓 / 休眠期）**       | $t \ge 1$，未破产，$\text{unitNav}_{t-1} > 0$ 且 $E_{t-1} \le \text{NAV\_MIN\_EQUITY}$                                                                                                              | **冻结**：$\text{unitNav}_t = \text{unitNav}_{t-1}$ | `E_t / unitNav_t`（若当月重新入金 $E_t > 0$ 则按冻结净值重建份额） | 当月无风险资金在场，**跳过夏普月度收益样本**，避免除零、无穷大或插入虚假 `0%` 收益；若此前从未入金（如 `initialCapital = 0` 直到第 12 个月定投），`firstActiveIndex` 指向首次 $E_t > 10^{-6}$ 的月份，前期空仓月不稀释 `painIndex` 也不拉长 `cagr` 年化分母      |
| **7. 存活但现金流前净资产归零/转负（“救援定投”清零）** | $t \ge 1$，未破产，$E_{t-1} > \text{NAV\_MIN\_EQUITY}$、$\text{unitNav}_{t-1} > 0$，但 $E_t^{\text{pre}} \le 0$（例如高杠杆暴跌致原有权益穿仓，但同月大额定投 $C_t$ 救活账户通过 Phase 3 LTV 检查） | `0`（**吸收态清零**，后续月份维持 `0`）             | `0`                                                                | 原有 1 份单位净值在定投到达前已发生 100% 亏损（$r_t = -1$）。在 TWR 视角下真实反映该次权益清零：`maxDrawdown = 100%`，`cagr = -100%`，`worstYearReturn = -100%`；而在账户与 MWR 视角下，`finalBalance` 与 `irr` 依然准确反映救援资金入场后的真实余额与投资者回报 |
| **8. 极端数值下溢 / 溢出保护**                         | 正常递推中 `nextNav <= 0` 或 `!Number.isFinite(nextNav)` 或 `!Number.isFinite(units)`                                                                                                               | `0`                                                 | `0`                                                                | 防止 IEEE 754 极小下溢或除以极小净值导致 `Infinity` / `NaN`                                                                                                                                                                                                      |
| **9. 全程从未入金且未破产**                            | `initialCapital = 0` 且全程 `contributionAmount = 0`                                                                                                                                                | 全程 `1`                                            | 全程 `0`                                                           | `firstActiveIndex = -1`，所有收益与风险指标安全返回 `0`（无 `NaN`）                                                                                                                                                                                              |

**`firstActiveIndex` 统一判定规则**（纯函数 `findFirstActiveNavIndex(history)`）：

- 返回第一个满足 `state.totalValue > NAV_MIN_EQUITY || state.unitNav === 0` 的索引；若不存在则返回 `-1`。
- 常规场景（`initialCapital > 0`）下 `firstActiveIndex === 0`，与全历史窗口完全一致；仅在 `initialCapital = 0` 延迟定投时把统计起点准确对准首次实际入金月份。

---

### 3.4 绩效指标口径切分表

`SimulationResult.metrics` 保留现有 11 个字段，各指标的口径归属明确如下：

| 指标字段                           | 展示名（示例）          | 新口径                                      | 计算规则                                                                                                                                                                                                                                                                                                 | 理由                                                                                                                                                                                                                                                                 |
| ---------------------------------- | ----------------------- | ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `maxDrawdown`                      | 最大回撤                | **单位净值 (TWR)**                          | 基于 `unitNav` 峰谷回撤（破产为 `100`）；不加 `[0, 100]` 截断                                                                                                                                                                                                                                            | 彻底消除取款造成的虚假回撤，以及定投对真实大跌的掩盖                                                                                                                                                                                                                 |
| `sharpeRatio`                      | 夏普比率                | **单位净值 (TWR)**                          | 仅取活跃月（`prev.totalValue > 1e-6 && prev.unitNav > 0`）的月度 TWR 收益率 $r_t$，沿用 `(avg*12 - cashYieldAnnual/100) / (std*sqrt(12))`（样本 `< 2` 或 `std <= 0` 返回 `0`）                                                                                                                           | 衡量策略单位波动的超额收益，避免每月存/取款扭曲均值与标准差                                                                                                                                                                                                          |
| `painIndex`                        | 痛苦指数 (Ulcer)        | **单位净值 (TWR)**                          | 基于 `history[firstActiveIndex..N-1]` 的 `unitNav` 回撤均方根；初始峰值取 `firstActiveIndex > 0 ? history[firstActiveIndex-1].unitNav : 1`                                                                                                                                                               | 衡量策略真实水下深度与持续痛苦，纯现金月取款为 `0`                                                                                                                                                                                                                   |
| `maxRecoveryMonths`                | 最大回撤修复期          | **单位净值 (TWR)**                          | 基于 `unitNav` 跌破前高后的最长未创新高月数；若 `history[0].unitNav === 0`（首月破产），直接返回 `Math.max(0, history.length - 1)`（即 `elapsedMonths`）                                                                                                                                                 | 反映策略自身走出回撤所需时间，避免定投“填坑”虚减修复期、或取款导致永不修复                                                                                                                                                                                           |
| `worstYearReturn` 及年度回报柱状图 | 最差年度回报 / 年度回报 | **单位净值 (TWR)**                          | 基于 `unitNav` 的自然年涨跌幅（`calculateAnnualReturns`）；`unitNav` 模式下 `index === 0 && state.unitNav === 0`（首月破产）以 `INITIAL_UNIT_NAV = 1` 为期初基准，自然产出首年 `-100%`，后续破产年因 `prevVal === 0` 返回 `0%`；`ResultsDashboard.tsx` 改直接调用 `calculateAnnualReturns`，消除重复实现 | 真实反映策略在每个自然年的投资盈亏，并让卡片指标与柱状图保持单一真相源                                                                                                                                                                                               |
| **`cagr`**（需确认口径 A）         | **年化回报 (TWR)**      | **单位净值 (TWR)（推荐）**                  | 破产为 `-100`；否则从 `firstActiveIndex` 到 `N - 1`，按 `activeYears = (N - 1 - firstActiveIndex) / 12` 计算 `(unitNav_end / unitNav_start)^(1/activeYears) - 1`                                                                                                                                         | 现行 `(finalBalance / initialCapital)^(1/n) - 1` 在有定投时会把追加本金算成收益、在有取款时会把生活费算成亏损、在 `initialCapital = 0` 时恒返回 `0`。改为 TWR CAGR 后，表格中 `CAGR (TWR)` 与 `IRR (MWR)` 构成行业标准双视角；无现金流时 `CAGR === IRR` 依然精确成立 |
| **`calmarRatio`**（需确认口径 B）  | **卡玛比率**            | **TWR / TWR（推荐：`cagr / maxDrawdown`）** | 破产为 `-100`；`maxDrawdown > 0` 时取 `cagr / maxDrawdown`（均为 TWR 口径），否则 `0`                                                                                                                                                                                                                    | 分子分母同处 TWR 口径，避免将资金时点敏感的 `IRR` 除以时点无关的 `MaxDD(TWR)`；同时可避免救援定投清零时分子正、分母 `100%` 却得出正卡玛的悖论。无现金流时与 `IRR / MaxDD` 完全一致                                                                                   |
| `irr`                              | 内部收益率 (IRR / MWR)  | **账户外部现金流（MWR）**                   | 保持不变（`calculateIRRFromCashFlows(investorCashFlows)`，破产为 `-100`）                                                                                                                                                                                                                                | 衡量投资者真实口袋里的资金加权年化回报，直接捕捉回报顺序风险（Sequence-of-Returns Risk）                                                                                                                                                                             |
| `finalBalance`                     | 期末余额                | **账户净资产 ($)**                          | 保持不变（`finalState.totalValue`）                                                                                                                                                                                                                                                                      | 投资者账户最终拥有的真实美元净值                                                                                                                                                                                                                                     |
| `realFinalBalance`                 | 真实购买力              | **账户净资产 ($)**                          | 保持不变（`calculateRealValue(finalBalance, inflationRate, years)`）                                                                                                                                                                                                                                     | 剔除通胀后的真实账户购买力                                                                                                                                                                                                                                           |
| `inflationRate`                    | 通胀率                  | **配置元数据 (%)**                          | 保持不变                                                                                                                                                                                                                                                                                                 | 展示参数                                                                                                                                                                                                                                                             |

> **两处口径备选说明（审阅时请确认）**：
>
> - **确认点 A（`cagr`）**：推荐切换为 **单位净值年化回报 `CAGR (TWR)`**。若希望保留原 `(finalBalance / initialCapital)^(1/n) - 1` 的账户余额增长倍数口径，则需新增单独字段或在界面隐藏/弱化原 `cagr`；但原公式在存在定投/取款时在金融学上缺乏解释力，因此推荐直接统一为 TWR CAGR。
> - **确认点 B（`calmarRatio`）**：在 `cagr` 切为 TWR 的前提下，推荐改为 **`TWR CAGR / MaxDD(TWR)`**（分子分母口径一致）。如果仍偏好衡量“投资者实际资金回报 / 策略最大回撤”，备选方案是保留 **`IRR / MaxDD(TWR)`**。

---

### 3.5 界面、PDF 报告区分方案与历史基准变化

#### A. 界面与报告口径区分方案

1. **指标卡片与分区说明（`components/ResultsDashboard.tsx`）**：
   - 利用现有的 `SectionHeading` `note` 能力：
     - `风险与回撤视角` & `风险收益比视角` 分区补充简短副标题，说明指标均按 **单位净值（TWR）** 计算，已剥离定投、取款与质押借款本金影响。
     - `历史收益参考` / `绝对收益视角` 卡片区明确标注：`最终余额` 与 `IRR` 为**账户资金口径**，`CAGR (TWR)` 为**单位净值口径**（卡片标题保留 `CAGR` 关键字以兼容 `e2e/calculation.spec.ts`）。
2. **绩效对比表（`components/PerformanceTable.tsx`）**：
   - 调整列分组与现有垂直分割线（`border-l`），将 **TWR 策略表现列** 与 **账户资金/MWR 列** 清晰分隔：
     - 左侧基础列：`策略`、`存活状态`
     - 中间 TWR 策略列：`最大回撤`、`修复期`、`痛苦指数`、`最差年份`、`卡玛比率`、`夏普比率`、`年化 (TWR)`
     - 右侧账户/资金流列（左边界 `border-l` 分隔）：`内部收益率 (IRR)`、`期末余额 ($)`
   - 在表头区（`perfComparison` 旁或表头下方一行紧凑图例）展示口径提示，说明分割线左侧为**单位净值 (TWR)**、右侧为**账户资金流 (MWR / $)**。
3. **图表区（`components/ResultsDashboard.tsx`）**：
   - **历史回撤图（`#drawdown-chart`）**：数据源与 Y 轴刻度统一改为调用 `services/financeMath.ts` 的纯函数 `computeDrawdownSeries(history)`（基于 `unitNav`；若 `history[0].unitNav === 0` 则以 `INITIAL_UNIT_NAV = 1` 为初始峰值，首月破产曲线自动落在 `-100%`），标题/副标题标注为 **单位净值 (TWR)** 口径。
   - **年度回报柱状图**：删去组件内联的 `totalValue` 重算逻辑，改直接调用 `calculateAnnualReturns(res.history)`（基于 `unitNav`），标题/副标题标注 **单位净值 (TWR)** 口径。
   - **资产增长趋势图（`#portfolio-growth-chart`）**：
     - **默认视图保持账户净资产（`$`，`totalValue`）**，完全兼容现有 `e2e/chart_values.spec.ts`（`$` 提示校验）、`e2e/chart_axis.spec.ts`（`$0..$35M` 刻度校验）、`e2e/huge_value_axis.spec.ts` 与 PDF 截图逻辑。
     - 在卡片顶部已有标题/工具栏 `div` 内新增轻量化切换按钮：**`账户净资产 ($)` / `单位净值 (TWR)`**（严禁在图表容器之后新增 `div`，保持 `#portfolio-growth-chart > div:last-child` 为动态高度容器以兼容 `e2e/dynamic_height.spec.ts`）。切换至 `单位净值 (TWR)` 时，折线绘制 `h.unitNav`（基准 `1.00`，悬停提示使用 `number` 格式，并支持同样的拖拽缩放与干净 Y 轴刻度），方便用户直观对照“余额下降 vs 净值走平”。
   - **LTV 追踪图、Beta 敞口图、现金仓位分析图**：均保持 **账户资产负债表** 口径（本就反映真实负债率、净资产杠杆与现金缓冲）。
4. **详细财务报告弹窗（`components/FinancialReportModal.tsx`）**：
   - 资产负债表与月度流水账保持 **账户实盘账目（$）** 不变。
   - 在半年度资产负债表卡片顶部 `LTV %` 旁顺手展示当期 `单位净值`（`state.unitNav.toFixed(4)`），便于单策略审计时核对。
5. **数学模型弹窗（`components/MathModelModal.tsx` & `services/i18n.tsx`）**：
   - 顶部新增 **单位净值 (TWR)** 说明卡片，写明外部现金流定义（$F_t = C_t - W_t$）、现金流前净资产 $E_t^{\text{pre}}$ 与月度递推公式。
   - 更新 4 种语言（`en`、`fr`、`zh-CN`、`zh-TW`）的 `math_cagr_*`、`math_dd_*`、`math_sharpe_*`、`math_calmar_*`、`math_pain_*` 文案：将 Phase 1 留下的“当前按账户净资产计算，包含定投及取款影响”说明升级为“基于单位净值 (TWR) 计算，已剥离定投、取款及质押借款本金影响”，并同步更新 `services/__tests__/financialReport.test.ts` 的 4 语言断言。
6. **PDF 报告（`services/reportService.ts`）**：
   - 在 `Performance Metrics` 表格上方新增一行口径注释（区分 TWR 指标与 Account/MWR 指标），更新表头为 `CAGR (TWR)`、`IRR (MWR)`、`Max DD (TWR)`、`Sharpe (TWR)`、`Calmar (TWR)`、`Pain (TWR)`，并在图表标题中明确区分 `Portfolio Growth (Account Net Equity)` 与 `Historical Drawdown (Unit NAV · TWR)`。
   - 在 PDF 末页 `AI Analysis Data` JSON 中，**保持现有顶层数组 `AIDataItem[]` 结构不变**，在每个 `AIDataItem` 对象上新增 `metricBasis` 映射字段（按指标键标注 `'TWR_UNIT_NAV'` / `'MWR_CASH_FLOW'` / `'ACCOUNT_EQUITY'`；若审阅确认点 B 选用 `IRR / MaxDD(TWR)` 备选口径，则 `calmarRatio` 标注为 `'MWR_OVER_TWR'` 且表头写 `Calmar (IRR/TWR)`），既不破坏原有数组格式，又方便下游程序准确解析。

#### B. 历史基准与现有测试实证变化

以下数据在 Docker 容器内直接基于全量历史行情 `MARKET_DATA`（2000-01 至 2026-11）跑出，展示口径切换前（Account Equity）与切换后（TWR Unit NAV）的精确数值变化：

| 场景                             | 存活 | 期末余额（不变） | IRR（不变） |      CAGR 旧 → TWR |      MaxDD 旧 → TWR |      Sharpe 旧 → TWR |     Pain 旧 → TWR |       最差年 旧 → TWR |  修复月 旧 → TWR | Calmar 旧 → TWR（若用 IRR/TWR） |
| -------------------------------- | ---- | ---------------: | ----------: | -----------------: | ------------------: | -------------------: | ----------------: | --------------------: | ---------------: | ------------------------------: |
| 默认 `Conservative` (+5k/月)     | 存活 |     \$21,508,886 |      10.33% | 12.19% → **6.86%** | 71.10% → **79.53%** |      0.54 → **0.32** | 25.56 → **44.19** | -48.61% → **-51.73%** |     89 → **197** |          0.15 → **0.09** (0.13) |
| 默认 `Aggressive` (+5k/月)       | 存活 |     \$24,849,548 |      11.00% | 12.80% → **6.50%** | 80.10% → **87.46%** |      0.51 → **0.30** | 30.47 → **52.30** | -59.11% → **-61.91%** |     89 → **204** |          0.14 → **0.07** (0.13) |
| `id=2` 台湾433 借 2.5%/年        | 存活 |      \$4,463,063 |       7.29% | 5.77% → **10.67%** | 77.27% → **64.19%** |      0.21 → **0.42** | 46.22 → **31.06** | -40.44% → **-40.44%** |    213 → **156** |          0.09 → **0.17** (0.11) |
| `3n492d5zo` 美国433 借 1.9%/年   | 存活 |      \$4,128,217 |       6.63% |  5.46% → **9.02%** | 74.38% → **63.61%** |      0.20 → **0.35** | 45.27 → **33.23** | -43.27% → **-42.83%** |    213 → **164** |          0.09 → **0.14** (0.10) |
| `oklrsz25f` 台湾433 借 2.6%/年   | 存活 |      \$4,421,349 |       7.32% | 5.73% → **10.97%** | 78.43% → **64.35%** |      0.21 → **0.43** | 47.05 → **31.09** | -40.59% → **-40.49%** |    213 → **155** |          0.09 → **0.17** (0.11) |
| `tw433_27000_fail` / `6qrqgep01` | 破产 |              \$0 |       -100% |  -100% → **-100%** |     100% → **100%** | 仅按破产前活跃月变化 |    保持高水下痛苦 |     -100% → **-100%** | 保持破产后未修复 |                 -100 → **-100** |
| `hmky3xsko` 80/20 月取 \$2,250   | 存活 |        \$908,512 |       2.48% | -0.36% → **7.02%** | 80.96% → **71.16%** |     -0.12 → **0.27** | 59.45 → **32.68** | -41.78% → **-37.29%** |    313 → **163** |          0.03 → **0.10** (0.03) |
| `j6nutxp60` 80/20 月取 \$2,333   | 存活 |        \$725,000 |       2.04% | -1.20% → **7.05%** | 81.70% → **71.18%** |     -0.17 → **0.28** | 62.73 → **32.70** | -42.32% → **-37.30%** |    320 → **163** |          0.02 → **0.10** (0.03) |
| 纯现金 0% 利息 月取 \$2,000      | 存活 |        \$360,000 |       0.00% | -3.76% → **0.00%** |  64.00% → **0.00%** |    -11.56 → **0.00** |  36.98 → **0.00** |    -5.91% → **0.00%** |      320 → **0** |          0.00 → **0.00** (0.00) |

**关键现象解读**：

1. **`solvency_scenarios.test.ts` 全部 7 条历史基准断言不受破坏**：这些基准只校验 `isBankrupt`、`bankruptcyDate` 和 `finalBalance`，均保持账户余额与 LTV 口径，数值一分不变。
2. **默认定投方案（`Conservative` / `Aggressive`）不再被定投“美化”**：以前每月 \$5,000 定投掩盖了 2000 泡沫破裂后的真实 80%+ 跌幅，把恢复期从 197–204 个月“填坑”缩成了 89 个月，还把追加本金算进 CAGR（12.19% 虚高）；切换后 `TWR CAGR`（6.86%）与 `IRR`（10.33%）的差异清晰呈现了“定投抄底”的贡献。
3. **80/20 取款方案（`hmky3xsko` / `j6nutxp60`）消除虚假负夏普**：两套几乎相同的策略，TWR 指标高度一致（~7.0% CAGR、71.2% MaxDD、0.27–0.28 Sharpe、163 月修复期），同时 `IRR`（2.48% / 2.04%）与 `TWR`（7.02% / 7.05%）的巨大落差精准量化了 2000 年高点退休的**回报顺序风险**。
4. **质押借款方案（台湾/美国 433）呈现真实杠杆 ROE**：2009 年底部净资产仅剩约 \$22 万、负债约 \$29 万（杠杆 ~2.3x，利率 3%），随后的美股大牛市让留存净资产实现高杠杆复利（`unitNav` 达 `14.93`，`TWR CAGR = 10.67%`），同时 2002–2009 年间的生活费提取不再被算作市场暴跌，真实最大回撤回归 2002-09 的 64.19%。
5. **现有单测需同步更新处**：
   - `services/__tests__/simulationEngine.test.ts:667`：`initialCapital = 0` + 每月定投（QQQ +1%/月）的测试此前校验 `expect(result.metrics.cagr).toBe(0)`；若采用推荐口径 A（`cagr` 切为 TWR），此处应更新为精确校验年化涨幅 `(1.01^12 - 1) * 100 ≈ 12.6825%`。
   - `services/__tests__/financialReport.test.ts:85-99`：4 语言弹窗文案测试从校验旧“账户净资产口径”说明更新为校验新“单位净值 (TWR) 口径”说明。
   - `services/__tests__/financeMath.test.ts`、`strategies.test.ts`、`strategies_flexible.test.ts`、`financialReport.test.ts` 中手工构造的 `PortfolioState` 字面量补齐 `unitNav` 与 `units` 字段；`services/__tests__/financeMath.test.ts:210-219`（测账户净资产 `0 -> 100 -> 120` 归零保护）显式传入 `basis = 'totalValue'`，并新增 `'unitNav'` 模式的首月破产与休眠期测试。

---

### 3.6 数据结构与函数接口变更清单

- **`types.ts`**：
  - `PortfolioState` 新增必填字段：`unitNav: number`、`units: number`。
- **`services/accounting.ts`**：
  - 导出常量 `INITIAL_UNIT_NAV = 1`、`NAV_MIN_EQUITY = ACCOUNTING_EPSILON`。
- **`services/financeMath.ts`**：
  - 导出类型 `export type MetricBasis = 'unitNav' | 'totalValue'`。
  - `calculateMaxDrawdown(history, basis = 'unitNav')`
  - `calculateSharpeRatio(history, annualRiskFreeRate = 0, basis = 'unitNav')`
  - `calculateMaxRecoveryTime(history, basis = 'unitNav')`
  - `calculateAnnualReturns(history, basis = 'unitNav')`
  - `calculateUlcerIndex(history, basis = 'unitNav')`
  - 新增纯函数：`findFirstActiveNavIndex(history)`、`computeDrawdownSeries(history)`（供 `ResultsDashboard.tsx` 与单测复用，消除图表内联重复计算）。
  - 注意：`basis = 'unitNav'` 模式下严格读取 `state.unitNav`（不做静默回退到 `totalValue`），所有回撤/痛苦/修复/年度回报函数在 `history[0].unitNav === 0` 时统一以 `INITIAL_UNIT_NAV = 1` 为初始基准（无需外部传入 `isFirstMonthBankruptcy` 标记），且 `calculateSharpeRatio` 按 `prev.totalValue > NAV_MIN_EQUITY && prev.unitNav > 0` 过滤活跃月。
- **`services/simulationEngine.ts`**：
  - Phase 1 结束后、Phase 2 之前计算 `preFlowEquity`。
  - Phase 4 计算并写入 `currentState.unitNav` 与 `currentState.units`。
  - 汇总 `metrics` 时统一按 3.4 节口径计算。

---

## 4. 测试与不变量审计方案

### 4.1 单元测试（`services/__tests__/financeMath.test.ts` & `services/__tests__/simulationEngine.test.ts`）

1. **核心必测 1：纯现金、零利息、每月取款（存活）**：
   - 配置：`initialCapital = 1,000,000`，100% Cash，`cashYieldAnnual = 0`，`contributionAmount = -2,000`，每月取款，运行全量或 60 期数据（确保不破产）。
   - 断言：每一期 `unitNav === 1`，`units === totalValue`，`maxDrawdown === 0`，`painIndex === 0`，`worstYearReturn === 0`，`maxRecoveryMonths === 0`，`sharpeRatio === 0`，`cagr === 0`（TWR），`irr === 0`，同时 `finalBalance === 1,000,000 - 2,000 * (N - 1)` 严格递减。
2. **核心必测 2：无存取款、无借款时，TWR 口径与账户余额口径完全一致**：
   - 配置：`initialCapital > 0`，`contributionAmount = 0`，`leverage.enabled = false`，覆盖 5 种策略和含涨跌波动的行情序列（含 `MARKET_DATA`）。
   - 断言：每期 `unitNav` 与 `totalValue / initialCapital` 在 `1e-9` 相对容差内一致；对 `maxDrawdown`、`sharpeRatio`、`painIndex`、`maxRecoveryMonths`、`calculateAnnualReturns` 分别用 `basis = 'unitNav'` 与 `basis = 'totalValue'` 调用，结果在 `1e-9` 容差内完全一致，且 `|cagr - irr| <= 1e-6 * max(1, |cagr|)`。
3. **带利息纯现金月取款**：
   - 配置：纯现金、`cashYieldAnnual = 4%`、每月取款（存活）。
   - 断言：`unitNav` 每月按精确月复利 $(1.04)^{1/12} - 1$ 增长，`maxDrawdown === 0`，`cagr` 与 `irr` 均在 `1e-6` 内等于 `4%`。
4. **零初始资金 + 定期定投（月投 / 年度 12 月定投）**：
   - 配置：`initialCapital = 0`，100% QQQ（每月恒涨 +1%），分别测月度定投与每年 12 月定投。
   - 断言：首次入金前 `unitNav` 冻结在 `1` 且不污染夏普收益率样本；首次入金后精确复利增长；`cagr`（TWR）等于 `(1.01^12 - 1) * 100`，`maxDrawdown === 0`，无 `NaN`/`Infinity`。
5. **质押借款与三种付息模式（`MONTHLY` / `MATURITY` / `CAPITALIZED`）**：
   - 借款当月（零市场涨跌、零利率）：`unitNav` 不因借款提现 $W_t$ 下跌（`unitNav === 1`），`units` 按 $E_t / 1$ 精确缩减。
   - 有利率场景：三种付息模式下，单月贷款利息均同幅拉低 `unitNav`；次月若标的涨跌，杠杆放大倍数精确等于上期末 $A_{t-1} / E_{t-1}$。
6. **边界条件全覆盖**：
   - **首月破产**（`LTV_EXCEEDED` 与 `NEGATIVE_CASH`）：`unitNav_0 === 0`、`units_0 === 0`，`maxDrawdown === 100`、`painIndex === 100`、`worstYearReturn === -100`、`calmarRatio === -100`、`cagr === -100`、`maxRecoveryMonths === N - 1`，`computeDrawdownSeries` 全为 `-100`，`calculateAnnualReturns` 首年为 `-100`。
   - **中途破产**（3 种破产原因各测一条）：破产当月 `unitNav = 0, units = 0`，破产后所有月维持 `0`，夏普包含破产月 `-1` 且跳过破产后 `0 -> 0`。
   - **取空再入金（休眠期复活）**：某月恰好将净资产取至 `0`（存活），空仓数月后再存入资金，期间 `unitNav` 冻结不变、空仓月不计入夏普样本、再入金后按冻结净值重建份额继续复利。
   - **救援定投清零（$E_{t-1} > 10^{-6}$ 且 $E_t^{\text{pre}} \le 0$ 但定投救活账户）**：构造高杠杆暴跌 + 当月大额定投使 `LTV <= maxLtv` 存活，断言 `isBankrupt === false`、`finalBalance > 0`，但该月起 `unitNav === 0`、`units === 0`、`maxDrawdown === 100`、`cagr === -100`。
   - **快慢模式比特级一致**：`recordEvents: false` 与 `true` 下 `unitNav`、`units` 及全部 `metrics` 使用 `Object.is` 严格相等。

### 4.2 不变量审计器扩展（`services/invariants.ts`、`invariants.test.ts`、`invariants.property.test.ts`）

1. **`services/invariants.ts` 新增校验项**（保持独立重算，不导入 `accounting.ts`）：
   - 有限性与非负性列表加入 `unitNav` 和 `units`。
   - 破产当月与破产后吸收态断言 `unitNav === 0` 且 `units === 0`。
   - 新增独立 TWR 递推核验（错误码 **`TWR_NAV_MISMATCH`**）：
     - 独立基于 `history[t-1]`、`marketData[t]`、现金利息与贷款利息重算 `expectedPreFlowEquity`、`expectedUnitNav` 与 `expectedUnits`（使用与引擎一致的 `1e-9` 相对/绝对容差）。
     - 校验份额守恒恒等式：当 `state.unitNav > 0` 时，`state.units * state.unitNav` 在 `1e-9` 容差内等于 `state.totalValue`；当 `state.unitNav === 0` 时，`state.units === 0`。
   - `assertBitIdenticalFastMode` 新增 `unitNav` 与 `units` 的 `Object.is` 比对。
2. **反向篡改测试（`services/__tests__/invariants.test.ts`）**：
   - 分别篡改 `state.unitNav`、`state.units`、或注入 `NaN` / 负值，断言审计器精准报出 `TWR_NAV_MISMATCH`、`NON_FINITE`、`NEGATIVE_BALANCE`、`BANKRUPTCY_ABSORPTION`。
3. **属性测试（`services/__tests__/invariants.property.test.ts`）**：
   - 覆盖 5 种策略 × 随机行情 × 随机正负定投 × 随机杠杆与三种付息模式的 `fast-check` 模糊测试，全部通过新的 `TWR_NAV_MISMATCH` 与份额恒等式审计。
   - 新增属性：任意无外部现金流（$C_t = 0, W_t = 0, C_0 > 0$）的存活随机组合，TWR 指标与 Account Equity 指标全量一致。

### 4.3 E2E 与报告测试

- 更新 `services/__tests__/reportService.test.ts` 验证新 PDF 表头与 `metricBasis` JSON 元数据。
- 运行全量 Playwright E2E（`docker compose -f docker-compose.e2e.yml up e2e`），并补充一条 E2E 用例验证 `#portfolio-growth-chart` 在 `账户净资产 ($)` 与 `单位净值 (TWR)` 视图之间切换后 tooltip 格式和曲线正常渲染。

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

以下实现细节不影响数学口径或接口契约，留给实施计划与编码阶段合理定夺：

- `#portfolio-growth-chart` 模式切换按钮的 Tailwind 样式、响应式换行与 i18n 键命名。
- `PerformanceTable.tsx` 表头口径图例的具体排版样式（如小字副标题或胶囊标签）。
- `FinancialReportModal.tsx` 中 `unitNav` 展示位置（半年度卡片标题栏或摘要栏）。
- `MathModelModal.tsx` 7 张卡片在桌面双栏网格中的排布顺序。
- 实施拆分的 commit 粒度（建议按 1. 类型/数学函数 → 2. 引擎与 TWR 回归测试 → 3. 不变量审计与属性测试 → 4. UI/i18n/PDF 报告与 E2E 严格串行推进）。
