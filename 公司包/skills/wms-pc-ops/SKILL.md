---
name: wms-pc-ops
description: WMS 后台 PC 页面操作技能包（platform-main 测试环境）。把出库订单下单、出库计划、创建波次、释放波次、B2B 拣货完成任务、配货模式增删改查与启用禁用、SKU 档案箱规查询这些真人点页面的操作，封装成可直接运行的 Node CLI（分步命令 + 一条龙 flow），并内置改版后的元素定位、踩坑规避与业务口径校验。当需要在 WMS 后台造数、复现作业链路、验证配货模式打标/引用保护、查箱规折算整数零数、把待复核前置打通，或排查「扫不到单/0007 单号不存在」时使用。
agent_created: true
---

# WMS 后台 PC 操作技能包

把 WMS 后台的真人点页面动作固化成可复跑的命令。目标不是"看着像自动化"，而是**每步都能单独跑、失败了能定位在哪一步**。

## 什么时候用这个包

| 场景 | 用什么 |
|---|---|
| 造一张出库订单，指定 SKU 和数量 | `order-create` |
| 从下单一路打通到「待复核」 | `flow`（推荐） |
| H5 复核扫不到单、报 `0007 单号不存在` | 先 `wave-query` 看是否「已运行」→ `wave-release` |
| 验证配货模式打了哪个标 | `alloc-marking` |
| 验证被引用配置的按钮/拦截 | `alloc-refcheck` |
| 算整箱零数 | `sku-split`（按档案实时值算，不写死） |

**这个包只管 PC 后台。** H5/PDA 复核动作、接口契约、报错码表在 `wms-wave-review` 包里，两边互补：

- `wms-pc-ops`（本包）：**造数 + 打通前置**，让单子变成"可复核"
- `wms-wave-review`：**复核作业本体 + 知识库**，扫单/扫商品/满箱/箱贴/包材完成

## 三条最容易踩的前提

1. **波次「已运行」不等于可复核。** 必须再点一次「释放波次」才会生成 B2B 拣货任务。跳过这步，H5 扫任何单号都报 `OFC_TASK_CHECK_PACK_0007 单号不存在` —— 极易误判成单号错误或环境问题。
2. **导航必须走左侧菜单。** 直接 `goto` 业务路由会停在欢迎页。菜单组件是 `ztocwst-ant-menu-item`（不是纯 antd），并且要先等菜单容器渲染完再点，否则会误报「菜单未找到」。
3. **请求数量才决定件数。** 明细行只填「发货数量」不落库；必须填「请求数量」，发货数量由 SKU 档案带出。

## 装依赖（一次）

```bash
cd <本技能目录>/scripts
npm i playwright          # 或在环境里已有 playwright 时设 NODE_PATH
```

已有 playwright 时可直接复用，不必重复安装：

```bash
export NODE_PATH=/path/to/existing/node_modules
```

## 配登录态（一次，过期再刷）

```bash
# ~/.workbuddy/wms-pc-ops/storage.json 放 cookies + localStorage + sessionStorage 快照
node wms.js login      # 注入并探活
node wms.js probe      # 只看当前是否已登录
```

浏览器 profile 与登录快照都在 `~/.workbuddy/wms-pc-ops/`（不占技能目录，可用 `WMS_HOME` 改）。快照格式兼容 Playwright `storageState` 和项目自采的 `pc-storage-*.json` 两种。凭据不进仓库。

## 命令一览

### 会话

| 命令 | 说明 |
|---|---|
| `login` | 注入 `runtime/storage.json` 恢复登录态并探活 |
| `probe` | 探活：当前 URL、是否登录、快照是否存在 |

### 出库订单 / 计划

| 命令 | 说明 |
|---|---|
| `order-create --sku --qty [--order] [--no-save]` | 新建出库订单（货主/平台/单据类型/承运/省市区/明细/请求数量） |
| `order-query --order` | 出库订单列表按单号查，返回命中行与表头 |
| `plan-query --order` | 出库计划按单号查，返回**配货模式列**与状态文案 |

### 波次 / 拣货

| 命令 | 说明 |
|---|---|
| `wave-create --order [--rule]` | 出库计划勾单 → 点**从左到右第 2 个**「创建波次」→ 选规则 → 抓波次号 |
| `wave-query --wave` | B2B 波次页查状态（已运行 / 已释放） |
| `wave-release --wave` | 释放波次，同时生成拣货任务 |
| `pick-query --wave` | 查 B2B 拣货任务；空结果会提示「是否未释放」 |
| `pick-finish --wave [--qty]` | 完成任务（独立页面，非弹窗），推进到待复核 |
| `flow --sku --qty` | 一条龙：箱规基线 → 下单 → 计划确认 → 建波次 → 释放 → 拣货完成 → 核对是否待复核 |

### 配货模式

| 命令 | 说明 |
|---|---|
| `alloc-query --code` | 查询，状态按「状态」列精确取（不是按"禁用"按钮文字） |
| `alloc-add --code --name --priority [--mode] [--sql] [--valid 0]` | 新增；`--sql "货主=北京测试货主2号;总件数!=10"` 拼 SQL 规则 |
| `alloc-edit --code` | 只读打开编辑弹窗，返回带出值、编码只读性、行内按钮态 |
| `alloc-edit --code --set remark=xx` | 改字段并保存；被引用且单据未完成时应被拦截 |
| `alloc-toggle --code --state enable` / `disable` | 启用/停用，回查状态是否真变 |
| `alloc-refcheck --code` | 引用保护验收：按钮 disabled 六项 + hover TAG + 保存拦截，输出 verdict |
| `alloc-marking --sku --qty --expect 模式名` | 下单看配货模式列命中哪个模式 |

> **该列表页没有删除按钮**，只能启用/停用。造数请用 `DPQA`/`DPQC` 这类专属前缀，便于事后识别与停用，避免污染 `DP03` 等公共配置。

### 并行执行（102 条用例批量跑）

| 命令 | 说明 |
|---|---|
| `run-manifest` | manifest 驱动并行执行器，**组间并行 + 组内并行**、两阶段（采集→分析）、输出逐用例耗时 |
| `build-manifest` | 从用例册 Markdown 重新生成 manifest（新增/改动用例后跑） |

```bash
cd automation/e2e

node run-manifest.js                    # 全量（组间并行，全局额度=并发度=3）
node run-manifest.js --serial            # 串行基线（算提速比用）
node run-manifest.js --group C,D         # 只跑指定组
node run-manifest.js --id MF-09-01       # 只跑单条（⚠️ 不是 --only）
node run-manifest.js --concurrency 4     # 指定并发度
node run-manifest.js --global-limit 3    # 组间并行全局额度（⚠️ 别放大，见下）
```

**核心原理**：profile 是 272MB 独占锁，多进程起 chrome 会 `exitCode=21`。
执行器改为**主控起一个 chrome + 各 worker 连 CDP 各开 tab**，
`session.js` 靠环境变量 `WMS_CDP_PORT` 自动切换，**历史脚本零改动**。

**耗时基线（102 条，可作对比锚点）**：

| 模式 | 墙钟 | 备注 |
|---|---|---|
| 串行 | 约 101 min | 62 条口径实测，102 条为折算值 |
| 组内并行（V1.0~1.3） | 60m23s | 组间串行 |
| **组间并行（V1.4）** | **41m38s** | 提速 1.52x |
| 组间并行 + 造数后补跑 | **43m19s** | **102/102 全通过**（补跑多花 1m41s） |

⚠️ **S 组（主流程）必须串行**——下单→建波→释放→拣货有强依赖，并行会报「单号不存在」。
⚠️ **分析型脚本必须等 stage 0 采集完**，否则 500ms 内全失败（读不到产物）。
⚠️ **组间并行不能只把循环换成 `Promise.all`**：
必须同时具备 ①优先级额度 `GROUP_PRIO`（E100>S80>T60>B50>D40>C30>A20）
②非关键组组内并发收窄到 2 `NONCRIT_LIMIT` ③组间依赖显式声明 `GROUP_DEPS`（`S→B`、`S→T`）。
纯 FIFO 第一版实测 **560.8s，比串行 504.3s 慢 11%**，已撤回。

⚠️ **造数后立刻验证的用例必须进 `POST_SEED_CASES`**（现为 MF-00-01 / MF-06-01 / MF-06-04）。
`db-checks.js` 默认有 20 分钟静默期（`create_time <= NOW() - 20 MINUTE`），
加上 `scriptOnce` 按脚本名缓存，**这两条共用 db-checks 的用例永远查不到本轮新单**。
判据很硬：**只跑 2~3ms = 脚本压根没执行**，不是「跑得快」。

**报告是三态，务必看清**：

| 状态 | 含义 | 该找谁 |
|---|---|---|
| 通过 `OK` | 脚本跑通 + 断言成立 | — |
| 检出缺陷 `FAIL` | 脚本跑通 + 断言不成立 | **研发** |
| 执行异常 `ERROR` | 脚本没跑通（环境/产物/参数/超时） | **先查环境** |

分析型脚本（`analyze` 类）**没有退出码**，跑完一律返回 0。
执行器靠读 `automation/reports/*.json` 里的结论字段判定（`diffs` / `missing` / `calcDiffs`），
同一脚本覆盖多条用例时用 manifest 的 `verdictField` 指定各自看哪个字段。
**不要只看退出码**——那样分析型用例会全部假通过。

**判据三条硬规则**（12-16 连踩三条总结）：
1. `verdictField` 必须和用例标题描述**同一件事**（标题说「名称乱码」，别绑整份 `diffs`）
2. `status !== 'X'` 一律改三态 —— `undefined !== 'X'` 恒为 true，会把「没测到」当「符合预期」
3. 状态/承运单号/波次号这类**会随时间推进的字段不进断言**，只记 `driftFacts`

详见 `references/06-并行执行与耗时采集.md`（§4.3 组间并行 / §6.4 产物复用 / §12 建模缺陷清单）。

### SKU 档案

| 命令 | 说明 |
|---|---|
| `sku-query --sku` | 查档案：箱规、温层、拆零、单位、换算值（附查询时间） |
| `sku-split --sku --qty` | 按档案**实时**箱规折算整数/零数/货品总数 |

## 输出约定

每次执行把结构化结果写到 `runtime/reports/<命令>-<标识>.json`，截图到 `runtime/shots/`。控制台同时打印关键结论（`STATUS=` / `FOUND=` / `REPORT=`），便于肉眼确认与回溯。

`flow` 结尾固定输出：

```
ORDER=... WAVE=... 配货模式=... 状态=待复核
READY_FOR_REVIEW=true  STATUS=OK
```

未就绪时会打印排查顺序：① 波次是否已释放 ② 配货模式是否「按波次复核」③ 作业流程是否点亮复核。

## 箱规是变量，不是常量

任何涉及整箱/零数的断言都必须**先查实时档案例算**，不得写死。本包的做法：

```
整数   = ⌊请求数量 ÷ 箱规⌋
零数   = 请求数量 − 整数 × 箱规
货品总数 = 请求数量
```

`sku-split` 会同时输出「箱规值 + 取值来源 + 查询时间」。两个来源（规格描述 `1件=9袋` 与换算字段 `#level2_convertQuantity`）不一致时会显式报 `boxRuleConflict`，不静默取其一。实测该档案值变更过（10→9），工具按新值算。

## 章节导航

| 要做什么 | 读哪份 |
|---|---|
| 每步要点、等待时间、失败怎么救 | `references/01-操作SOP与要点.md` |
| 元素定位、改版差异、选择器清单 | `references/02-元素定位清单.md` |
| 踩过的坑与误判（含成因） | `references/03-踩坑与误判.md` |
| 业务口径：快照、引用保护、打标 | `references/04-业务口径与验收.md` |
| 命令参数与输出字段 | `references/05-命令手册.md` |
| 并行执行、CDP 共享、耗时采集口径 | `references/06-并行执行与耗时采集.md` |

## 与其他 skill 的关系

- 复核作业本体、接口契约、错误码：`wms-wave-review`
- 用例设计规范：`tms-ai-test-standards`
- 减速原则：**自动化不能替代真机结论**。巴枪回车、语音播报、实物条码、打印一律人工判定，不得因脚本 PASS 就记 PASS。

## 硬规则

- **不臆造文案与字段。** 报错原文、枚举值、字段 id 均来自实测；未验证的标 `[待确认]`。
- **配置变更不回溯历史单据。** 已流转单据保留快照值；验证"改了没生效"前先分清是新订单还是在途订单。
- **引用保护是动态的。** 配置没有订单引用时，编辑/禁用**本来就该成功**；判定缺陷前必须先确认该配置确实被未完成单据引用。
- **不要在公共配置上做破坏性操作。** 造数用 `DPQA`/`E2E`/`MK` 前缀，测完还原被测配置的状态与优先级。
