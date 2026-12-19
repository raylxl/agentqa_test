# 质疑零风险档 Runbook（60~70 分钟）

> 版本：v1（2026-12-16）｜适用：标准/完整档需求，A/B 独立质疑 + 四道门禁 + 3 轮。  
> 定位：**只删重复阅读、工具调试和返工；不砍检查范围**。60~70 分钟是预算，不是承诺；轮3 若再发现新硬性，追加轮4 聚焦，不伪造绿。

## 0. 质量不变量（先读）

1. A/B 独立质疑不省，生成方不自证；
2. 基线 374 条不全量豁免，只豁免 W08 历史尾标；规则传播逐条判；
3. 四道门禁（lint 分章/成册、assemble、governance）一个不少；
4. 机检只前置，不替代 A/B 语义复核；
5. 轮1 全量、轮2 全量、轮3 聚焦；证书只在零新发现后签发（**唯一例外**：上轮硬性=0 时轮2 可按 §4 抽样——焦点清单＋diff 包＋抽样章，每 3 轮仍强制全量，硬性非 0 一律全量；不降断言强度/溯源/覆盖等价）；
6. 任何“省一轮”的提速都不进本档；
7. **覆盖等价门（coverage_parity）必须绿**：P0/P1 缺失、降级、同名断言变更、规则覆盖缺口未书面批准=硬性；轮3 零新发现 ≠ 覆盖等价；证书须含覆盖等价节。

## 1. 前置准备（开工前 5 分钟）

```bash
# 解析公司路径（占位符必须先解析成绝对路径）
python -X utf8 "{paths.Agent本体}/tools/agent_paths.py" ...

# 1) 预检自测（全部应 OK）
python -X utf8 "{paths.pipeline_assets}/scripts/challenger_preflight.py" --selftest
python -X utf8 "{paths.pipeline_assets}/scripts/snapshot_chapters.py" --selftest
python -X utf8 "{paths.pipeline_assets}/scripts/baseline_impact.py" --selftest

# 2) 基线规则影响清单（规则关键词按本需求写；示例见 references/baseline_rules_12.24.sample.json）
python -X utf8 "{paths.pipeline_assets}/scripts/baseline_impact.py" \
  --chapter-dir "<分章目录>" --rules "<rules.json>" --out "<运行目录>/_baseline_impact.md"
```

- 规则 JSON 每条 `{id,keywords,note}`；关键词要**具体**（如“出库打包箱数为空”），不要用“单仓/面单费”这类高频词，否则清单几百条不可用。
- 影响清单交门禁 A 逐条判“改/不改”；只豁免 W08 历史尾标，不豁免规则传播。

## 2. 阶段 1：预检硬门（7~10 分钟）

```bash
python -X utf8 "{paths.pipeline_assets}/scripts/precheck.py" \
  --book "<成册>" --chapter-dir "<分章>" --governance "<治理.json>" \
  --letters <拍板字母集> --strategy-card "<BRIEF>" --lint-warn
```

预检满配 **17 项** = 基础 14（lint 分章/成册、assemble、governance、challenger-preflight、provenance、coverage-parity、risk-id-align、anchor、R3、fix_regress、policy_key、amount_audit、r3_group）＋ 条件 3（`--seed` coverage-seed / `--assertion-rules` assertion-strength（2026-12-17 增） / 分章目录有 `_版本归属.json` 或传 `--version-manifest` 时自动挂的 version-module（`version_module_check.py`，2026-12-19 增））。

```bash
# 覆盖等价门（有上一版已签发册时硬门；新需求首版记 BLOCKED 跳过）
python -X utf8 "{paths.pipeline_assets}/scripts/coverage_parity.py"   --baseline-book "<上一版已签发册>" --new-book "<本轮册>"   --required-tags "Q1,Q2,...,Q18,3.1,...,3.9" [--approved "<批准.json>"]   --out-json "<运行目录>/coverage_parity.json" --out-md "<运行目录>/coverage_parity.md"
```

- P0/P1 缺失、降级、同名预期断言变更、需求规则覆盖缺口未书面批准=硬性；P2 缺失/标题措辞变更=提醒。
- `--approved` 只放用户书面批准条目（missing/changed/downgraded/rule_gaps）；无批准不得删/降 P0/P1。
- 无基线（新需求首版）记 BLOCKED 跳过，不得静默放行；证书须含「覆盖等价」节。

```bash
# 溯源门：每条 TC 判断依据必须含（源：…）；索引落 _provenance_index.md
python -X utf8 "{paths.pipeline_assets}/scripts/provenance_check.py" --book "<成册>" --no-write
python -X utf8 "{paths.pipeline_assets}/scripts/provenance_index.py" --book "<成册>" --out "<运行目录>/_provenance_index.md"
# 源块规范化（默认 dry-run；确认后 --write，自动备份）
python -X utf8 "{paths.pipeline_assets}/scripts/provenance_normalize.py" --book "<成册>"
```

- 硬性：无源/空源/不可识别；提醒：理解说明旧版本、多源块、非规范写法。
- 精确锚点（P2，可选）：`provenance_anchor.py --book ... --requirement ... --understanding ... [--interaction ...]`；默认 dry-run，`--check` 缺失即红；旧版本记 stale。
- 证书须含「溯源」节（`cert_gate --require-provenance`）；旧版本引用列入迁移/豁免记录。

- `challenger-preflight` 硬门检查：报价键/窗口重叠（新章）、W1、双结论、跨 TC 引用、册头统计、W08 新章。
- 硬性非零 → 先修分章源，修完重跑；**不带着硬性派 A/B**。
- 基线历史 W08 只报数量，不判硬性；新章 W08 必须 0。
- 记录预检耗时与硬性数；预检报告不进入 A/B prompt。

## 3. 阶段 2：源快照冻结（1 分钟）

```bash
python -X utf8 "{paths.pipeline_assets}/scripts/snapshot_chapters.py" \
  --chapter-dir "<分章>" --book "<成册>" --out "<快照根>/R1_<YYYYMMDD_HHMMSS>"
python -X utf8 "{paths.pipeline_assets}/scripts/snapshot_chapters.py" --check "<快照目录>" --live-book "<活源成册>"
```

- 快照复制 sA~sL + `_BRIEF.md` + `_治理.json` + `_footer.md` + `_PRE.md`/`_导言.md` + 成册；**不复制 `_assemble.py`**（其 BASE/OUT 指向活源，复制进快照会被 precheck 误执行并写活成册）。
- A/B 只读快照成册；锚点统一用 **TC 编号**，行号只作辅助。
- 修复代理改活源；活源是唯一事实源。快照与活源 sha256 不一致→该轮 A/B 结论作废，重新快照。

## 4. 阶段 3：轮1 全量 A/B（20~25 分钟）

- A/B 两 Agent 并行，读同一快照；prompt 里给快照路径 + manifest，不给活源路径。
- **启动权限与骨架先落盘（2026-12-18）**：检查员以**可写**权限启动——`opencode run --auto` 或 `codex exec -s workspace-write`，工作目录=线目录；**只允许写自己的报告文件**，不改分章/成册（A/B 仍只读快照）。开审 3 分钟内先落盘报告骨架（按章标题列空表），每审完一章追加写；只读启动实测让充值轮1 两名检查员写盘被拒、各耗满 25 分钟白跑。
- **硬超时按条数算（2026-12-18）**：`min(25, 8 + 条数/10)` 分钟（100 条→18 分，200 条→25 分封顶）；超时先收割已落盘报告，带快照＋已得结论续跑原代理，不重开、不新开轮次。
- **分片按上轮耗时（2026-12-18）**：上轮单个检查员实际耗时 >12 分钟 → 本轮按 TC 数均衡分片（2~3 片），每片各派独立 A/B 读该片全文；条数 >150 只是参考，不再当唯一阈值（空仓 190 条未分片，B 单跑 18~23 分钟）。
- **零硬性轮次抽样（2026-12-17 用户批准）**：上轮 A/B 硬性合计=0 时，本轮 A/B 只读「焦点清单＋上轮修复 diff 包＋抽样章全文」；抽样由 `challenge_focus_gen.py --sample 0.1 --seed <n>` 出清单（章数=ceil(章数×比例)、至少 1 章，种子写进清单）；**每 3 轮强制一次全量**（轮3/轮6…不抽样），硬性非 0 一律全量。只减阅读量，不降断言强度/溯源/覆盖等价。
- A：需求原文逐句/拍板 Q1~Qn 反向映射/方法论/三矩阵/优先级合理性；
- B：R2 零污染/W1/双结论/未核实锚点/R7 自包含/R8 指代/R12 列表导出/金额验算。
- 合并成一份带锚点清单：`{id,severity,file,tc,snippet,fix,source,disposition}`；先跑 `fix_pack.py` 验锚点，红=禁派发。
- **告警当轮定性（2026-12-18）**：每条告警必须填 `disposition`（升硬性当轮修／批准并写 `_approved.json`＋理由／列为下轮必查焦点）；`fix_pack.py` 头部输出「未定性告警 N 条」并打 `[黄]`，`--strict-warnings` 时 N>0 退出 2。禁止"留作告警"进下一轮（告警跨两轮升级实测多出 27:56）。
- 清单 >30 项或跨 ≥4 文件→按文件分 2~3 个修复代理；同文件串行，公共文件归一组。
- **子会话登记（2026-12-18）**：派完 A/B/修复/闭包/清单生成子代理，把其会话 id 追加进 `<线目录>\_subagents.jsonl`（每行 `{"sid","title","round","role","ts"}`，role=A/B/fix/closure/gen）；`round_drive.py` 会从 `_logs_*.txt` 头部 `session id:` 自动补登。

## 5. 阶段 4：轮1 修复（15~20 分钟）

```bash
# 机械项先由脚本改（三类确定性改写；其余留代理）
python -X utf8 "{paths.pipeline_assets}/scripts/assertion_fix_apply.py" \
  --pack "<线目录>/_fix_round1.jsonl" --chapter-dir "<分章>" --out "<线目录>/_fix_round1_apply.md" [--dry-run]

# 修复代理交稿前硬前置（零硬性才回交）
python -X utf8 "{paths.pipeline_assets}/scripts/fix_regress.py" --book "<成册>" --chapter-dir "<分章>" \
  --brief "<BRIEF>" --footer "<_footer.md>"
python -X utf8 "{paths.pipeline_assets}/scripts/challenger_preflight.py" \
  --book "<成册>" --chapter-dir "<分章>" --no-write
# 重组装（sA~sL 用分章目录 _assemble.py；标准 NN_ 用 assemble.py）
python -X utf8 "<分章>/_assemble.py"
# 章内门（每次重组装都跑）；跨章门（coverage-parity/policy_key_scan）每次全量，不省
python -X utf8 "{paths.pipeline_assets}/scripts/precheck.py" ... --lint-warn
```

- **机械项自动改写（2026-12-18）**：`assertion_fix_apply.py` 只做三类确定性改写——缺省出处的日志字面量→标准句（按发起时刻前后 10 分钟取整行原文、关键字转测首日现场核实）、金额千分位/小数位规范化、`risk_id` 对齐 `_治理.json` 的 `tc_risk_map`；逐条备份→改写→现组装预览册跑 `fix_regress`＋章内 lint，任一红回滚该条。实测修复 12~70 秒/项（空仓 50 项 10:13、销项 25:43），机械项交给脚本，代理只做语义项。
- **一条命令推进（2026-12-18）**：`round_drive.py --dir "<线目录>" --round N` 按文件存在推进（A/B 报告→`fix_pack`→机械改写→打印派发→修复 `.exit` 齐后跑**一次** precheck→打印闭包提示词→闭包齐后出下一轮焦点清单），每步一行"做了什么/还缺什么"；幂等，可反复跑。
- **自检门去重（2026-12-18）**：轮内只跑 `precheck`（内含四道门禁）；`gate_all.py` 只在末轮与交付前各跑一次；precheck 与 gate_all 前 4 项重复，别叠加跑。
- **不要**在快照目录内运行 `_assemble.py`/precheck 的 local assemble；快照只读。
- 重组装后核对总条数/P0~P3/失效/有效与预期一致；不一致立即停。
- 修复后重新快照 R2，轮2 A/B 只读 R2。

## 6. 阶段 5：轮2 全量 A/B（15~20 分钟）

- 同阶段 3，对象 R2 快照；轮2 必须全量，不得只核改动条——**例外**：轮1 硬性合计=0 时按阶段 3 的抽样口径（焦点清单＋diff 包＋抽样章；每 3 轮仍强制全量）。
- 轮2 修复同阶段 4；修完重跑 fix_regress + preflight + 章内门（跨章门每次全量）。
- 记录轮1/轮2 硬性数、修复数、新增条、净耗时。

## 7. 阶段 6：轮3 聚焦 + 证书（8~12 分钟）

- 轮3 只核：轮2 新增/改动条 100% 覆盖 + 上轮违例闭环 + 新撞车；不做第三轮全量。
- 零新发现→生成证书骨架（脚本默认严格：仍含 `{待填}`/`{ n }` 就 RED、不落盘、exit 1；骨架步显式加 `--allow-placeholders`）：
```bash
python -X utf8 "{paths.pipeline_assets}/scripts/cert_report_gen.py" \
  --book "<成册>" --governance "<治理.json>" --timeline-id "<册名>" \
  --out-cert "<证书>" --out-report "<报告>" --allow-placeholders
# 填完结论后必须用默认严格模式再跑一次（去掉 --allow-placeholders）；exit 0 才算交付完成
python -X utf8 "{paths.pipeline_assets}/scripts/cert_report_gen.py" \
  --book "<成册>" --governance "<治理.json>" --timeline-id "<册名>" \
  --out-cert "<证书>" --out-report "<报告>"
python -X utf8 "{paths.pipeline_assets}/scripts/cert_gate.py" "<成册>" --require-precheck-fields --require-rounds --require-coverage-parity --require-provenance  # 首版加 --first-version 并在证书注明“首版无基线”
python -X utf8 "{paths.pipeline_assets}/scripts/cert_audit.py" "<成册>" --chapter-dir "<分章目录>" --require-claims  # 声称真实性抽检（声称 TC 存在性/条数与优先级对账/轮次复核；新册修复记录零 TC 声称即红=退回补证）；交付步骤必跑
```
- **骨架只是半成品**：带占位符的文件不得留在交付目录；填完不重跑严格模式=本步未完成。计时阶段标签按实际产出写——只签发证书写「证书签发」，真产了 XMind/xlsx 才写「三格式交付」。
- 证书必须含「预检结果」（17 项满配，写明本次实跑项数/命中/清零/挂账）、「质疑轮次」（轮1 全量/轮2 全量/轮3 聚焦；`--require-rounds` 机检 ≥3 轮且含全量轮）、「覆盖等价」「溯源」；逐条声称的整改须真实存在，由 `cert_audit.py` 独立抽检（声称 TC 存在性/条数优先级对账/轮次）——红=退回补证。
- 轮3 仍有新硬性→追加轮4 聚焦；不得把“轮3 有新增”写成收敛。
- **每轮收尾写 `_质疑轮次账.md`**（快照／门禁 A、B 硬性与告警／修复清单／自检／复核／闭环硬性）；交付时 `cert_gate.py`、`cert_audit.py` 的输出分别落盘为线目录 `_cert_gate.log`、`_cert_audit.log`。下一轮生成前 `gen_fingerprint.py check` 以「末轮闭环硬性 0 ＋ `_cert_gate.log` 退出 0」作为可跳过重审的条件之一，缺账或判不出一律按需重审。

## 7.5 计时打点（timeline_mark v1.12，2026-12-18）

- **每会话用自己的 id，不要统一加前缀**：OpenCode 宿主下 `timeline_mark` / `gen_start` / `_assemble` 命令**不再统一加 `ZCODE_SESSION_ID=<主会话>`**——每个会话用自己的会话 id 打点（OpenCode 子会话 id 以 `ses_` 开头，工具守卫不拦），净耗时才能取到该会话自己的回合区间与工具行。统一前缀把多线并进压成同一会话 id，净耗时直接铺满墙钟（三线同 id 的成因）。
- **子会话登记**：派完 A/B/修复/闭包/清单生成子代理，把会话 id 追加进 `<线目录>\_subagents.jsonl`（每行 `{"sid","title","round","role","ts"}`，role=A/B/fix/closure/gen）；`round_drive.py` 从 `_logs_*.txt` 头部 `session id:` 自动补登，已登记的不重复写。
- **收段带 `--children-file`**：`timeline_mark.py end --phase <阶段> --round <轮次> --children-file "<线目录>\_subagents.jsonl" --artifact "<已落盘产出>" --evidence "…"`；工具按轮过滤（相等或后缀匹配），只计与该段有交集的子会话区间与活动行。时间线 `--round` 写完整标签（如 `优化后·质疑轮N`，compare 按前缀归轮），`round_drive.py` 带 `--round-prefix "优化后·"` 让登记的 `round` 与之一致。
- **收段纪律两条**：①**产出先落盘再 `end`**——v1.12 起 `--artifact` 指向的文件不存在会退出 1 不落盘，文件修改时间晚于收段会打 `[RED] 产出晚于收段`；②**起段不要叠在上一段里**（工具会把起点抬到上一段结束），不要再手工提前 `begin`。

## 8. 时间预算（60~70 分钟）

| 阶段 | 动作 | 预算 |
| --- | --- | ---: |
| 1 | 预检 17 项满配 + 基线影响清单 + 覆盖等价 + 溯源索引 | 8~13 分 |
| 2 | 快照 + sha256 | 1 分 |
| 3 | 轮1 全量 A/B（并行） | 20~25 分 |
| 4 | 轮1 修复 + 重组装 + 门禁 | 15~20 分 |
| 5 | 轮2 全量 A/B（并行） | 15~20 分 |
| 6 | 轮2 修复 + 门禁 | 8~10 分 |
| 7 | 轮3 聚焦 + 证书 | 8~12 分 |
| **合计（成熟册挑战档）** |  | **70~85 分** |
| **合计（从零生成档）** |  | **90~105 分** |

- 预检/修复/重组装不计轮；轮3 后追加轮4 的，预算另加 10~15 分。
- 首次跑完记录“预估 vs 实际”；偏差 >10 分钟回写本 runbook。

## 9. 已修工具盲区（2026-12-16）

- `fix_regress.py`：分章 glob 由 `[0-9][0-9]_*.md` 改为 `*.md` 排除 `_`；章头正则支持中文数字 + 尾标；否则 12.24 的 sA~sL 静默跳过。
- `R3_scan.py` / `anchor_check.py`：`--chapter-dir` glob 改为 `*.md` 排除 `_`；否则 sA~sL/01_ 都读不到。
- `challenger_preflight.py`：通用分章 glob、W08 新章按 TC 前缀可配、双结论只算一次、`--out-dir` 防污染快照。
- `snapshot_chapters.py`：不复制 `_assemble.py`，避免快照内组装写活源；manifest 记录成册 sha256。
- `precheck.py`：新增 challenger-preflight/provenance/coverage-parity（13 项）；`--selftest` 已含。
- 证书/报告：预检项数由 12 改 13（证书模板与 `cert_report_gen` 文案同步）；`cert_gate --require-coverage-parity`/`--require-provenance` 要求证书含覆盖等价/溯源节。
- `coverage_parity.py`：新增覆盖等价门；P0/P1 缺失/降级/断言变更/规则缺口未批准=硬性；批准 JSON 显式登记；无基线记 BLOCKED。
- `provenance_check.py`/`provenance_index.py`/`provenance_normalize.py`/`provenance_migrate.py`/`provenance_anchor.py`：溯源门、索引、规范化、旧版本迁移台账、精确行号锚点；无源/不可识别=硬性；旧版本/多源块=提醒；规范化/锚点默认 dry-run。
- `quality_dashboard.py`：四维质量看板（机械/语义/覆盖/溯源）；总体红=不可交付；`--selftest` 已含。
- `exemptions_ledger.py`：统一豁免/批准台账（coverage/provenance/W08）。
- `coverage_parity.py`：新增 `--required-tags/--requirement` 需求条款落位门；`--approved` 支持 required_gaps。
- `challenger_preflight.py`：新增 `--w08-baseline`，W08 新增尾标按基线 diff 判硬。
- `snapshot_chapters.py`：新增 `--live-book` 活源漂移校验。
- `timeline_mark.py`：begin 打印改为实际 row ts，避免同回合 backdate 误导。

## 10. 校准记录（2026-12-16，477 册）

- `challenger_preflight.py --selftest`：5 夹具通过（撞车/W1/双结论/跨引用/册头）。
- 477 册预检：报价定义 216、**硬性 0**、提醒 1（PKG-12 报价窗短日期未解析）；脚本级 **1.15 秒**；precheck **11 项 9.78 秒**（扩到 13 项前的实测；13 项未重测，不含 A/B）。
- `fix_regress` 477 册：硬性 0、告警 4（BILL 机制括号，历史）。
- `baseline_impact` 8 条示例规则：命中 59 条（示例规则已收窄；实际按需求写具体关键词）。
- 覆盖等价门（当前已签发册 vs 461 复跑册）：跨版对比为红（缺失 P1/P2、降级、同名预期断言变更、规则缺口），证明 461 不能替代已签发册；自比 461 vs 461：0 硬、覆盖等价。**已签发册在 2026-12-16 被另一会话持续更新（477→478→479），具体数字以运行时文件为准**；覆盖门不锁死数字，只看未批准硬性。
- 结论：预检可切硬门；A/B 仍全量，不因预检绿而减轮；覆盖等价门红时先补 P0/P1 或取书面批准，不得以“轮3 绿”收口。
- 需求条款门（required-tags）：已签发 479 自比缺 **Q4/Q8/Q18**；461 自比缺 **Q4**；基线规则门示例缺 **Q6**。这些是“标签未落位”的真实缺口，须补 TC 或在 `_exemptions.json` 登记批准。

## 11. 回滚/升级

- 预检误报：先用 `--warn-only` 校准；误报进 allowlist 并写脚本头注释，校准到 0 误报再切硬门。
- 快照与活源不一致：作废该轮 A/B，重新快照；不要手工合并快照。
- 门禁工具债新发：记录到本 runbook §9，修复后重跑 477 回归。
- 用户新增拍板：先回写理解说明/清单，再重跑预检；不把新拍板塞进修复代理口头传。
