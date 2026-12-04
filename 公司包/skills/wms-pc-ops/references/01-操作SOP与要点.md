# 操作 SOP 与要点

每一步的实际顺序、等待节奏、失败了先看哪里。所有时间为实测可用值，改版后偏慢就调大。

---

## 0. 前置：登录态

```
node wms.js login
```

- profile 目录 `runtime/browser-profile` 持久化，正常情况只需登一次
- 登录态失效的典型症状：`goto` 后 URL 变 `/#/` 且页面出现「欢迎」/登录框
- 恢复方式：把新采的 cookie + localStorage + sessionStorage 存成 `runtime/storage.json` 再 `login`
- **直接 goto 业务路由会停在欢迎页**，所以 `restoreLogin` 之后必须走菜单进业务页

判定是否真的进去了：URL 含业务路由片段（如 `allocationMode`）且 `tbody tr` 有行。

---

## 1. 出库订单下单

```
node wms.js order-create --sku SKU2405080001001 --qty 11
```

顺序与要点：

| 步 | 动作 | 要点 |
|---|---|---|
| 1 | 菜单 出库 → 出库订单 | 等 2.5s；列表要出现行 |
| 2 | 点「新 增」 | 按钮文字中间有空格，正则用 `新\s*增` |
| 3 | 表头四个下拉 | 货主 / 销售平台 / 单据类型 / 承运公司，都要先点 `.ant-select-selector` 再选 |
| 4 | 填 code / consignee / telephone / address | id 直接可定位 |
| 5 | 省市区级联 | `#linkage` 往上找 `.ant-cascader`；逐级 hover → click；最后 Enter 收起 |
| 6 | 新增明细 → 批量添加弹窗 | 弹窗内 `#keyword` 输入 SKU → 查询 → 勾该行 → 确定 |
| 7 | 明细行填**请求数量** | 按表头文本建列索引，`td.nth(idx)` 定位单元格 |
| 8 | 保存 | 等 3.5s，抓 toast |

**第 7 步是最高频的坑**：请求数量单元格点击后才出现 input；填完必须 `Tab` 失焦；读取要用 `input.value`，`innerText` 读不到值。脚本内置三次兜底（失焦重点、点表头失焦、重填）。

保存失败的判断：toast 含 `失败|错误|不能|不足|异常|请` → `SAVE_FAILED`。

---

## 2. 出库计划确认

```
node wms.js plan-query --order E2E123456789
```

- 单号搜索框是 **textarea**：`textarea.order-code-search__textarea`，不是 input
- 下单保存后立刻查，计划行通常已生成
- 要看的关键列：**配货模式**（验证打标）、状态

**配货模式列取值**：表头有 checkbox 空列，`nth-child` 会错位。脚本按表头文本建索引，并用相邻索引容错。

---

## 3. 创建波次

```
node wms.js wave-create --order E2E123456789
```

| 步 | 要点 |
|---|---|
| 枪出库计划页 | 勾选订单行（checkbox 在行首） |
| 点「创建波次」 | **页面上有两个同名按钮**，业务可用的是从左到右**第 2 个**。脚本按 boundingBox 的 x 排序取第二个 |
| 规则选择页 | 勾选规则（默认 `卢传奇波次规则-标准`）→ 确定 |
| 抓波次号 | 从页面文本正则 `B2BN?WAVE\d{10,}` 提取 |

**拦截预期**：若勾选的规则与订单的配货模式不一致，会报「配货模式不一致」，且停留在规则页。这是设计行为。

创建成功后波次状态是「已运行」——注意，**这只是半成品**。

---

## 4. 释放波次（最容易漏的一步）

```
node wms.js wave-release --wave B2BNWAVE20261203000002
```

- 未释放 → 勾行 → 点「释放波次」→ 确认弹窗 → 状态变「已释放」
- 释放的副作用：**自动生成 B2B 拣货任务**（待领取）
- 已释放时脚本识别 `ALREADY_RELEASED` 直接跳过，可重复执行

**这就是 `0007 单号不存在` 的主因**：波次停在「已运行」，没有拣货任务，H5 `scan/order` 用订单号/出库单号/波次号扫都一样报错。

---

## 5. 拣货完成任务

```
node wms.js pick-finish --wave B2BNWAVE20261203000002 --qty 11
```

- 点「完成任务」后跳**独立页面**，不是弹窗（早期误判为弹窗，一直在等 `.ant-modal`）
- 「实际拣货数量」通常已预填；需要改就按表头找列再填 input
- 保存按钮在**页面底部**，不是弹窗内
- 完成后回查任务行应为「已完成」

完成后出库计划状态应变「待复核」，这是 H5 能扫单的前提。

---

## 6. 一条龙

```
node wms.js flow --sku SKU2405080001001 --qty 11
```

内部固定顺序，任一步失败即停并保留已完成的 JSON 报告：

```
箱规基线（sku-query）→ 下单 → 计划确认 → 建波次 → 释放 → 拣货完成 → 计划状态核对
```

报告里 `READY_FOR_REVIEW=true` 才代表这条单真的进了复核队列。

---

## 7. 配货模式

### 查询

```
node wms.js alloc-query --code DP03
```

- 搜索字段 id：`modeCode` / `modeName` / `remark` / `priority` / `enableFlag`
- **列表首屏会二次渲染**，填完的值可能被冲掉。脚本填完做回读校验，不一致就重填（最多 3 次）
- 状态取值必须按「状态」列，不能用行文本里搜「禁用」——「禁用」是操作按钮文字

### 新增

```
node wms.js alloc-add --code DPQA001 --name QA配货001 --priority 50 --sql "总件数!=10"
```

弹窗字段：`modeCode` / `modeName` / `priority` / `remark`，下拉「复核模式」必选。
SQL 规则：每条先「添加条件」，再依次选 字段 → 操作符 → 值。值控件是可搜索 select（占位「输入可搜索」）。

### 编辑（只读核对）

```
node wms.js alloc-edit --code DP03
```

返回带出值、编码是否只读、行内按钮的 class / aria-disabled / pointer-events / cursor。

### 启用/停用

```
node wms.js alloc-toggle --code DP03 --state disable
```

被未完成出库单引用时，禁用应被拦截，提示「不能禁用在出库环节里使用的配货模式：{名称}」。
**这个提示是标准 ant-message toast**，3 秒左右消失。抓不到就全页扫文本，或直接看状态列有没有变。

---

## 8. 引用保护验收

```
node wms.js alloc-refcheck --code DP03
```

需求原文：*当前配货模式在出库功能中被引用，同时出库单据未完成，则按钮不可用，且鼠标放上去显示 TAG：当前配货模式里，正在使用中，不支持更新。*

判定三个层面：

| 层面 | 检查项 | 通过标准 |
|---|---|---|
| 按钮视觉 | `aria-disabled` / `disabled` / disabled class / `pointer-events` / `cursor` | 分别为 true / true / 有 / none / not-allowed |
| 悬停提示 | `.ant-tooltip-inner` 文本、`title` 属性、父链 Tooltip | 出现「正在使用中，不支持更新」 |
| 保存拦截 | 保存按钮 disabled，或点后弹提示、弹窗不关 | 至少满足一项 |

verdict 含义：

- `PASS`：按钮态与 TAG 都到位
- `DEFECT_UI_ONLY`：按钮态没做，只靠保存时兜底 → UI 层缺陷
- `FAIL`：连保存拦截都没有 → 数据风险

---

## 9. SKU 档案与箱规

```
node wms.js sku-query --sku SKU2405080001001
node wms.js sku-split --sku SKU2405080001001 --qty 11
```

- 列表搜索框 `#codeList`
- 箱规两个来源：列表行/规格描述 `1件=9袋`，表单 `#level2_convertQuantity`
- 编辑页表单分批挂载，字段可能还没出来 → 脚本会重试读取（最多 4 次），必要时点折叠头展开
- 输出必带 `boxSize` / `boxSource` / `queriedAt`，作为折算依据留痕
- 档案改了按新值算，**不得改档案迎合用例**

---

## 通用等待节奏

| 场景 | 等待 |
|---|---|
| 菜单点击（一级） | 1.6s |
| 菜单点击（进业务页） | 3.0s |
| 点查询 / 切页 | 2.8s |
| 开弹窗 / 抽屉 | 2.8s |
| 保存提交 | 3.5s |
| 表单页首屏（SKU 档案） | 4.2s |

页面变慢导致偶发失败时，优先调这里，不要在业务逻辑里到处加 sleep。
