#!/usr/bin/env node
/**
 * 从用例册 Markdown 生成 manifest（机器可读）  V2
 *
 * ⚠️ V2 关键修正（2026-12-11 踩坑）：
 *   V1 错误假设「一条用例 = 一次脚本执行」，导致 16 条 S 组用例各跑一遍
 *   `flow-state-trace.js`（每遍 5 分钟），跑出 15 次无效重复 + 15 次超时失败。
 *
 *   实际情况：**一个脚本可以覆盖多条用例**。
 *   `flow-state-trace.js` 一次跑完整主流程，输出 16 个节点的状态，
 *   这 16 条用例应该「共享一次执行结果」，而不是各跑一遍。
 *
 * V2 模型：
 *   - `sharedRun` 字段：同一脚本组的用例共享一次执行
 *   - 执行器按 sharedRun 去重，只跑一次，把结果分发给组内所有用例
 *   - 耗时统计口径：共享执行的耗时**只算一次**（否则会虚高 16 倍）
 *
 * 用法：
 *   node build-manifest.js                       # 默认读用例册
 *   node build-manifest.js --src xxx.md          # 指定源文件
 */
const fs = require('fs');
const path = require('path');

const E2E = __dirname;
const DEFAULT_SRC = 'C:/Users/User/WorkBuddy/2026-11-26-13-33-16/WMS-TOB和TOC主流程及配货模式作业流程等页面功能测试用例-20261215.md';

/** 模块 → 并行组 */
const GROUP = {
  'MF-00': 'A', 'MF-01': 'S', 'MF-02': 'S', 'MF-03': 'S',
  'MF-04': 'S', 'MF-05': 'S', 'MF-06': 'S', 'MF-07': 'S',
  'MF-08': 'B', 'MF-09': 'C', 'MF-10': 'D', 'MF-11': 'E',
  // MF-12 是配货模式/波次规则/复核矩阵的联动场景，与 E 组共享「造数 + 配货模式匹配池」，
  // 必须同组串行，否则会与 MF-11 互相踩配置（12-13 已踩过 DP01 被停用的坑）。
  'MF-12': 'E',
  // MF-13 是 TOC（交易出库）链路，与 TOB 走完全不同的页面体系（出库包裹/波次管理/拣货任务/普通复核），
  // 必须独立成组串行：每一步都依赖上一步产出的单号/波次号/包裹号，且同一工作台（号=1）不能并发。
  'MF-13': 'T',
};

/**
 * 共享执行组（sharedRun）
 *
 * 同一 sharedRun 的用例**共享一次脚本执行**，脚本输出包含所有节点的状态，
 * 执行器跑一次后把结果分发给组内每条用例。
 *
 * 为什么需要：flow-state-trace.js 是「跑完整主流程 + 输出全节点时间线」，
 * 它天然覆盖 MF-01-01~MF-07-03 的全部断言。若每条件跑一遍，
 * 不仅浪费 15×5 分钟，还会因为「前一条用例已经把单子推进到终态」
 * 导致后续全部超时失败（实测：16 条只过 5 条）。
 */
const SHARED_RUNS = {
  // 波次幂等：单独验证重复运行（优先级高于 flow-main，因为要专门测幂等）
  'wave-idem': {
    script: 'wave-run-verify.js',
    covers: ['MF-03-01', 'MF-03-02'],
    desc: '波次运行幂等性（建波即已运行 + 重复运行无副作用）',
  },
  // 主流程：一次跑完，产出全节点时间线
  'flow-main': {
    script: 'flow-state-trace.js',
    covers: [
      'MF-01-01', 'MF-01-02', 'MF-02-01', 'MF-02-02',
      'MF-03-01', 'MF-03-02', 'MF-04-01', 'MF-04-02',
      'MF-05-01', 'MF-05-02', 'MF-06-02', 'MF-06-03',
      'MF-06-05', 'MF-07-01', 'MF-07-02', 'MF-07-03',
    ],
    desc: '一次跑完整主流程，输出 16 个节点的状态时间线',
  },
  // PDA 复核：脚本一次跑完「扫单→扫商品封箱→提交→结果核对」全链路，
  // 三条用例是同一动作的三个断言点，分开跑会把单子重复复核（第 2、3 次必失败）。
  // needsOrder：订单号从 flow-state 产物里取（readyForReview=true 的那单）。
  'pda-review': {
    script: 'pda-review-inpage.js',
    covers: ['MF-08-01', 'MF-08-02', 'MF-08-03'],
    needsOrder: true,
    desc: 'PDA 复核全链路（需 S 组先产出待复核单）',
  },
  // ★★ 全整箱矩阵（2026-12-15 新增）：tc164 一次跑完组 A(20件) / A2(30件) / B(11件)，
  //   一份产物覆盖 MF-12-04/05/06/07 四条。
  //
  //   为什么必须共享执行（实测代价 5m31s + 4 条全红）：
  //     四条用例各自跑一遍 tc164 → 组内并发 3 个浏览器会话同时点「新增」，
  //     打到第 3 次下单（组 B）时按钮点不到，`locator.click: Timeout 25000ms`。
  //     实测 12-15 21:58：MF-12-04/05/06/07 全部 ERROR，根因就是这个。
  //     更根本的是**业务上不可拆**：组 A 与组 B 是「全整箱 vs 有零数」的对照，
  //     必须同一次运行、同一批数据才能证明「清空确由全整箱条件触发」。
  //     拆开跑还会各自造 3 单，把今天的测试数据量翻 4 倍。
  'fullbox-matrix': {
    script: 'tc164-fullbox-clear-mode.js',
    covers: ['MF-12-04', 'MF-12-05', 'MF-12-06', 'MF-12-07'],
    desc: '全整箱矩阵：A(20件清空+取号+子单) / A2(30件三箱子单) / B(11件对照保留)',
  },
};

/** 分析型脚本 → 依赖的上游产物 */
const ANALYZE_DEPS = {
  'box-recon-root.py': ['api-box-now.json'],
  'box-recon-final.py': ['api-box-now.json', 'page-box-now.json', 'downloads/*.xlsx'],
  'box-recon-extra.py': ['api-box-now.json', 'downloads/*.xlsx'],
  'plan-db-compare.js': ['api-plan-full.json'],
  'plan-calc-check.js': ['api-plan-full.json'],
  'plan-export-compare.js': ['api-plan-full.json', 'downloads/*.xlsx'],
  'order-status.js': [],
  'base-config-snapshot.js': [],
};

/**
 * 纯 DB 核对用例：不需要人工看页面，只要查库就能判定。
 *
 * ★ 口径变更（2026-12-14 用户明确要求）：
 *   「DB 虽然不是 UI，但也不需要人工核实，只要不需要人工核实、你可以操作的，
 *     都算自动化可执行流程」
 *   → 原先这些用例被硬编码成 runnable=false（因为"没有 UI 脚本"），
 *     但它们完全可以用 db-checks.js 一个脚本统一核对，产出结构化 asserts。
 *   → 现在 type='db'，runScript='db-checks.js'，由执行器读 asserts 判定。
 */
const DB_CASES = new Set([
  'MF-00-01', 'MF-00-04', 'MF-00-05',
  'MF-06-01', 'MF-06-04',
  'MF-09-18', 'MF-10-18',
]);

/** DB 用例统一用这个脚本（一次查库产出全部断言，按 assert id 分发） */
const DB_SCRIPT = 'db-checks.js';

/**
 * 显式脚本映射：用例册「自动化」列没写脚本名（或写的是库函数/命令而非文件）
 * 但实际已有可执行脚本的用例。
 *
 * ★ 为什么需要（2026-12-14）：
 *   用例册的「自动化」列是给人看的备注，写法不统一：
 *     - `order-status.js <单号>` 带参数 → 正则匹配不到
 *     - `alloc-refcheck`、`alloc-query` → 是不存在的名字（册子里的旧称）
 *     - 有些条目根本没写自动化行
 *   结果 manifest 把一堆**明明有脚本**的用例判成 manual，实际可执行数被低估 20 条。
 *   这张表是唯一事实来源：以「e2e 目录里真实存在的脚本」为准。
 */
const EXPLICIT_SCRIPTS = {
  // ---- MF-11 配货模式（E 组）----
  // 拆成两类脚本，避免「能查库的非要用 UI」：
  //   ① alloc-config-checks.js —— 纯 DB 核对（00/12/14/15/17），有标准 asserts
  //   ② UI 脚本 —— 需要点页面/造数才能验的（02/03/04/06/07/08/09/10/13）
  'MF-11-00': ['alloc-config-checks.js'],   // 配置基线与规则可读性
  'MF-11-02': ['bug18-recheck.js'],         // 优先级取值范围（已按 12-14 定案改口径）
  'MF-11-03': ['alloc-dup-check.js'],       // 编码唯一性（DUP-1）
  'MF-11-04': ['alloc-dup-check.js'],       // 名称唯一性（DUP-2/DUP-3）
  'MF-11-06': ['alloc-dup-check.js'],       // 双重复提示优先级（DUP-4）
  'MF-11-07': ['alloc-match-test.js'],      // 引用保护（场景C）
  // ---- MF-10 / MF-12（2026-12-15 用户改口径后新增）----
  'MF-10-02': ['plan-query-export.js'],     // 查询条件：单独查询 + 组合查询
  'MF-10-14': ['plan-query-export.js'],     // 导出可用性（只验能否正常导出）
  'MF-12-17': ['tc-w17-mixed-mode.js'],     // 同批混合选择：有/无配货模式一起建波次应被拦
  'MF-11-08': ['alloc-disable-match.js'],   // 无引用可正常停用（ADM-1）
  'MF-11-09': ['alloc-disable-match.js'],   // 停用后匹配不到（ADM-2）
  'MF-11-10': ['alloc-enable-effect.js'],   // 启用后立即生效（AEE-3）
  'MF-11-12': ['alloc-config-checks.js'],   // 货主不一致匹配不到（ACF-12-1，纯 DB 反证）
  'MF-11-13': ['tc163-wave-rule-match.js'], // 空配置兜底：可进波次（12-14 改判）
  'MF-11-14': ['alloc-config-checks.js'],   // 规则按 ID 存储（ACF-14-*）
  'MF-11-15': ['alloc-config-checks.js'],   // 不回溯历史（ACF-15-*）
  'MF-11-17': ['alloc-config-checks.js'],   // 配置页查询能力（ACF-17-*）
  // ---- MF-06 过程数据 ----
  'MF-06-01': ['db-checks.js'],
  'MF-06-04': ['db-checks.js'],
  // ---- MF-09 出库箱 ----
  'MF-09-14': ['box-recon-extra.py'],   // 承运公司翻译一致性（纯诊断，结论打印）
  // ---- MF-12 新增场景 ----
  'MF-12-03': ['tc163-wave-rule-match.js'],  // 册里写「待补」，脚本其实已支持 --rule
};

/**
 * 同一脚本覆盖多条用例时，每条用例该读产物里的哪些断言（assert id 前缀）。
 *
 * ★ 必须指定，否则「一份产物一次结论」会串味：
 *   db-checks.js 产出 16 条断言分属 7 条用例，不按 id 过滤的话
 *   只要有一条 FAIL，7 条用例全判 FAIL；全 PASS 时又全绿（假通过）。
 */
const VERDICT_IDS = {
  // ---- db-checks.js ----
  // ★ 2026-12-16 条件断言（`?` 前缀）：这三条是**条件分支产物**，样本不具备触发条件时
  //   不产出断言，属「不适用」而非「脚本没跑通」。旧写法当必需断言 → 恒判 ERROR。
  //     MF00-01-3  仅在「有配货模式被清空的计划」时产出（全打标则无）
  //     MF06-01-2  仅在「本轮生成了 check_pack_detail 明细」时产出
  //     MF06-04-1/2 仅在「有 status=400 待复核计划」时产出
  'MF-00-01': ['MF00-01-1', 'MF00-01-2', '?MF00-01-3'],
  'MF-00-04': ['MF00-04-1', 'MF00-04-2'],
  'MF-00-05': ['MF00-05-1', 'MF00-05-2', 'MF00-05-3'],
  'MF-06-01': ['MF06-01-1', '?MF06-01-2'],
  'MF-06-04': ['?MF06-04-1', '?MF06-04-2'],
  'MF-09-18': ['MF09-18-1'],
  'MF-10-18': ['MF10-18-1', 'MF10-18-2'],
  // ---- alloc-config-checks.js（00/12/14/15/17 共用一份产物）----
  'MF-11-00': ['ACF-00-1', 'ACF-00-2', 'ACF-00-3'],
  'MF-11-12': ['ACF-12-1'],
  'MF-11-14': ['ACF-14-1', 'ACF-14-2'],
  'MF-11-15': ['ACF-15-1', 'ACF-15-2', 'ACF-15-3'],
  'MF-11-17': ['ACF-17-1', 'ACF-17-2'],
  // ---- bug18-recheck.js ----
  'MF-11-02': ['B18-1', 'B18-2'],
  // ---- alloc-priority-probe.js（01 必填项与默认值）----
  'MF-11-01': ['PRQ-1', 'PRQ-2', 'PRQ-3'],
  // ---- alloc-dup-check.js（03/04/06 共用；05 已降级为体验优化不判）----
  'MF-11-03': ['DUP-1'],
  'MF-11-04': ['DUP-2', 'DUP-3'],
  // MF-11-05 空格绕过唯一：12-14 用户降级为「体验优化」，不判 FAIL。
  //   复用 DUP-2（基线名可建）作「保存成功」的记录型断言，结论以用例册为准。
  'MF-11-05': ['DUP-2'],
  'MF-11-06': ['DUP-4'],
  // ---- alloc-disable-match.js（08 停用本身 / 09 停用后不命中）----
  'MF-11-08': ['ADM-1'],
  'MF-11-09': ['ADM-2'],
  // ---- alloc-enable-effect.js（10 启用生效）----
  'MF-11-10': ['AEE-3'],
  // ---- alloc-multi-hit.js（11 多命中裁决）----
  'MF-11-11': ['MH-1', 'MH-2', 'MH-3'],
  // ---- plan-alloc-filter.js（16 计划页只可看不可筛）----
  'MF-11-16': ['PAF-1', 'PAF-2', 'PAF-3'],
  // ---- plan-query-export.js（10-02 查询条件 / 10-14 导出可用性）----
  'MF-10-02': ['PQE-1', 'PQE-2', 'PQE-3'],
  'MF-10-14': ['PQE-4', 'PQE-5'],
  // ---- tc-w17-mixed-mode.js ----
  'MF-12-17': ['W17-1', 'W17-2', 'W17-3', 'W17-4', 'W17-5'],
  // ---- plan-db-compare.js（10-15 货主/门店名乱码）----
  //   ★ 2026-12-16 修「判定对象错位」：原先不设 verdictIds、verdictField='diffs'，
  //     执行器把整份 diffs 当结论 → 任何列不一致都报红。
  //     实测只有「状态/库存分配状态」2 处，属接口快照 vs 当下库的**时点错位**
  //     （计划 09:50 快照后 09:52 建波/09:54 拣货/09:56 进复核），既非乱码也非缺陷。
  //     本用例只判文本类字段（货主/门店），绑定专属断言 T15-1。
  'MF-10-15': ['T15-1'],
  // ---- alloc-match-test.js（07 开关语义 / 18 主流程联动共用一份产物）----
  //   ★ 2026-12-16 用户定案：MF-11-07 不再判「停用是否被拦截」。
  //     配货模式是开关式配置：关闭后由下单环节校验、开启时不做引用校验，
  //     被历史单据引用不禁止停用 → 停用成功不是缺陷。
  //     MT-1 改判「开关双向生效」：停用 OK → 恢复启用 OK → 停用期间不匹配 DP01。
  'MF-11-07': ['MT-1', 'MT-3'],
  // ---- tc163 --only=165（13 空配置兜底：可进波次）----
  'MF-11-13': ['TC165-0', 'TC165-2', 'TC165-3'],
  'MF-11-18': ['MT-2', 'MT-3'],
  // ---- box-recon-final.py：4 条用例共用一份产物，必须各认各的断言 ----
  //   2026-12-15 补：原先这 4 条都没有 verdictIds，只能读整份产物的 fails。
  //   后果是产物里任意一条失败（如 MF09-13-1 行值差异），
  //   4 条用例**全部报红**，且报的都是同一条断言 —— 一条真问题放大成四条。
  //   加了 ids 后，各条只认自己那一条，互不牵连。
  'MF-09-11': ['MF09-PRE', 'MF09-FRESH', 'MF09-11-1'],
  'MF-09-12': ['MF09-UISRC', 'MF09-12-1'],
  'MF-09-13': ['MF09-SCHEMA', 'MF09-13-1'],
  'MF-09-16': ['MF09-16-1'],
  // ---- MF-09-15 勾选行导出（2026-12-15 补：原来 type=ui + verdictField=null，属假通过）----
  //   三断言：C1 弹窗可选模板并提交 / C2 勾 1 行→头部模板导 1 行 / C3 明细模板按明细条数导
  'MF-09-15': ['C1', 'C2', 'C3'],
  // ---- TOC（交易出库）链路 2026-12-15 新增（一条链路一个脚本、一份产物）----
  'MF-13-01': ['TOC-1', 'TOC-1b', 'TOC-2'],  'MF-13-02': ['TOC-3', 'TOC-4', 'TOC-5'],
  'MF-13-03': ['TOC-6', 'TOC-7'],
  'MF-13-04': ['TOC-8', 'TOC-9', 'TOC-10'],
  'MF-13-05': ['TOC-11', 'TOC-12', 'TOC-13'],
  'MF-13-06': ['TOC-14', 'TOC-15', 'TOC-16'],
  'MF-13-07': ['TOC-17', 'TOC-18', 'TOC-19'],
  // ---- MF-12 复核命中矩阵 2026-12-15 补（tc167 一份产物 2~4 条断言）----
  // 各 case 的断言 id 前缀不同，按前缀认领即可：
  //   前置断言（TC167X-0）也一并认领 —— 前置不成立时脚本会给 skipped，
  //   执行器据 skipped 判 ERROR（查环境），而不是让实测断言报 FAIL（怪产品）。
  // ★ 其余 MF-12 条目（tc163/tc164 覆盖的那 9 条）本次**不动**：
  //   它们 verdictField=null 时走通用探测，产物里正好有 `fails` 数组（空=通过），
  //   判定是对的。没有核实断言与用例的对应关系前，不硬加 verdictIds ——
  //   加错比不加更糟（会让一条失败放大成多条，或把别的用例的失败认成自己的）。
  'MF-12-11': ['TC167B-0', 'TC167B-1'],
  'MF-12-12': ['TC167C-0', 'TC167C-1'],
  'MF-12-13': ['TC167D-0', 'TC167D-1', 'TC167D-2'],
  'MF-12-14': ['TC167ALL-0', 'TC167ALL-1', 'TC167ALL-2', 'TC167ALL-3'],
  'MF-12-16': ['TC167FB-1', 'TC167FB-2', 'TC167FB-3'],
  // ---- MF-12 tc164 覆盖的 4 条（2026-12-15 补，与 tc167 同一根因）----
  //   断言↔用例对应关系取自 tc164 脚本头部注释（12-14 用户确认的合并结论）：
  //     TC164-2 → MF-12-04 全整箱清空配货模式
  //     TC164-3 → MF-12-05 自动取号且承运单号被赋值
  //     TC164-7 / TC164-8 → MF-12-06 子运单号个数 = 整箱数
  //     TC164-5 → MF-12-07 有零数保留（对照组）
  //   ★ 只认领「判定断言」，不认领样本自检断言：
  //     TC164-1（20件应为全整箱）、TC164-4（11件应有零数）是**样本前置**，
  //     不是 // 用例本身的判定项。若一并认领，样本箱规算错会把 4 条用例全标红，
  //     报给研发的方向就错了（错在我方造数，不在产品）。
  //   ★ TC164-6 不认领：它是 TC164-2 的「条件写错」补充断言，只在
  //     「A 清空且 B 也清空」时产出，正常路径根本不存在这条。
  'MF-12-04': ['TC164-2'],
  'MF-12-05': ['TC164-3'],
  'MF-12-06': ['TC164-7', 'TC164-8'],
  'MF-12-07': ['TC164-5'],
  // ---- MF-12 tc163 覆盖的 5 条（2026-12-15 补，按业务归属认领）----
  //   对应关系取自用例册 14.1 各条「自动化」列与脚本内 push 的语义：
  //     MF-12-01 有打标+选绑定规则 → 创建成功   → TC163-3（放行）
  //     MF-12-02 有打标+选未绑定规则 → 被拦截   → TC163-2（拦截）
  //     MF-12-08 打标与规则必须匹配（双向）     → TC163-2 + TC163-3
  //                （08 是 01/02 的合并视角：一致放行、不一致拦截，两条都要成立）
  //     MF-12-09 无打标+选绑定规则 → 被拦截     → TC165-3
  //     MF-12-10 无打标+选未绑定规则 → 创建成功 → TC165-2
  //   ★ TC163-1（下单后就打标了）与 TC165-0（无打标货主确实为空）是**样本前置**，
  //     不是这 5 条的判定项 → 不认领（否则样本问题会放大成 5 条全红）。
  'MF-12-01': ['TC163-3'],
  'MF-12-02': ['TC163-2'],
  'MF-12-08': ['TC163-2', 'TC163-3'],
  'MF-12-09': ['TC165-3'],
  'MF-12-10': ['TC165-2'],
  // MF-12-03 有打标+选第二条未绑定规则(次品) → 被拦截（排除偶然性）
  //   只认 TC163-2（拦截）：它跑 --rule=次品，换条规则仍被同码拦 → 排除偶然性。
  //   TC163-3 是同一单改选绑定规则后放行的对照，属于排偶然性的一部分，
  //   但失败方向不同（放行失败=功能坏了，拦截失败=校验有洞），一并对齐会混淆归因。
  //   这里只锁「本用例声明的预期：被拦截」。
  'MF-12-03': ['TC163-2'],
};

/** 同一脚本覆盖多条用例时，该读哪个产物文件（防前缀匹配串味） */
const VERDICT_FILE = {
  'MF-00-01': 'db-checks.json',
  'MF-00-04': 'db-checks.json',
  'MF-00-05': 'db-checks.json',
  // ★ 2026-12-21 新增。不显式指定时靠「脚本名精确匹配 tc170-workflow-weigh.json」也能命中，
  //   但一旦产物改名/多版本并存就会静默退化。显式声明，语义更硬。
  'MF-00-06': 'tc170-workflow-weigh.json',
  'MF-06-01': 'db-checks.json',
  'MF-06-04': 'db-checks.json',
  'MF-09-18': 'db-checks.json',
  'MF-10-18': 'db-checks.json',
  'MF-11-00': 'alloc-config-checks.json',
  'MF-11-12': 'alloc-config-checks.json',
  'MF-11-14': 'alloc-config-checks.json',
  'MF-11-15': 'alloc-config-checks.json',
  'MF-11-17': 'alloc-config-checks.json',
  'MF-11-02': 'bug18-recheck.json',
  'MF-11-01': 'alloc-priority-probe.json',
  'MF-11-03': 'alloc-dup-check.json',
  'MF-11-04': 'alloc-dup-check.json',
  'MF-11-05': 'alloc-dup-check.json',
  'MF-11-06': 'alloc-dup-check.json',
  'MF-11-08': 'alloc-disable-match.json',
  'MF-11-09': 'alloc-disable-match.json',
  'MF-11-10': 'alloc-enable-effect.json',
  'MF-11-11': 'alloc-multi-hit.json',
  'MF-11-16': 'plan-alloc-filter.json',
  'MF-11-07': 'alloc-match-test.json',
  'MF-11-18': 'alloc-match-test.json',
  // 2026-12-15 新增：一个脚本供两条用例，产物同一份
  'MF-10-02': 'plan-query-export.json',
  'MF-10-14': 'plan-query-export.json',
  'MF-12-17': 'tc-w17-mixed-mode.json',
  // TOC 链路：7 条用例共用一份产物（同脚本同参数，符合构建期一致性校验）
  'MF-13-01': 'toc-full-chain.json',
  'MF-13-02': 'toc-full-chain.json',
  'MF-13-03': 'toc-full-chain.json',
  'MF-13-04': 'toc-full-chain.json',
  'MF-13-05': 'toc-full-chain.json',
  'MF-13-06': 'toc-full-chain.json',
  'MF-13-07': 'toc-full-chain.json',
  // ★★ 2026-12-15 补：tc167 一个脚本 5 份产物（--case=B/C/D/all/fallback）。
  //   这里必须逐条显式指定 —— 该脚本有 5 个同前缀产物，
  //   一旦靠前缀匹配就会「6 条用例共享一份结论」，产物歧义时执行器报 ERROR，
  //   但若某天只剩一份则更糟：会静默全绿。显式写死才安全。
  'MF-12-11': 'tc167-review-matrix-B.json',
  'MF-12-12': 'tc167-review-matrix-C.json',
  'MF-12-13': 'tc167-review-matrix-D.json',
  'MF-12-14': 'tc167-review-matrix-all.json',
  'MF-12-16': 'tc167-review-matrix-fallback.json',
  // ---- MF-12 tc164 覆盖的 4 条：共用一份产物（脚本无 --case，一次跑完 A/A2/B）----
  //   同产物 + 同参数（args 全为 null）→ 构建期「同产物不同参数」校验通过。
  //   结论不串味靠 verdictIds：每条只认领自己的断言（见 VERDICT_IDS）。
  'MF-12-04': 'tc164-fullbox-clear-mode.json',
  'MF-12-05': 'tc164-fullbox-clear-mode.json',
  'MF-12-06': 'tc164-fullbox-clear-mode.json',
  'MF-12-07': 'tc164-fullbox-clear-mode.json',
  // ---- MF-12 tc163 覆盖的 5 条：显式指定，防前缀串味 ----
  //   tc163 有 3 份产物（-163 / -165 / -163-次品），前缀匹配会歧义。
  //   这 5 条走**全量跑**（args=null → only=all），对应产物 tc163-wave-rule-match.json，
  //   里面有 TC163-1/2/3 + TC165-0/2/3 六条断言，正好覆盖 01/02/08/09/10 五条用例。
  'MF-12-01': 'tc163-wave-rule-match.json',
  'MF-12-02': 'tc163-wave-rule-match.json',
  'MF-12-08': 'tc163-wave-rule-match.json',
  'MF-12-09': 'tc163-wave-rule-match.json',
  'MF-12-10': 'tc163-wave-rule-match.json',
};

/**
 * 需要业务参数的用例：脚本必须带参数才能区分场景。
 *
 * ★ 为什么必须显式写（2026-12-14）：
 *   同一个 tc163-wave-rule-match.js 要验「选未绑定规则 13002 被拦」和
 *   「选未绑定规则 15000 次品也被拦」两个场景，靠 `--rule=` 区分。
 *   不传参数时它只跑默认规则一次，两条用例会读到同一份结论 —— 典型的
 *   「一条通过、另一条跟着假通过」。
 */
const CASE_ARGS = {
  'MF-11-13': ['--only=165'],                        // 空配货模式兜底，走 165 分支
  // MF-11-07 只验「开关语义」（场景C：停用 → 退出匹配池 → 可恢复启用）。
  //   ★ 2026-12-16 口径变更：原判据「停用被引用的 DP01 应被拦」已作废（用户定案非缺陷）。
  // ★ 不能传单个 C：脚本默认 all 会先跑场景B，而 B 依赖的「冷链测试货主」
  //   在测试环境已不可选（下拉无可见项）→ B 抛错 → C 根本没跑 → MT-1 拿不到数据假失败。
  //
  // ★★ 2026-12-15 修复「同产物互相覆盖」（比上面更隐蔽）：
  //   MF-11-07 与 MF-11-18 都执行 alloc-match-test.js，且**写同一份
  //   alloc-match-test.json**。两条若各传各的参数（07 传 C、18 传 all），
  //   后跑的覆盖先跑的，结论取决于执行顺序；而 all 里 B 抛错会让 C 不执行
  //   → 产物里 MT-1 变 skipped → 07 被前一条的产物误判成 ERROR。
  //   **同一份产物的所有消费者必须传同一组参数** → 两者统一 `AC`（跳过 B）。
  //   MT-2 只需要 A 场景（下单落标），MT-1 只需要 C 场景（开关语义），
  //   MT-3 是收尾恢复，`AC` 一次跑全，两条用例各认领自己的断言。
  'MF-11-07': ['AC'],
  'MF-11-18': ['AC'],
  'MF-12-03': ['--only=163', '--rule=次品'],          // 换第二条未绑定规则，排除偶然性
  // ★★ 2026-12-15 补：tc167 复核命中矩阵，5 条用例靠 --case 区分子场景。
  //   不传参的后果不是「跑错场景」，而是**一条断言都不跑**：
  //   脚本入口 `if(!CASES[arg]){ console.error('用法: ...'); process.exit(0) }`，
  //   执行器只看退出码 → 判 OK。这正是 MF-12-11~14/16 长期假通过的直接原因。
  //   每条必须传各自的 case，且 verdictFile 一一对应（5 份独立产物）。
  'MF-12-11': ['--case=B'],            // 散件 + 复核点亮 → 停 400
  'MF-12-12': ['--case=C'],            // 全整箱 + 复核点亮 → 复核被跳过
  'MF-12-13': ['--case=D'],            // 无配货模式 → 跳过复核
  'MF-12-14': ['--case=all'],          // 三场景交叉回归
  'MF-12-16': ['--case=fallback'],     // 兜底流程命中
};

/**
 * 范围内但**按用户定稿不执行**的用例（有脚本，但不在本册范围）。
 *
 * ★ MF-08 PDA 复核（2026-12-11 定稿，12-14 重申）：
 *   「99 条用例主流程终点 = 出库计划 status=400 待复核，PDA 扫描复核属下游独立链路，
 *     不计入本册通过率」
 *   → 脚本存在（pda-review-inpage.js），但标记 excluded，不纳入执行与统计。
 *
 * 注意：excluded ≠ manual。manual 是「做不了」，excluded 是「能做但不在范围」。
 * 两者必须分开，否则对外报「可自动化率」时会把范围外的也算进去。
 */
const EXCLUDED = {
  'MF-08-01': '主流程终点=待复核，PDA 复核属下游独立链路，不计入本册',
  'MF-08-02': '同上',
  'MF-08-03': '同上',
};

/** 需要显式指定产物文件的用例（同脚本多份产物，不能靠前缀猜） */
const VERDICT_FILE_EXTRA = {
  'MF-11-13': 'tc163-wave-rule-match-165.json',
  'MF-12-03': 'tc163-wave-rule-match-163-次品.json',
  // reports/ 下并存 tc143.json / tc143b.json / tc143c.json 三份（前两版已废弃），
  // 不显式指定就会靠「精确同名」侥幸命中，一旦有人清理产物就变 ERROR。
  'MF-09-15': 'tc143c.json',
};

/**
 * 产出 asserts 的脚本：结论在产物里，必须按断言判定，不能只看退出码。
 *
 * ★ 为什么（2026-12-14）：这些脚本即使断言失败也 `process.exit(0)`
 *   （分析型约定，要跑完所有场景才写产物）。若按退出码判，
 *   断言 false 会被当成 ✓ PASS —— 正是本项目反复踩的假通过坑。
 */
const ASSERT_SCRIPTS = new Set([
  'bug18-recheck.js', 'alloc-dup-check.js', 'alloc-disable-match.js',
  'alloc-enable-effect.js', 'alloc-match-test.js', 'alloc-config-checks.js',
  'db-checks.js',
  // tc163 一次跑 3 个断言，覆盖 MF-11-13 / MF-12-01~03 / 12-08~10
  'tc163-wave-rule-match.js',
  // 2026-12-15 新增
  'plan-query-export.js',      // MF-10-02 查询条件 + MF-10-14 导出可用性
  'tc-w17-mixed-mode.js',      // MF-12-17 同批混合选择拦截
  // 2026-12-15 新增：TOC（交易出库）链路，一个脚本覆盖 7 条用例（20 断言）
  'toc-full-chain.js',
  // ★★ 2026-12-15 补：复核命中矩阵，一个脚本按 --case 分 5 份产物覆盖 5 条用例。
  //   漏登记它是本项目最贵的一次假通过（5 条跑出来全是 OK）：
  //     · 不在本集合 → type 被判 'ui'（因 ANALYZE_DEPS 也没有它）
  //     · type='ui' 的执行器**只看退出码**
  //     · 而脚本是分析型纪律 `process.exit(0)` 恒 0
  //     · 加上 manifest 里 args=null → 不传 --case → 脚本打印用法后 exit(0)
  //   三重叠加 → 根本没跑任何断言，却每条都显示 OK。
  //   实测佐证：产物 tc167-review-matrix-*.json 一直停在 12-14 22:31，
  //   全量跑批（12-15）后 mtime 仍是旧值，说明当天一次都没重写。
  'tc167-review-matrix.js',
  // ★★ 2026-12-15 补：tc164 与 tc167 同一根因（不在本集合 → type='ui' → 只看退出码）。
  //   它覆盖 MF-12-04/05/06/07 四条，此前也全是「没跑却显示 OK」。
  //   注意它**没有** --case 参数（一次跑完全部组 A/A2/B，产一份产物），
  //   所以四条用例共享同一份 tc164-fullbox-clear-mode.json、靠 verdictIds 分认领。
  'tc164-fullbox-clear-mode.js',
  // ★★ 2026-12-15 补：这三条**配置全对但漏登记本集合** → 仍被判 type='ui' → 只看退出码。
  //   属于「配置对了但没生效」的隐蔽变体：VERDICT_FIELD/IDS/FILE 三项都写了，
  //   可惜 ui 分支根本不读它们（只有 analyze 分支才调 analyzeVerdict）。
  //   实证：产物 alloc-priority-probe.json / alloc-multi-hit.json / plan-alloc-filter.json
  //   分别停在 15:08 / 14:59 / 15:13，当天跑批后没再重写 —— 断言一条没被读过。
  'alloc-priority-probe.js',   // MF-11-01 必填项校验
  'alloc-multi-hit.js',        // MF-11-11 多命中优先级裁决
  'plan-alloc-filter.js',      // MF-11-16 计划页配货模式只可看不可筛
  // ★★ 2026-12-15 补：MF-09-15「勾选行导出是否生效」。同一根因（不在本集合 → ui → 只看退出码），
  //   且 12-15 重写时发现它的**判据本身也已作废**（见 tc143c.js 头部注释）：
  //     · 原版 C2 拿「请求体应含选中箱号」当判据 —— 实测勾选后请求体确实带 selectIds，
  //       但未勾选时带的是 containerCode，两者都是合法导出，光看请求体分不出「勾选生效」
  //     · 原版 C3 要求两类导出同 templateId —— 两个模板本来就不同，要求相同是反的
  //   正确判据（用例册 12-14 定案）：只能数**最终导出文件的数据行数**。
  'tc143c.js',                 // MF-09-15 勾选 1 行 → 导出 1 行
  // ★★ 2026-12-21 新增：MF-00-06 作业流程「称重」节点核对（B2C 应与 TOB 一致）。
  //   为什么必须登记：它是**分析型**脚本（process.exit(0) 恒 0），
  //   不登记就会被判 type='ui' → 只看退出码 → 永远 OK。
  //   而它的核心断言 W-6 恰恰要判「weigh 是否被打开」——正是最需要被真正读到的结论。
  'tc170-workflow-weigh.js',
]);

/**
 * 纯诊断型脚本：只 print 结论、不产 JSON 文件。
 * 判「跑通即通过」，不找产物（否则永远 ERROR）。
 */
const DIAGNOSTIC_SCRIPTS = new Set([
  'box-recon-root.py',   // 定位导出漏箱根因，结论打印在控制台
  'box-recon-extra.py',  // 承运公司翻译不一致排查，同上
]);

/**
 * 分析型用例的判定字段（同一脚本覆盖多条用例、但断言点不同时必须指定）
 *
 * 为什么需要：`plan-export-compare.js` 一次产出 4 个数组
 * （missing=漏导行 / diffs=列或行值差异 / qtyDiffs=数量差异），
 * MF-10-12/13/14 分别只关心其中一个。不指定就都读 `diffs`，判定会串味。
 */
const VERDICT_FIELD = {
  // ---- E 组统一读 asserts（2026-12-14 起脚本都产出 asserts）----
  // ★ 必须显式写：不写则执行器走「通用字段探测」，而 asserts 不在候选列表
  //   （候选只有 diffs/missing/calcDiffs/missingCodes/fails/errors），
  //   于是落入「无可判定字段」分支 → 直接判 OK。实测验证过：注入假失败仍显示 ✓。
  'MF-11-00': 'asserts',
  'MF-11-12': 'asserts',
  'MF-11-14': 'asserts',
  'MF-11-15': 'asserts',
  'MF-11-17': 'asserts',
  'MF-11-07': 'asserts',
  'MF-11-18': 'asserts',
  'MF-11-13': 'asserts',
  'MF-11-02': 'asserts',
  'MF-11-03': 'asserts',
  'MF-11-04': 'asserts',
  'MF-11-06': 'asserts',
  'MF-11-08': 'asserts',
  'MF-11-09': 'asserts',
  'MF-11-10': 'asserts',
  // 2026-12-15 补：这 4 条原先漏登记，会走「通用字段探测」兜底，语义不明确。
  'MF-11-01': 'asserts',     // PRQ-* 必填项与默认值
  'MF-11-05': 'asserts',     // 空格绕过唯一（DUP-2 记录，不判失败）
  'MF-11-11': 'asserts',     // MH-* 多命中裁决
  'MF-11-16': 'asserts',     // PAF-* 计划页只可看不可筛
  // ★ 2026-12-21 新增：W-1~W-7 全部写进 asserts，必须显式绑字段，
  //   否则落入「无可判定字段」→ 直接判 OK（假通过四条件 ④）。
  'MF-00-06': 'asserts',
  // ★ MF-10-12 必须绑 missingReal，不是 missing（2026-12-16 修正，此前恒判 FAIL）：
  //   `missing` 是「接口有、导出里没有」的**原始差集**，未剔除「导出之后才推的单」。
  //   本轮实测 missing=18，而导出文件 mtime 是 09:58、跑批 14:xx，
  //   09:58 之后新建的单当然不在导出里 —— 属时点差，不是漏导。
  //   脚本自己已算出 missingReal（剔除时点差，本轮仅 1 条），
  //   文件头注释也明写「MF-10-12 → missingReal（时点差已剔除）」，是这里绑错了字段。
  'MF-10-12': 'missingReal',   // 导出覆盖度：真漏行（已剔除导出后新建的）
  'MF-10-13': 'diffs',       // 导出列 vs 页面列：看列差异
  // 2026-12-15 用户改口径：MF-10-14 只验「能否正常导出」，不再比对行值 → 改读 asserts
  'MF-10-14': 'asserts',
  // ★ 2026-12-15 全量基线修正：box-recon-final.py 已全面改造成只产出 asserts
  //   （实测 fields = asserts,fails,summary；8/8 通过），
  //   但 manifest 仍写 early 版本的 missingCodes / diffs →
  //   执行器报「产物中不存在判定字段」判 ERROR，4 条全绿的用例被误标成执行异常。
  //   口径已统一，全部改读 asserts。
  'MF-09-11': 'asserts',
  'MF-09-12': 'asserts',
  'MF-09-13': 'asserts',
  'MF-09-16': 'asserts',
  'MF-09-15': 'asserts',     // 勾选行导出：C1/C2/C3（2026-12-15 补，原为 null→假通过）
  'MF-10-02': 'asserts',     // 查询条件：单独查询 + 组合查询
  'MF-12-17': 'asserts',     // 同批混合选择拦截
  'MF-10-10': 'calcDiffs',   // 三列折算：看折算差异
  // ★ 2026-12-16 改：diffs → asserts。diffs 里混着「状态/库存分配状态」的时点错位，
  //   整份当结论会假 FAIL；现只认 T15-1（货主/门店文本一致性）。
  'MF-10-15': 'asserts',
  'MF-09-14': 'diffs',
  // ⚠️ 注意：本对象**禁止出现重复键**。JS 对象字面量后者覆盖前者，且不报错。
  //   2026-12-15 就踩过：上面已把 MF-09-11/12/13/16 改成 asserts，
  //   下面又留着旧行 missingCodes/diffs，结果改动被静默覆盖、白改一轮。
  // 2026-12-15 补：MF-13 TOC 七条原先漏登记，会走「通用字段探测」兜底。
  // toc-full-chain.js 只产出 asserts，而 asserts 不在通用探测候选里
  // → 会落「无可判定字段」→ 直接判 OK（假通过）。必须显式声明。
  'MF-13-01': 'asserts',
  'MF-13-02': 'asserts',
  'MF-13-03': 'asserts',
  'MF-13-04': 'asserts',
  'MF-13-05': 'asserts',
  'MF-13-06': 'asserts',
  'MF-13-07': 'asserts',
  // ★★ 2026-12-15 补：MF-12 复核命中矩阵 5 条（同一脚本 5 份产物）。
  //   与 MF-09 / MF-13 同类问题：tc167 只产出 asserts，
  //   而通用字段探测候选里没有 asserts → 落「无可判定字段」→ 直接判 OK。
  'MF-12-11': 'asserts',
  'MF-12-12': 'asserts',
  'MF-12-13': 'asserts',
  'MF-12-14': 'asserts',
  'MF-12-16': 'asserts',
  // ★★ 2026-12-15 补：tc164 覆盖的 4 条（MF-12-04/05/06/07）。
  //   原先 verdictField=null 时靠通用探测直接命中产物里的 `fails` 数组，
  //   「空=通过」看着是对的 —— 但那依赖 tc164 被判成 analyze。
  //   实际上它不在 ASSERT_SCRIPTS 里 → type='ui' → 走退出码分支，
  //   通用探测那一步根本没执行（这就是四条长期假通过的机理）。
  //   显式写 signs：不依赖 type 判定是否正确，也不会被通用探测的候选顺序影响。
  'MF-12-04': 'asserts',
  'MF-12-05': 'asserts',
  'MF-12-06': 'asserts',
  'MF-12-07': 'asserts',
  // ★★ 2026-12-15 补：tc163 覆盖的 5 条（MF-12-01/02/08/09/10）。
  //   它们**不算假通过**（tc163 早在 ASSERT_SCRIPTS 里，会读产物判定），
  //   但判定粒度过粗：verdictField=null 时走通用探测命中 `fails` 数组，
  //   于是 5 条共用一份结论 —— TC163-2 一条失败会让 MF-12-09/10（归 TC165 段）也跟着红，
  //   报给研发的方向就错了。显式认领各自断言才能「谁的失败算谁的」。
  'MF-12-01': 'asserts',
  'MF-12-02': 'asserts',
  'MF-12-08': 'asserts',
  'MF-12-09': 'asserts',
  'MF-12-10': 'asserts',
  // MF-12-03 也补上：它 args 带 --rule=次品、产物是另一份，
  // vF=null 时会走通用探测命中 fails（看着也行），但那是「靠产物字段顺序」的侥幸，
  // 显式声明后不受后续字段增删影响。
  'MF-12-03': 'asserts',
};

/** 反查：用例 ID → 共享执行组名 */
function sharedRunOf(caseId) {
  for (const [name, cfg] of Object.entries(SHARED_RUNS)) {
    if (cfg.covers.includes(caseId)) return name;
  }
  return null;
}

function parseArgs(argv) {
  const a = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--')) {
      const k = argv[i].slice(2);
      const v = argv[i + 1];
      if (v && !v.startsWith('--')) { a[k] = v; i++; }
      else a[k] = true;
    }
  }
  return a;
}

/**
 * 扫描本文件里所有「纯字符串键」的对象字面量块，找出重复键。
 *
 * 只查形如 `const XXX = { ... }` 且内部全是 `'KEY': value` 形式的映射表
 * （VERDICT_FIELD / VERDICT_IDS / CASE_ARGS / VERDICT_FILE_EXTRA / MODULE_GROUP 等）。
 * 简单正则即可覆盖，不引入 parser 依赖。
 *
 * @returns {string[]} 形如 "VERDICT_FIELD: 'MF-09-11' 出现 2 次"
 */
function findDuplicateKeys(file) {
  let src;
  try { src = fs.readFileSync(file, 'utf8'); } catch { return []; }
  const out = [];
  // 匹配 `const NAME = {` ... `\n};`
  const blocks = src.matchAll(/const\s+([A-Z][A-Z0-9_]*)\s*=\s*\{([\s\S]*?)\n\};/g);
  for (const b of blocks) {
    const [, name, body] = b;
    // 跳过嵌套结构复杂的（含再嵌套花括号），只查扁平映射表
    if (/\{[\s\S]*\{/.test(body)) continue;
    const keys = [...body.matchAll(/^\s*'([^']+)'\s*:/gm)].map(m => m[1]);
    if (!keys.length) continue;
    const seen = new Map();
    for (const k of keys) seen.set(k, (seen.get(k) || 0) + 1);
    for (const [k, n] of seen) {
      if (n > 1) out.push(`${name}: '${k}' 出现 ${n} 次`);
    }
  }
  return out;
}

function main() {
  const args = parseArgs(process.argv.slice(2));

  // ★ 防呆（2026-12-15 二次踩坑后加）：映射表**不得出现重复键**。
  //
  //   为什么：JS 对象字面量对重复键是「后者静默覆盖前者」，不报错不告警。
  //   本轮把 VERDICT_FIELD 里 MF-09-11/12/13/16 从 missingCodes/diffs 改成 asserts，
  //   但下面还留着旧行 → 新值被旧值覆盖 → 重新构建后行为一模一样，
  //   看起来改了其实是空操作，白白多跑一轮 45 分钟全量才可能发现。
  //
  //   这是**静态可查**的问题，不该等到跑完才发现，所以放在 main 最前面。
  if (args['check-dupes'] !== false) {
    const dupes = findDuplicateKeys(__filename);
    if (dupes.length) {
      console.error('✘ 构建脚本内存在重复的对象键（后者会静默覆盖前者）：');
      for (const d of dupes) console.error(`   ${d}`);
      console.error('  请删除或合并重复行后重试。');
      process.exit(1);
    }
  }

  // ★ 防呆（2026-12-15 踩坑）：DEFAULT_SRC 曾指向旧的 PDA 文件，
  //   不带 --src 直接跑会「成功」生成一份只有 83 条（缺 MF-12 全组）的 manifest，
  //   不报错、不告警，很难发现 —— 本轮就这么白跑了一轮。
  //   2026-12-15 已将 DEFAULT_SRC 改为正式的 WMS 用例册，此处保留校验兜底。
  if (!args.src) {
    const probe = fs.existsSync(DEFAULT_SRC) ? fs.readFileSync(DEFAULT_SRC, 'utf8') : '';
    if (!probe.includes('MF-12-') || !probe.includes('MF-13-')) {
      console.error('✘ 未指定 --src，且默认源文件不含 MF-12/MF-13 用例（可能是旧文件）。');
      console.error('  请显式传入：node build-manifest.js --src "<WMS用例册>.md"');
      console.error(`  当前默认: ${DEFAULT_SRC}`);
      process.exit(1);
    }
  }
  const src = args.src || DEFAULT_SRC;

  if (!fs.existsSync(src)) {
    console.error(`源文件不存在: ${src}`);
    process.exit(1);
  }

  const txt = fs.readFileSync(src, 'utf8');
  // ★ 标题层级与编号前缀（2026-12-17 格式整改后）：
  //   整改后统一为 `#### TC-MF-xx-xx 标题（Pn）`，符合《MD用例册格式与展示标准_v1》。
  //   正则同时兼容旧的 `### MF-xx-xx` 与新的 `#### TC-MF-xx-xx`，
  //   捕获组 2 为可选的 `TC-` 前缀，**manifest 的 id 仍保留 MF- 形态**
  //   （105 条 id 被 build-manifest 的映射表、脚本断言、报告全链路引用，改形态成本远大于收益）。
  //   ⚠️ 已失效用例（`#### TC-x ~~…~~〔已失效〕`）不算用例，排除。
  const parts = txt.split(/\n#{2,5}\s+(?:TC-)?(~~)?(MF-\d\d-\d\d)\s+([^\n]*)/);

  const cases = [];
  for (let i = 1; i < parts.length; i += 4) {
    if (parts[i]) continue;          // 旧写法：~~MF-xx-nn → 已失效
    const id = parts[i + 1];
    const rawTitle = (parts[i + 2] || '').trim();
    const body = parts[i + 3] || '';

    // 新写法（2026-12-17 整改后）：`#### TC-MF-12-15 ~~快照机制~~（P2）~~〔已失效〕`
    //   删除线从编号前移到了标题里，`(~~)?` 捕获不到，改判标题尾注。
    if (/〔已失效〕|【已失效】/.test(rawTitle)) continue;

    let pri = '';
    const pm = rawTitle.match(/（(P\d)[^）]*）/) || rawTitle.match(/\((P\d)/);
    if (pm) pri = pm[1];
    else {
      const bm = body.match(/\|\s*(P\d)\s*\|/);
      if (bm) pri = bm[1];
    }

    // 字段名：2026-12-17 格式整改后「自动化」→「测试方法」（标准五字段之一）
    const am = body.match(/\|\s*(?:自动化|测试方法)\s*\|\s*([^|\n]+)/);
    const autoStr = am ? am[1].trim() : '';

    // ★ 脚本名解析（2026-12-17 重写）：
    //   历史上有三种写法，逐版踩坑：
    //     v1  `` `([^`]+\.(?:js|py))` ``  要求反引号内**整段**就是文件名 →
    //          `order-status.js <单号>` / `wms.js plan-query --order X` 全失败
    //     v2  放宽到「反引号内取首个 xxx.js/py」+「裸写法取首个 xxx.js/py」
    //     v3（本版）格式整改把反引号全部去掉，格内变成
    //          **自动化**：order-status.js FLOW84800767
    //          **自动化**：flow-state-trace.js + wms.js sku-split
    //          **自动化**：box-dl-recon3.js（定位入口）+ box-dl-get.js（取文件）
    //          → 左边界不再是空格/半角括号（可能是全角冒号 `：`、`+`、`、`），
    //            而且**一条用例经常挂多个脚本**（原先只取第一个会丢依赖）。
    //   现在改为：在整格文本里做**全量** xxx.js / xxx.py 词元扫描，
    //   左右边界用 `[^\w.-]`（涵盖空格、全角标点、加号、顿号、括号），
    //   顺序保持出现顺序 —— `scripts[0]` 仍代表「主脚本」决定 type。
    const scripts = [];
    const pushScript = (name) => {
      if (!name) return;
      if (!fs.existsSync(path.join(E2E, name))) return;   // 只收真实存在的脚本
      if (!scripts.includes(name)) scripts.push(name);
    };
    for (const m of autoStr.matchAll(/(?:^|[^\w.-])([\w.-]+\.(?:js|py))(?=$|[^\w.-])/g)) {
      pushScript(m[1]);
    }

    // 显式映射优先：册子里写的是旧名/命令，或压根没写自动化行
    const explicit = EXPLICIT_SCRIPTS[id];
    if (explicit && explicit.length) {
      for (const s of explicit) {
        if (fs.existsSync(path.join(E2E, s)) && !scripts.includes(s)) scripts.push(s);
      }
      // 显式映射是唯一事实来源，去重后放在最前面（runScript 取第一个）
      scripts.sort((a, b) => {
        const ia = explicit.indexOf(a), ib = explicit.indexOf(b);
        return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
      });
    }

    const module = id.slice(0, 5);
    const group = GROUP[module] || 'Z';

    // 共享执行组：若该用例被 sharedRun 覆盖，则不单独跑脚本
    const sr = sharedRunOf(id);

    let type, stage, needs = [];
    if (DB_CASES.has(id)) {
      // DB 用例走 db-checks.js（纯查库，无浏览器），结论在 asserts 里
      type = 'db'; stage = 0;
      // ★ db 类型只跑 db-checks.js（一次性查库产出全部断言）。
      //   册里备注的旧命令（如 `order-status.js <单号>`）需要业务参数，
      //   留在 scripts 里会被执行器逐个跑，必然因缺参报「用法: ...」失败。
      scripts.length = 0;
      if (fs.existsSync(path.join(E2E, DB_SCRIPT))) scripts.push(DB_SCRIPT);
    } else if (!scripts.length && !sr) {
      type = 'manual'; stage = 0;
    } else if (scripts.length && ASSERT_SCRIPTS.has(scripts[0])) {
      // 有 asserts 产物的脚本：读断言判定（stage 0，不依赖上游采集）
      type = 'analyze'; stage = 0;
    } else {
      const deps = new Set();
      for (const s of scripts) {
        for (const d of (ANALYZE_DEPS[s] || [])) deps.add(d);
      }
      needs = [...deps];
      type = needs.length ? 'analyze' : 'ui';
      stage = needs.length ? 1 : 0;
    }

    cases.push({
      id, module,
      priority: pri,
      title: rawTitle.replace(/（P\d[^）]*）/g, '').replace(/\(P\d\)/g, '').trim(),
      group, type, stage,
      scripts,
      // 共享执行：同组用例只跑一次脚本
      sharedRun: sr,
      // 执行时实际要跑的脚本（sharedRun 优先）
      runScript: sr ? SHARED_RUNS[sr].script : (scripts[0] || null),
      // ★ 口径（2026-12-14 用户定）：「不需要人工核实就能操作的」都算可自动化。
      //   db 类型有 db-checks.js → 可执行；只有真正没脚本的才是 manual。
      //   excluded 是「有脚本但不在本册范围」，不进执行、不进统计。
      runnable: !EXCLUDED[id] && !!(sr || scripts.length),
      excluded: EXCLUDED[id] || null,
      needsArtifacts: needs,
      // 需要业务参数（如 pda-review-inpage.js 的 --order）时标记，
      // 订单号由执行器从 flow-state 产物动态取，不写死（每次运行都变）
      needsOrder: !!(sr && SHARED_RUNS[sr].needsOrder),
      // 分析型用例读产物的哪个数组来判定（同脚本多用例时必填）
      verdictField: VERDICT_FIELD[id] || null,
      // 同一产物里只认属于本条用例的断言 id（db-checks.js 一产物多用例必填）
      verdictIds: VERDICT_IDS[id] || null,
      // 同脚本覆盖多条用例时显式指定产物，防前缀匹配串味
      verdictFile: VERDICT_FILE_EXTRA[id] || VERDICT_FILE[id] || null,
      // 业务参数（同一脚本靠参数区分场景时必填）
      args: CASE_ARGS[id] || null,
      // 纯诊断脚本：只 print 不落盘，跑通即通过
      diagnostic: DIAGNOSTIC_SCRIPTS.has(sr ? SHARED_RUNS[sr].script : (scripts[0] || '')) || false,
    });
  }

  if (!cases.length) {
    console.error('未解析到任何用例，检查 Markdown 标题格式');
    process.exit(1);
  }

  // ★ 校验：共享同一 verdictFile 的用例，脚本参数必须完全一致（2026-12-15 加）。
  //
  // 为什么：MF-11-07（args=['C']）与 MF-11-18（args=null→all）都跑 alloc-match-test.js、
  // 写同一份 alloc-match-test.json。后跑的覆盖先跑的，且 all 里 B 场景（冷链测试货主
  // 下拉已空）抛错会让 C 不执行 → MT-1 变 skipped → 07 被前一条的产物误判成 ERROR。
  // **结论取决于执行顺序**是这类问题的典型症状，构建期就该拦住，不能等到判错才查。
  //
  // 白名单：确实需要不同参数、且各自有独立 verdictFile 的（见 VERDICT_FILE_EXTRA）。
  const byFile = new Map();
  for (const c of cases) {
    if (!c.runnable || !c.verdictFile) continue;
    const key = c.verdictFile;
    const sig = JSON.stringify(c.args || []);
    if (!byFile.has(key)) byFile.set(key, []);
    byFile.get(key).push({ id: c.id, sig });
  }
  const conflicts = [];
  for (const [file, list] of byFile) {
    const sigs = [...new Set(list.map(x => x.sig))];
    if (sigs.length > 1) {
      conflicts.push(
        `${file}\n        ${list.map(x => `${x.id} → args=${x.sig}`).join('\n        ')}`
      );
    }
  }
  if (conflicts.length) {
    console.error('\n❌ 同一产物被多条用例以不同参数消费（会互相覆盖，结论取决于执行顺序）：\n');
    conflicts.forEach(c => console.error('  ' + c));
    console.error('\n  修法：在 CASE_ARGS 里统一成同一组参数，或为各自指定独立 verdictFile。\n');
    process.exit(1);
  }

  const out = path.join(E2E, 'mf-manifest.json');
  fs.writeFileSync(out, JSON.stringify(cases, null, 2), 'utf8');

  // 统计
  const byGroup = {}, byType = {};
  for (const c of cases) {
    byGroup[c.group] = (byGroup[c.group] || 0) + 1;
    byType[c.type] = (byType[c.type] || 0) + 1;
  }

  // 实际执行脚本数：共享组算 1 次，独立用例各算 1 次
  // 注意：不能按脚本名去重。多条用例复用同一脚本（如 box-recon-final.py 被 4 条用）
  // 时仍需各跑一遍，按名去重会虚报省下的时间。
  const sharedNames = new Set(cases.filter(c => c.runnable && c.sharedRun).map(c => c.sharedRun));
  const independN = cases.filter(c => c.runnable && !c.sharedRun).length;
  const toRunN = independN + sharedNames.size;

  console.log(`\n生成 manifest: ${out}`);
  const nExcl = cases.filter(c => c.excluded).length;
  const nManual = cases.filter(c => !c.runnable && !c.excluded).length;
  console.log(`用例总数: ${cases.length}`);
  console.log(`可执行: ${cases.filter(c => c.runnable).length}` +
    ` | 范围外(excluded): ${nExcl}` +
    ` | 真正需人工: ${nManual}`);
  if (nManual) {
    console.log('  需人工用例: ' + cases.filter(c => !c.runnable && !c.excluded).map(c => c.id).join(','));
  }
  console.log(`\n按组: ${Object.entries(byGroup).sort().map(([k, v]) => `${k}=${v}`).join(' ')}`);
  console.log(`按类型: ${Object.entries(byType).sort().map(([k, v]) => `${k}=${v}`).join(' ')}`);
  console.log(`\n⭐ 实际执行脚本数: ${toRunN}（独立 ${independN} + 共享组 ${sharedNames.size}；若不共享需 ${cases.filter(c => c.runnable).length} 次）`);

  const shared = cases.filter(c => c.sharedRun);
  if (shared.length) {
    console.log(`\n共享执行组:`);
    for (const [name, cfg] of Object.entries(SHARED_RUNS)) {
      const n = cases.filter(c => c.sharedRun === name).length;
      console.log(`  ${name.padEnd(12)} → ${cfg.script.padEnd(24)} 覆盖 ${n} 条用例`);
    }
  }
}

main();
