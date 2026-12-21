---
name: usecase-pipeline
description: 用例流水线编排壳——编排 L1 设计方法驱动的生成、独立质疑、修复收敛和证书签发；步骤编号为流水线内部标签，不定义测试执行生命周期。本目录提供 BRIEF、矩阵、证书和组装资产。
---

# 用例流水线（编排壳·2026-11-06 拆分版）

**拆分（用户拍板"拆"）**：生成与质疑分离，互相独立——
- 生成方＝`usecase-generator`（按 L1 经典方法与覆盖正本设计；阶段编号为流水线标签，不定义 L6 执行阶段）；
- 质疑方＝`usecase-challenger`（独立覆盖质疑与证书；阶段编号为流水线标签，不覆盖 L6/L7 实际流程）；
- 本技能＝**编排壳＋资产宿主**，不再自带工序。


## ⛩ 宿主软闸（无 hooks 宿主必做·2026-12-02）

> 细则=《宿主软闸工序包_v1.md》（Agent本体/宿主适配/；手艺包分发版在 05_宿主适配/）。ZCode 有自动闸时以自动闸为准；本技能不涉及的条目跳过。

- **正本拦截**：改「组装正本」前确认不在白名单；只改分章源，改后跑组装校验（=block_master_edit）。
- **改后重读**：改标准/配置/正本后重读受影响文件；重启级配置（cli/config.json、hooks、MCP）提醒用户重开会话（=reread_reminder）。
- **拍板对账**：写报告/收尾前回查《呈报-拍板台账》与《当前余项清单》两节（=paiban_ledger_reminder）。
- **记忆守护**：写 MEMORY.md 后跑 `memory_health_check.py --full`，红/黄当场处置（=memory_guard）。
- **计时打点**：按《计时与时间线规范》记起止；无脚本宿主用对话内北京时间戳自记（=activity/turn 钩子）。

## 触发与编排

| 指令 | 动作 |
| --- | --- |
| "生成用例 / go / 开始生成 / 重跑生成" | ①generator 全流程 → ②**自动接** challenger：**预检（只报）→轮1 全量 A/B→修复→轮2 全量 A/B→修复→轮3 聚焦→证书（≥3 轮）** → ③停，交付待指令（出口门=`scripts/cert_gate.py <成册> [--require-precheck-fields]` 退出码 0=完成证书在；2026-11-19 立，堵宿主降级下"门禁全绿即交付、质疑被跳过"） |
| 只说"生成/重跑生成"（不质疑） | 仅 generator；产出移交清单留在案，提醒用户后续质疑 |
| "检查 XX 册 / 质疑 / 复检 / 跑门禁 / 出证书" | 仅 challenger（输入=已有成册+理解说明；无移交 BRIEF 时按"规划缺省"处理并注明） |
| 有 WB/外部用例 | 质疑收敛后转 `usecase-external-compare`（横向互补） |
| 交付指令 | XMind=`md-to-xmind-v2` 技能三步全绿；Excel=`md2xlsx_v1.py` |

**⏱ 计时（《计时与时间线规范》·2026-11-25 接入）**：生成段、质疑段由 generator／challenger 各自打点（见各自技能 ⏱ 节）；**交付指令**由本壳打 `deliver` 段——XMind／Excel 重出之前 `python -X utf8 "{paths.Agent本体}/tools/timeline_mark.py" begin --id "<册名>" --phase deliver --actor usecase-pipeline`，三格式齐、比对差异=0 之后 `python -X utf8 "{paths.Agent本体}/tools/timeline_mark.py" end --id "<册名>" --phase deliver --actor usecase-pipeline --artifact "<xlsx/xmind 路径>" --evidence "三步全绿·差异=0"`（`{paths.Agent本体}` 先解析成绝对路径；被打断／交付前停机同样先 end），工具打印的 `⏱` 行原样转述给用户；整段漏记只能 `miss --id "<册名>" --phase deliver --reason "…"` 如实申报。`go` 流程宣布"完成、交付待指令"之前跑 `python -X utf8 "{paths.Agent本体}/tools/timeline_mark.py" status --id "<册名>" --upto deliver`，退出码非 0（有起而无终／必经段缺计时）先处置再宣布——漏记只能 `miss` 如实申报，禁补造耗时。**整轮标签（§十六 前后对比需求）**：12 月采集生成验收类需求，`deliver` 段起止都带整轮标签——基线轮 `--round "基线"`、优化后轮 `--round "优化后"`。

**轻量档短路（2026-11-11，治理标准§1.1）**：接收卡判**轻量档**的需求，编排自动降级——generator 照常但聚焦（章≤3、简化 BRIEF：策略卡+风险清单+档位必留，三矩阵可并为一张交叉表）；challenger 降为**一次聚焦复核**（红线全量+四源抽查+P0123 审计，免全量独立重推导），收敛即签发证书（证书注明"轻量档"）；执行集默认冒烟+变更集。标准/完整档流程不变。档位来源=requirement-qa-loop 阶段⓪.5 的接收卡，无接收卡按标准档走并提示补卡。

**质疑轮次下限（2026-12-14）**：标准/完整档 **≥3 轮＝2 全量＋1 聚焦**；轮3 必须 100% 覆盖轮2 新增/改动条＋上轮违例闭环；轮3 后仍有新增/改动→追加轮4 聚焦；首次/大改建议 4 轮。**轻量档**按上节"一次聚焦复核"为例外（证书注明"轻量档"）。预检/修复/重组装**不计轮**；每轮修复后先跑 `precheck.py`＋四道机器门禁（lint 分章/lint 成册/assemble/governance），再开下一轮 A/B。

**零风险档（2026-12-16）**：标准/完整档另按零风险档运行手册执行（内部运行手册，未随包；口径=预检 17 项（含 challenger-preflight、risk-id-align、coverage-parity、provenance，及有 `_版本归属.json` 时自动挂的 version-module 条件门）硬门→源快照→轮1 全量 A/B→修复→轮2 全量 A/B→修复→轮3 聚焦+覆盖等价+证书；A/B 只读快照、修复改活源；只删重复阅读/工具调试/返工，不砍基线全量、独立质疑、四道门禁）。**轮3 零新发现 ≠ 覆盖等价**；P0/P1 缺失/降级/断言变更未书面批准=硬性，证书须含覆盖等价节。

**增量重审（2026-12-18）**：复跑/迁移重审起段先跑 `scripts/gen_fingerprint.py check --dir <本轮线目录> --prev <上一轮线目录>`（内部脚本，未随包）——只有"章与全局输入指纹未变 + 上一轮证书有效 + 上一轮轮次账末轮硬性 0"的章才可跳过重审；任一条判不出按需重审（宁可多审）。

## 治理与阶段门（2026-11-11）

新需求治理 JSON 是风险、执行集和阶段状态的唯一机器正本；策略卡、BRIEF、证书、Excel 均为派生视图。设计/验证阶段允许 readiness=`awaiting_environment`；execution 阶段必须 readiness=`ready` 并对齐 dispatch 计划集；closed 阶段逐风险登记处置与责任人。新需求经典设计方法以 L1《通用用例设计标准》§22 为正本；执行期参考旧 §6 是历史迁移附录。历史八册仅由受信 allowlist/调用参数授予豁免。

## 资产（共享，两方引用）

- `assets/matrices.md`——三矩阵模板（generator 规划用；challenger 另自建一版对照）；
- `assets/certificate.tpl.md`——九项尺子证书模板（**challenger 签发**）；
- `scripts/assemble.py`＋格式转换工具；通用组装引擎=`../usecase-generator/scripts/assemble_universal.py`（本体与手艺包均为该相对布局）；其他物理形态使用需求侧轻量组装配置（见 generator §3）；
- **脚本随包范围（2026-12-18 重投影）**：本包随附 `assemble/cert_audit/cert_gate/convert_h2v/governance_manifest/gate_all/snapshot_chapters/anchor_check/R3_scan/amount_audit/r3_group/policy_key_scan/fix_regress/coverage_seed_check/assertion_strength_check/coverage_parity/version_module_check/provenance_check/fix_pack/challenge_focus_gen/round_drive/assertion_fix_apply/assertion_checklist_gen/gen_scaffold_generic.py`；以下脚本绑定内部物流/主体词或内部绝对路径，属内部资产**未随包**：`precheck.py`、`challenger_preflight.py`、`gen_fingerprint.py`、`brief_card.py`、`cert_report_gen.py`、`book_index.py`、`baseline_impact.py`、`quality_dashboard.py`、`exemptions_ledger.py`、`provenance_anchor/migrate/map/index/normalize.py`、`deliver_derive.py`。用外部脚本替换时按本节同名同参约定接入；缺件记 BLOCKED，不静默跳过；
- 公司白名单（历史豁免需求 ID/历史分章目录/归档默认根）＝`公司包/agent-company.json`（解析顺序：`AGENT_COMPANY_CONFIG` → 包根 `公司包/` → workspace `.zcode/`；机器级覆盖 `agent-company.local.json`；工具=`Agent本体/tools/agent_paths.py`）「白名单」节，assemble/governance/universal/archive 脚本自加载（2026-11-13 参数化，等价性由 param_check 快照守护；缺配置=空集/降级路径）。

## 沿用硬规则（对两方同效）

必停点：理解说明未决项/标准外问题/吸收或标准变更/交付前，一律对话内逐条拍板不用选择框；判断依据内嵌出处；金额不补零、举例禁 0 结尾；转测校准句式；标准文件只增不覆盖且改动必经用户确认。
