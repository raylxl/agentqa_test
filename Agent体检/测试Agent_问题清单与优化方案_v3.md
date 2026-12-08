# 测试 Agent（agentqa_test）问题清单与优化方案 v3

- **建立**：2026-12-03（v3 为**现行版**，替代 v1、v2；二者已移入 `历史版本\20261203_方案v1v2\`，仅供追溯）
- **性质**：问题盘点 + 优化方案（**非标准正本**；标准正本在 `公司包\标准体系\`）
- **基线**：《测试Agent全量体检报告_v1》（2026-11-20，15 项发现）
- **方法**：逐条复核磁盘现状（不采信文档自述）+ 2026-12-02/03 实测 + 对 v1/v2 的逐项复核
- **一句话结论**：基线 15 项 → **已修 8、部分修 1（H-1 内容裁定）、仍开 6**；**沿用 v1 已登记 11 项（经数据修正）**；**新增 1 项（P1-7，从 H-1 拆出）** —— 合计 **18 项待办，按 16 个编号组织**。v2 把沿用的 11 项写成"本轮新发现"、把 P1-3 标题残留 566 MB、把 gen_inventory 的真源搞反、C1 回退漏掉 loose objects、C2 混写"脱跟踪/物理迁移"、批次时序倒置，v3 逐条改正。

---

## 0. v2 → v3 修订说明

### 0.1 为什么没有"拍板项"

v1 已把"方案评审"和"系统运行时硬规则 8（重启级/外发级先拍板）"分开，v2 沿用，v3 继续：**执行前不设悬空拍板项**。有 6 个真实分叉，v3 给默认决定并写明前置校验，执行前一句话即可单独回退，不影响其余工作流。

| # | 分叉 | v3 默认决定 | 回退 |
|---|---|---|---|
| 1 | P0-5 业务资产留还是迁 | **先复制、后脱跟踪、暂不物理移动**：复制到 `total-case-library` → `git rm -r --cached` → 原位保留；物理移动须先过"路径引用清单"（§5.C2） | 一句话改为"过渡期保留"，只清产物，P0-5 结论改写 |
| 2 | 宿主全接还是分层 | **能力分层**：ZCode 原生 hooks、Claude 真机验收、其余软闸档；DSH 先探测再决定 | 一句话改为"只保 ZCode + Claude" |
| 3 | 质量指标做多少 | **先做可算集**（四态/通过率/覆盖率/spec 沉淀/复测）；逃逸/漏测/假 PASS 标 N/A；**接数据源列为后续事项，不计入 18 项** | 一句话改为"先接一站式缺陷源再出表" |
| 4 | 沙箱是什么 | **分发包快照**（不是 clone）；另建真 clone 才做逐文件对比 | 一句话改为"重建为 clone 再比" |
| 5 | C1 回退怎么留 | **复制整个 `.git/objects`（pack + loose）**；`bundle --all` 只当可达历史备份，不当 gc 回退 | 一句话改为"不动 `.git`，只做只读分析" |
| 6 | P1-7 两版口径谁对 | **分场景记录，不二选一**：短数字单号与完整 ID 分别实测、分别登记；SKILL.md 写清两种输入的行为差异 | 一句话改为"按公司包版/本体版择一"，并补判据 |

### 0.2 v2 勘误（本版已改，均可磁盘复核）

| # | v2 写法 | 问题 | v3 处理 |
|---|---|---|---|
| 1 | §1 "本轮新发现 **11**（P0-1~P0-5、P1-1~P1-3、P1-6、P2-2、P2-4）" | 这 11 项**全部是 v1 已登记的编号**（P2-2=v1 P2-3、P2-4=v1 P2-5，其余同编号），没有一项是 v2 新发现；真正新增只有 P1-7 | 改为"沿用 v1 已登记 11 项（经数据修正）"+"新增 1 项 P1-7"；增量叙事重做（§1） |
| 2 | §4.1 P1-3 标题 "**`.git` 566 MB 垃圾**" | 与 §1/§3 的 568.10 MiB 混用；v1 的 566 MB 是旧数 | 全文统一 **568.10 MiB**（§1/§3/§4.1/§6） |
| 3 | §0.2 第 7 条批评 v1 "4+13+4=21" | v1 原文"共 17 项待办"是 13+4，"已修 4"本就不计入待办；真正错误是"基线 15 − 已修 4 = 11 ≠ 13" | 批评点改为"基线账对不上"（§0.3） |
| 4 | v1 "26 种 login/部署入口" vs v2 "18 个 login 类文件" | 差异无解释，且 v2 也没逐项枚举 | 注明：26 是 v1 未逐项枚举的粗数，18 是 v3 按文件逐项计数；两者口径不同，v3 采用 18 并保留 26 为 `legacy`（§4.2 P1-5） |
| 5 | §5.F `gen_inventory.py` 以 `rewire.py:hook_templates()` 为"仓内唯一真源"，`~/.zcode/cli/config.json` "只作部署检查、不作生成源" | README 由模板回填、`--check` 再拿 README 比模板——自产自销；真正生效的运行时 config 不参与比对，磁盘漂移检测不到 | 真源改为"**磁盘实际 + 运行时 config**"；`hook_templates()` 降为期望状态参照；`--check` 比对三方（磁盘 / 运行时 / README）（§5.F） |
| 6 | §5.C1 回退只 `cp .git/objects/pack/*.{pack,idx,rev}` | 文档自己记有 2,394 个松散对象 / 51.27 MiB，unreachable 可能在 loose 里；`*.rev` 无匹配时 cp 报错 | 改为 `cp -a .git/objects/ <归档区>/20261203_git_pack/objects/`（pack + loose 全量），去掉 `.rev` 通配符（§5.C1） |
| 7 | §5.A " `--auto` 纳入 6 宿主"但"改"部分只把 `detected_hosts()` 改一行环境变量 | 该函数现只有 4 个宿主且无 `.dsh`/`.zcode`，改环境变量不会让宿主列表变 6 个 | 明确拆成两步：①补 `.zcode`/`.dsh` 到宿主列表；②改路径为 `CLAUDE_HOME`/`ZCODE_HOME`（§5.A） |
| 8 | §5.H P1-7 "各跑一次、记录命中数"即验收完成 | 没定义"哪版正确"的判据，写一行记录就能过；且两版可能描述的是不同输入 | 补判据：短数字/完整 ID 分别跑，比对 SKILL.md 声称的命中数与实际；若两版各自对各自输入正确，则写清场景差异，不二选一（§5.H） |
| 9 | §5.C2 "默认迁出到 `total-case-library`；迁完 `git rm -r --cached`" | 把"物理迁移"与"只脱跟踪"混写；路径被脚本/技能/台账引用，物理迁移会断链；违反"不动业务正本"总原则 | 默认改为"**复制 + 脱跟踪，原位保留**"；物理迁移前置"路径引用清单"，并加迁移后全库路径回归验收（§5.C2） |
| 10 | §6 批次 4 只依赖批次 1，F 在批次 3 却把 P2-1 拆到批次 4；C1 gc 在批次 1 但 count-objects 从批次 2 起才记录 | 同一工作流后半截可先于前半截完成；gc 效果未在当批验证 | 批次改为串行链 1→2→3→4；F 全量移入批次 3；gc 验证留在批次 1；G 分期明确标注 `G(P0-3)` / `G(P2-x)`（§6） |

> 附：v2 自身已修正的 v1 错误（259h→159h、102 个 `_images`→0、P2-6 误报销账、凭证 3→2+1 骨架、锁进程已死、bundle 路径正确化、launch 8→17、沙箱非 clone、png 17→18）在 v3 中保留，不再逐条重述。

### 0.3 历次拍板项的最终归宿

| # | 曾经的拍板项 | v3 最终决定 | 依据 |
|---|---|---|---|
| 1 | 质量指标口径 | **双口径并排**（需求线 + 用例数），先做可算集；逃逸类 N/A 待接源；接源列后续事项 | 发起人拍板 2026-12-03；v2 补数据可得性；v3 补"接源不算待办" |
| 2 | 3.4 GB 迁移 rar | **删除外层 rar**；nested `1_workspace`/`3_zcode_userdata` 含凭证，校验后移出/删除 | 发起人拍板 + SHA256SUMS 19 行可校验 |
| 3 | 主宿主选谁 | **无主宿主 + 能力分层**：ZCode 原生 hooks；Claude 待验收；其余软闸；DSH 先探测 | v2 修订（v1"全接 6 宿主"不可落地） |
| 4 | 是否重写 git 历史 | **不重写**；`git gc --prune=now`；gc 前复制整个 `.git/objects` 作真回退 | 6,842 unreachable，可达仅 29.1 MB；bundle 不含 unreachable |
| 5 | 仓库边界 | **复制 + 脱跟踪，原位保留**；物理迁移须先出路径引用清单；agent 仓最终只留标准/流程/工具 | v3 修订（v2"直接迁出"未评估路径断链） |
| 6 | 三份副本角色 | 正本 / **分发包快照** / 冷备份 三分 | v2 修订（沙箱不是 clone） |
| 7 | 归档保留期 | 30 天；新增 `cleanup_archive.py --check` 到点检查 | v2 补机制（v1 只有一句话） |
| 8 | 质量指标数据源 | **先做可算集**；逃逸/漏测/假 PASS 接一站式/ISS 后再出，暂 N/A | v2 新增默认（避免"不新增填报"假承诺） |

---

## 1. 结论摘要

**基线 15 项**：已修 8（H-2/H-3/M-1/M-3/M-4/L-4/L-5/L-6）、部分修 1（H-1 物理已修、内容裁定拆为 P1-7）、仍开 6（M-2/M-5/M-6/L-1/L-2/L-3）。**沿用 v1 已登记 11 项**（P0-1~P0-5、P1-1~P1-3、P1-6、P2-2、P2-4，经数据修正）。**新增 1 项**（P1-7）。**合计 18 项待办，按 16 个编号组织**（P1-4 合并 M-2/M-6，P1-5 合并 L-2/L-3）。

**最贵的四件事**（都不是"再写一份标准"能解决的）：

1. **宿主闸门只覆盖 ZCode** —— ZCode 8 个 hook 是唯一原生自动闸；Claude 的 `ensure_claude_hooks` 已写未启用；WorkBuddy/Codex/CodeBuddy 无 hooks 插槽；DSH 是 DeepSeek harness（bundles/plugins，无 skills/hooks 面）。v1 的"六宿主全接"按现设计落不了地。
2. **`.git` 的 568.10 MiB 是垃圾**（v1 记 566 MB；可达对象仅 2,611 / 29.1 MB；unreachable 6,842）—— 一次 `gc --prune=now` 可回收；但 `bundle --all` 不含 unreachable，不能当 gc 回退。
3. **质量侧零度量** —— AiTest 42 份 md 无漏测率/召回/缺陷密度/逃逸率成表；工时下限实测 ≈159h（v1 写成 259h）；逃逸/缺陷无结构化取数源。**本版只建口径与可算集，"证明更快/更准"仍需接数据源，列为后续事项。**
4. **仓库混入 87 个非 agent 文件** —— 业务资产与执行产物让"两仓制"做不干净；v3 默认"复制 + 脱跟踪、原位保留"，物理迁移须先过路径引用清单。

**总原则**：只动**工具层与治理层**，不动任何业务正本（标准体系 / 需求文档 / 用例 / 台账 / 采集器与执行器逻辑）。**路径也是正本的一部分**——迁出业务资产前必须先出路径引用清单。所有改动带 `--check`/`--dry-run`，可回退。

---

## 2. 复核：已修 8 项 + H-1 部分

| 原编号 | 项 | 复核证据 | 结论 |
|---|---|---|---|
| H-1 | zbase 环境技能双正本 | `Agent本体\skills\zbase-login`、`zbase-log-query`、`devops-login` 均为 junction → `公司包\skills\`；公司包侧为实体 | **物理已修**；内容裁定拆为 P1-7 |
| H-2 | "⑦收尾段"三份正本三种定义 | `usecase-executor\SKILL.md:152`、`usecase-orchestrator\SKILL.md:75`、`需求流水线台账_v1.md:39` 均统一为"⑤尾部沉淀、⑦=usecase-qc 独立质检" | **已修**（2026-11-20 口径统一） |
| H-3 | rewire 改名/修复无 dry-run | `rewire.py` 已有 `--dry-run` + `rename(dry_run=)` + `make_junction` target 校验 + try/except 逆序回滚 | **已修** |
| M-1 | 历史 `.bak` 被 git 跟踪 | `.gitignore` 含 `*.bak`/`*.bak_*`/`*.pyc`/`locks/`/`dist/`；`git ls-files` 对 `.bak`/`.pyc` 零命中 | **已修** |
| M-2 | hooks 数量三套口径 | 见 P1-4：根 README"5 hooks"、本体 README"7 hooks"、实际 8 脚本 + 1 辅助；**仍未统一** | **仍开 → P1-4** |
| M-3 | 五道质疑/复核/质检触发词撞车 | `usecase-orchestrator\SKILL.md:45` 已列 spec-gate/execution-challenger/defect-challenger/usecase-qc 四道门及时点；各技能 description 已加宾语限定 | **已修** |
| M-4 | 技能里写死公司路径 | 17 个本体 `SKILL.md` + 公司包 `skills` 全文搜索 `D:/tester`、`D:\caiwu`、`C:\Users` → **0 命中** | **已修** |
| M-5 | report_sync 双轨 | 见 P2-1：`report_sync.py` 31,396B 与 `report_sync_lite.py` 3,557B 并存，lite 缺失败/质疑/回写校验 | **仍开 → P2-1** |
| M-6 | 技能清单文档过时 | 见 P1-4：根 README"10 个流程技能"、本体 README"14 实体 + 3 环境"、磁盘实际 17 个目录 | **仍开 → P1-4** |
| L-1 | 临时/缓存混入正式目录 | 见 P2-3：18 个 r47 png / 4.2MB、21 个 `__pycache__`、`_backup_*`/`_git归档`/`_mig` 无到期 | **仍开 → P2-3** |
| L-2 | 入口与 login 脚本泛滥 | 见 P1-5：17 个 launch*.ps1、login 类 18 个文件 + 部署入口 | **仍开 → P1-5** |
| L-3 | 端口硬编码不彻底 | 见 P1-5：171 个 js/cjs 含 9333；入口脚本未收敛 | **仍开 → P1-5** |
| L-4 | 客户端路径写死在 hook/工具层 | `reread_reminder.py:19`、`memory_health_check.py:75`、`rewire.py:31/258` 已用 `ZCODE_HOME`/`CLAUDE_CONFIG_DIR`/`CLAUDE_HOME` 覆盖；残余 `detected_hosts()`（`rewire.py:177`）仍用 `Path.home()/.claude` | **已修（残余一行，并入 A）** |
| L-5 | 文档膨胀与标题冲突 | `requirement-qa-loop\SKILL.md` 标题已改"阶段①"；executor 无成对重复；`usecase-pipeline\SKILL.md:46` 已写明路径 | **已修** |
| L-6 | 跨平台欠账 | `pathfilter.py` 已读 `pathfilter_layout.json` 且有 `--selftest` roundtrip；`部署.command` 已走 `deploy.py` ASCII 跳板 | **已修** |

> v1 把 H-2/M-3/L-5/L-6 记成未修（其中 H-2 还在 P1-4 里当"仍未统一"证据），实际 11-20 之后已整改。v3 沿用 v2 对账，避免重复劳动。

---

## 3. 关键证据：`.git` 的 95% 是垃圾

| 指标 | 值 |
|---|---|
| 仓库 | `git@github.com:raylxl/agentqa_test.git`（私有仓，过渡期全量） |
| 提交数 | 224 |
| HEAD 跟踪文件 | **428** |
| pack 文件 | `pack-428508ff…` **568.10 MiB** + 1 MB + 0.33 MB |
| in-pack 对象 | **7,099** |
| 全部 refs 可达对象 | **2,611** |
| unreachable 条目（`git fsck --unreachable --no-reflogs`） | **6,842**（6,539 blob + 270 tree + 33 commit） |
| 可达 blob（去重，1,187 个）总体积 | **29.1 MB** |
| 最大单个可达 blob | `公司包\lanhu_exec\vendor\mermaid.min.js`（5.28 MB） |
| 松散对象 | **2,394 个 / 51.27 MiB**（`.git` 总 625 MB；568.10 MiB 是大 pack） |
| 按扩展名聚合（历史全版本） | `.js` 10.1 MB / `.md` 7.7 MB / `.png` 6.4 MB / `.py` 2.6 MB / `.json` 0.8 MB / `.xlsx` 0.7 MB |

**结论**：568.10 MiB 大 pack（v1 记 566 MB，量级一致）是 2026-11-16「git 历史重置为干净单提交」后**从未 gc** 的遗留。`git gc --prune=now` 即可压到 **约 35–45 MB**，**无需重写历史**；`filter-repo` 仅剩 png 6.4 MB + xlsx 0.7 MB 的收益，**不执行**。

**三个必须写明的边界**：

1. `git bundle create --all` **只含 refs 可达对象**，不含 6,842 个 unreachable；它不是 gc 的回退。要真回退，gc 前复制**整个** `.git/objects`（pack + loose），不能只复制 pack。
2. `git gc` **只回收本机 `.git`**；GitHub 远端 pack 不受影响，clone 也只拉可达对象。"回收 540 MB"应注明"仅本机磁盘"。
3. **可回收量的构成**：568.10 MiB pack + 51.27 MiB loose − 可达 29.1 MB ≈ 590 MiB 量级；方案沿用"回收约 540 MB"作为保守口径，实际以 `git count-objects -vH` 前后差值为准，不在文档里写死精确回收数。

---

## 4. 问题清单（18 项待办，16 个编号）

### 4.1 P0 —— 正确性 / 安全（5 项）

| 编号 | 问题 | 证据 | 影响 | 工作流 |
|---|---|---|---|---|
| **P0-1** | **质量侧零度量** | `AiTest\` 42 份 md 无漏测率/召回率/缺陷密度/逃逸率成表；`1130版本_各菜单测试工时与提效分析_v1.md:26` 自述"下限 ≈159h"（v1 写成 ≥259h）；`writeback_pending.jsonl` 字段是 `tc/field/old/new/status`，不是缺陷；台账缺陷数为叙述文字 | 只能证明"跑得通"，不能证明"更快/更准"；工时数字写错会带偏优先级。**本版建口径 + 可算集，接源列后续** | B |
| **P0-2** | **宿主闸门只覆盖 ZCode** | 6 个宿主目录全在；ZCode `~/.zcode/cli/config.json` 的 `hooks.events` 注册 **8** 个脚本（PostToolUse 4 / PreToolUse 1 / UserPromptSubmit 1 / Stop 1 / SessionStart 1）；Claude `ensure_claude_hooks` 已写未启用（`~/.claude` → `D:\ClaudeCode`，settings.json 不存在，属真机首验）；`软闸工序包_v1.md §1` 明确 WorkBuddy/Codex/CodeBuddy **无 hooks 插槽**；`~/.dsh` 是 DeepSeek harness（profiles 里是 `@deepseek-ai/dsh-base`/`dsh-web-app` bundle，无 skills/hooks 目录）；`rewire.py:173-179` 的 `detected_hosts()` 只 4 个（无 `.dsh`/`.zcode`） | "六宿主全接"按现设计落不了地；换宿主只有软闸 | A |
| **P0-3** | **凭证与迁移包暴露** | **2 份明文 + 1 份骨架**：`公司包/agent-secrets.json`（17/17 非空）、`dist/_禁发归档_20261117/测试agent_内部完整包/…/agent-secrets.json`（15/15 非空）；`dist/prev_2230/测试agent_同事安全包/…/agent-secrets.json` 16 个叶子仅 1 个非空（`_说明`），是骨架；另 `_mig/extract/ZCode_migration_20261201/迁移步骤.md:104` 自述 `1_workspace` 含 `agent-secrets.json` + `ai-test-bench\.env`、`3_zcode_userdata` 含 `.ssh` 私钥/provider key/Maven 凭据；`_mig/extract` 目前保留 30 天 | 真实暴露面 >3 个文件；删外层 rar ≠ 清凭证 | G(P0-3) + C3 |
| **P0-4** | **Chrome 启动路径** | `C:\Program Files\Google\Chrome\Application\chrome.exe` 实测 **115.0.5790.102**（坏存根）；真 Chrome 在 `%LOCALAPPDATA%\Google\Chrome\Application\`；`jt_chrome/launch_chrome_9334.ps1`/`9336.ps1` 写死 Program Files；现场 **17 个** launch*.ps1，其中 3 个入仓的 `公司包/skills/.../scripts` 用 `@('Program Files', LOCALAPPDATA)` 但顺序把坏的放前面；`pack_for_colleague.py:493-494` 会把 `公司包/skills` 和 `jt_exec` 打进同事包 | 浏览器池不可用；同事首装撞坑 | D |
| **P0-5** | **仓库边界失守** | HEAD 428 文件中 agent 三包仅 341（公司包 222 / 手艺包 63 / Agent本体 56）；其余 87 为业务资产与产物：`用例目录` 39、`_exec_artifacts` 16、`计时` 10、`需求目录` 2、根目录 2 个 xlsx 等；v1 C2 却把 `用例目录/需求目录/计时`（51 个）标"保留"，与 P0-5 结论矛盾 | 与"终态两仓制"冲突；安全包做不干净。**v3 默认复制 + 脱跟踪，物理迁移前置路径清单** | C2 |

### 4.2 P1 —— 可分发 / 可维护（7 项）

| 编号 | 问题 | 证据 | 工作流 |
|---|---|---|---|
| **P1-1** | 三份副本角色不成立 | 正本 `agentqa_test` 8,924 文件（含 `.git`）/ 6,489（不含）；`D:/tester/projects/Zcode_agent/agentqa_test` **155 文件 / 4.9MB / 无 `.git`**（打包子集）；`D:/tester/20261203_0856` **7,925 文件 / 2.5GB**（projects 快照）。"只允许 git clone/pull 产生""可由正本 clone 复现"对现状不成立 | E |
| **P1-2** | 锁无 TTL / 无 PID 校验 | `jt_chrome/locks/9336.lock`：`ts=2026-12-02T08:17:28.825Z`（北京 16:17），`pid=16988`，`tasklist` 查无此进程；`9334.lock` 为 2026-12-03 13:59 DSH 会话，时间格式一 UTC 一本地 | D |
| **P1-3** | `.git` 568.10 MiB 垃圾 | 见 §3：568.10 MiB pack / 7,099 in-pack / 2,611 可达 / 6,842 unreachable / 1,187 blobs 29.1 MB / 2,394 松散对象 51.27 MiB | C1 |
| **P1-4** | 文档口径三套（M-2/M-6） | 根 `README.md:10`"**10** 个流程技能"；`Agent本体\README.md:3`"**14** 个实体技能 + 3 个环境技能联接 + **7** hooks"；磁盘实际 **17** 个技能目录（14 实体 + 3 联接）、`hooks` **8** 脚本 + 1 辅助模块；H-2 已统一（不再算此条） | F |
| **P1-5** | 端口/入口硬编码（L-2/L-3） | `9333` 出现在 `jt_chrome` **171** 个 js/cjs；现场 **17 个** launch*.ps1（jt_chrome 9 + 公司包 8，其中仅 3 个入 git）；login 类 **18 个**文件（v1 的 26 种是未逐项枚举的粗数，记为 legacy）+ 部署入口多种命名 | D |
| **P1-6** | 需求库无可信索引 | `需求文档\` 顶层 **1,086** 份 md；全树 **2,230** 文件 / **54.7 MB**，子目录 **102**（其中以 `_images` 结尾 **117** 个；另有 1 个 `images` 目录含 7 个文件）；`lanhu_exec/out/manifests` 17 个 JSON 只是采集清单，不含"现行版"判定。（v2 曾写"0 个 `_images` / 179 文件 / 1.3MB"，系 `-Filter '_images'` 精确匹配只命中字面量所致误数，已按实测更正，见附录 B） | H |
| **P1-7** | H-1 内容裁定未记录（残余） | `公司包/skills/zbase-log-query/SKILL.md:31` 写"1794923846→2.6 万条模糊命中爆炸"；体检报告记本体旧版说"18 命中=精确"。junction 已统一，但两版可能描述**不同输入**（短数字 vs 完整 wbmsEventConsumerId），未记录实测 | H |

### 4.3 P2 —— 卫生 / 低危（4 项）

| 编号 | 问题 | 证据 | 工作流 |
|---|---|---|---|
| **P2-1** | report_sync 双轨（M-5） | `report_sync.py` 31,396B 与 `report_sync_lite.py` 3,557B 并存；lite 缺失败用例/质疑门/回写校验，主脚本无参数校验 | F |
| **P2-2** | 非 UTF-8 文件 | `jt_chrome/bill2_exec/yz_r4d_probe_db1.json`（0xbf）、`yz_r4h_probe_w100.json`（0xe4）、`.zcode/tmp/hcxw/cert.txt`（0xd0）；全库 12,367 文本文件仅此 3 个解码失败 | G(P2-x) |
| **P2-3** | 卫生与归档无期限（L-1，含 v1 P2-1） | 根 18 个 `r47_*.png` + `recon_v2.tmp`/`rb.tmp`（4.2MB）；21 个 `__pycache__`；`_backup_20261202_cred`、`_backup_20261202_pathfix`、`_git归档`、`_mig/extract`、`_mig/backup` 无到期机制 | G(P2-x) |
| **P2-4** | 蓝湖访客态未文档化 | 新 profile 无登录态 → 横幅"由于打开过分享页，用户状态发生变化，请重新登录"；标准 R11 说"内容可见即可继续"，但 SKILL 前置节没写"何时必须人工登录" | G(P2-x) |

### 4.4 已销账 / 误报 / 已并入

- **v1 P2-6（lanhu_config `_说明` GBK 乱码）**：误报。现文件是干净 UTF-8；v1 自己也写了"Get-Content 乱码是控制台代码页问题"。**销账**。
- **v1 P2-1（根 17 个 r47 png）**：并入 P2-3，实测 18 个 / 4.2MB。
- **H-2 / M-3 / L-5 / L-6**：v1 未计已修，实际已整改；证据见 §2。
- **H-1**：物理已修；内容裁定拆到 P1-7（0.5h 核验，v3 补判据）。
- **v2 "新发现 11"**：实为沿用 v1 已登记项，v3 改口径，不新增待办。

---

## 4.5 状态回填（2026-12-03 批次 1 收口后，唯一状态口径）

> 每次批次结束只改这张表，不另开文档。状态：`关` / `部分` / `开` / `挂账`。

| 编号 | 状态 | 说明 / 证据 |
|---|---|---|
| P0-1 质量度量 | 关（可算集） | `metrics_quality.py` + `AiTest\质量度量口径_v1.md` + `AiTest\质量度量_当前_v1.md` 已交付；通过率 0.8689 / 复测 0.1121 / spec 沉淀 0.0236 可复核（`--check` exit 0）。逃逸类 4 项 + 假 PASS 仍 N/A，接源列后续、不计入 18 项 |
| P0-2 宿主闸门 | 部分（Claude 已接） | `--claude-hooks` 显式 opt-in 已执行：8 个 hook 写入 `D:\ClaudeCode\settings.json`（5 事件组、备份先行、幂等），20 个技能联接；`qa_gate list` 中 claude 变 native。**运行时 parity 未做真机验证**。DSH 仍 probe：适配器已重写为探测 profiles/bundles 并给 bundle 接线方案（安装属 plugin_manager 动作，需授权） |
| P0-3 凭证 | 关（12-08 补全） | 12-08 建 `Agent本体/tools/secrets_audit.py`（真实值+通用/公司模式+allowlist，selftest 4/4）并接 `selfcheck`/`pack_for_colleague` 出口门；归档/备份 33+121 文件脱敏、3 个 live 登录脚本改读 `agent-secrets.json`、`dk_edt27_env.txt` 归档；全库扫描 0 命中。`agent-secrets.json` 明文按设计唯一落点；归档副本仍在本机（已脱敏） |
| P0-4 Chrome | 关（主路径） | 15 个脚本候选顺序修正 + 3 个写死路径改候选解析 + 统一启动器；9350/9351 实启 `Chrome/158`。**17 脚本契约统一（-Visual/profile 差异）另立** |
| P0-5 仓库边界 | 关（脱跟踪） | 用例目录/需求目录/计时 51 + 根 2 xlsx + _exec_artifacts 17 已 `git rm --cached`，复制到 `total-case-library\_from_agentqa_test\`，原位保留；代码类引用 0 处（`Agent体检\路径引用清单_20261203.md`）；跟踪 428→370。**物理迁移未做且不要求** |
| P1-1 副本角色 | 关（12-08 增投影漂移机检） | 角色表写入《存放位置标准》附录C；`verify_copies.py` 按角色比对（分发包快照/冷备份已退役，不误红）；12-08 建 `手艺包/04_技能包/projection.json` + `projection_check.py`（source_commit 后本体有提交即提示，先 WARN；`--strict` 转红），executor 副本已补 BLOCKED 硬闸 |
| P1-2 锁 TTL/PID | 关 | `jt_chrome\lock.py` + `port_registry.json`，`lock.py list` 无残留锁 |
| P1-3 .git 垃圾 | 关 | `git count-objects -vH` → `size-pack 10.24 MiB`（原 568.10 MiB） |
| P1-4 文档口径 | 关（12-08 判据修复） | `gen_inventory.py` 修复"旧口径在即通过"的反转判据；README 回填 18=15+3、hook 8；三方一致 |
| P1-5 端口/入口 | 部分 | 核心入口 4 个脚本已走 `jt_chrome\ports.js`（缺省端口来自 `port_registry.json`，可用 `JT_PORT`/`JT_PORT_INTERACTIVE` 覆盖），`port_lint.py` 锁定基线：核心入口硬编码 **0**，历史一次性探针 177 行/158 文件进基线，新增即红 |
| P1-6 需求库索引 | 关 | `gen_req_index.py --write` 产出 `需求文档\_index.json`：1,087 份 md（带版本 1,082 / 无版本 5）/ 1,017 个需求基名 / 同版本重复 0 组；`--check` 无漂移。无版本 5 份进基线，**新增未带版本即红** |
| P1-7 H-1 裁定 | 关 | 实测（3 天窗口）：数字片段 `20261203` → **2,191**；完整流水号 → **11**。两版各对各自输入成立，结论已写回 `zbase-log-query\SKILL.md`。**附带修掉**：`zlog_query.js` 时间窗口不生效（根因=EUI 触发器选择+点触发器关面板 toggle 掉未提交值），现输出 `daysApplied`/`daysOk` 并在超 7 天时 WARN；实测 3 天→2,042、7 天→4,559、10 天→0（平台上限约 7 天） |
| P2-1 report_sync 双轨 | 挂账（不合并） | 实测两者**输入契约不同**：`report_sync.py` 吃 JSON/JSONL 账本，`report_sync_lite.py` 吃 `pw_run_results.log` 文本账本；强合并会让烟雾回归全部转红。lite 已在文档头标注"仅烟雾回归、不作出口门"。真要单轨需先给主脚本加 `--lite` 与文本账本解析并重测全部在途册 |
| P2-2 非 UTF-8 文件 | 关 | `check_encoding.py`：内容嗅探二进制 + 目录/后缀排除后仅剩 **5 个**非 UTF-8 文本，全部进 `公司包\tests\encoding_whitelist.json` 并写明理由（GBK 探针/回传日志＝只读证据，转码会改断言基线）；`cert.txt` 已归档 `_归档区\20261203_证书归档\` |
| P2-3 卫生/归档期限 | 关 | 19 张执行截图 + 18 张 r47 图已移入 `_归档区\`、23 个 `__pycache__` 已删；`cleanup_archive.py` 登记 **17 个归档目录**（默认 30 天），`--check` 无到期；提醒不自动删 |
| P2-4 蓝湖访客态 | 关 | `lanhu-req-extract\SKILL.md` 前置节补"新 profile 首次采集前需人工登录一次"的触发条件、判断方法（横幅+正文空 vs 横幅+正文全）、禁止反复重开 profile |

> **表外新增（2026-12-03，非 18 项）**：计时底账 `agent_activity.jsonl` 发现 4 行撕裂半行 →
> 根因是多会话并发 append 无锁；`activity_trace.append_rec()` 已加文件锁（锁字节 0 当互斥量，
> 200ms 超时退化为普通追加），24 并发实测 24 行全可解析、0 撕裂。

---

## 5. 优化方案（8 个工作流）

### A. 反宿主化：闸门核心 + 能力分层适配器（治 P0-2、L-4 残余）

**目标**：闸门逻辑只写一份；宿主只做"接线"；**没有主宿主，但有明确的能力分层**。

```
Agent本体\
  gate\                     # 宿主无关闸门核心（纯逻辑，不 import 任何宿主 API）
    __init__.py
    core.py                 # 5 道逻辑闸：正本拦截 / 改后重读 / 拍板对账 / 记忆守卫 / 计时打点
    cli.py                  # qa_gate.py check --stage 生成|执行|收尾 [--files ...] [--json]
                            #           trace begin|end --id <册名> --phase <阶段>
  hosts\                    # 薄适配器
    base.py                 # detect / capabilities / skills_dir / install_skills /
                            # install_hooks? / parse_event / emit_decision
    zcode.py  claude.py  workbuddy.py  codex.py  codebuddy.py  dsh.py
  hooks\                    # 保留 8 个文件名（兼容），内容降为 3 行 subprocess 转调 gate/cli.py
```

**能力矩阵（先定档，再写代码）**：

| 宿主 | 技能接线 | 自动闸 | v3 处置 |
|---|---|---|---|
| ZCode | ✅ | ✅ 8 个 hook | 原生；gate core + 8 个 wrapper；全量 parity |
| Claude Code | ✅ | ⚠ `ensure_claude_hooks` 已写、未启用 | 真机验收前按软闸档；验收后再开 hooks |
| WorkBuddy / Codex / CodeBuddy | ✅ | ❌ 无 hooks 插槽 | `install_hooks()` = no-op；技能 + 软闸工序包；状态标"soft-gate" |
| DSH（DeepSeek harness） | 未验证 | 未验证 | **先探测**：是否读 `SKILL.md`、是否有 hooks/插件面；确认前不写 `hosts/dsh.py`，只登记软闸 |

**改**

- `rewire.py`：把 `ensure_hooks()` / `ensure_claude_hooks()` 的重复逻辑抽到 `hosts\*`；主流程遍历适配器。
- **`detected_hosts()` 分两步改**（v3 勘误 7）：
  1. **补宿主列表**：现有 4 个 → 补 `.zcode`/`.dsh`，共 6 个（不补的话 `--auto` 永远纳不全）；
  2. **改路径解析**：`Path.home()/.claude` 等硬编码改用 `CLAUDE_HOME`/`ZCODE_HOME`（L-4 残余一行）。
- 适配器**必须**有 `parse_event()` / `emit_decision()`：ZCode 与 Claude 的 stdin JSON、退出码/输出协议不同；没有这两层，"逐字一致"不成立。
- **保 8 个 hook**：`block_master_edit`、`reread_reminder`、`paiban_ledger_reminder`、`memory_guard`、`activity_trace`、`session_memory_context`、`turn_in_trace`、`turn_out_trace`。`session_memory_context` 不是"计时打点"，是 SessionStart 注入，wrapper 必须保留；验收要做 **8 个 hook 的逐项 parity**，不是只测正本拦截。
- `.dsh` 只探测能力，不强行接线。

**验收**

1. 同一批文件改动，ZCode hook 与手工 `python qa_gate.py check --stage 生成 --files …` 的**判定**逐字一致（trace 时间戳除外）。
2. `rewire --status --auto` 列出 6 个宿主及能力档（native / pending / soft-gate / probe）；**少一个宿主即红**。
3. "无宿主"测试用 `ZCODE_HOME`/`CLAUDE_HOME` 或临时 HOME 隔离，**禁止改名 `~/.zcode` 等真机目录**（会打断当前会话）。
4. 假宿主 `hosts/fake.py` 实现 7 个方法，不改 `gate\` 与 `rewire.py` 主流程。
5. 8 个 hook 的旧/新输出与退出码 parity；`session_memory_context` 的注入内容不丢。

### B. 质量度量：先做可算集，逃逸类标 N/A（治 P0-1）

**新增** `AiTest\质量度量口径_v1.md` —— 只定义口径 + **数据可得性**，不填数：

| 指标 | 公式 | 取数源 | 可得性 |
|---|---|---|---|
| 四态分布 / 通过率 | 固定定义 | 台账四态 + 执行账本 | ✅ 可算 |
| 执行覆盖率 | 已执行 ÷ 执行集 | 账本 + 执行集 | ✅ 可算 |
| spec 沉淀率 | 已沉淀 PASS ÷ 应沉淀 PASS | `report_sync` 硬⑧ + specs 池 | ✅ 可算 |
| 复测通过率 | 复测 PASS ÷ 复测条数 | 账本 `retest` 行 | ✅ 可算 |
| 假 PASS 率 | qc 判定假 PASS 数 ÷ PASS 数 | `usecase-qc` 报告 | ⚠ 待结构化（qc 现为自由文本） |
| 漏测率（需求线） | 上线后逃逸缺陷数 ÷ 该需求线已交付用例数 | 一站式/ISS + 台账 | ❌ 暂 N/A（无结构化逃逸源） |
| 漏测率（用例） | 逃逸缺陷数 ÷ 已执行用例数 | 同上 | ❌ 暂 N/A |
| 缺陷检出密度 | 该需求线缺陷数 ÷ 用例数 | 结构化缺陷账本 | ❌ 暂 N/A（台账为叙述） |

**新增** `Agent本体\tools\metrics_quality.py`：
- 从**已有**台账/账本/specs 取数；可算的照算，不可算的输出 `N/A + reason`；
- `--write` 生成 `AiTest\质量度量_当前_v1.md` + `quality_metrics.json`；`--check` 校验无漂移；
- 禁止用"待补"占位，禁止手写数字。

**改** 《1130版本_各菜单测试工时与提效分析_v1.md》：
- 修正"下限 ≈159h"（不是 259h）；
- 追加"质量侧对照"节，明确"工时下限"与"质量结论"分栏；逃逸/漏测写"数据源未接，暂 N/A"。

**边界（v3 明确）**：本工作流只交付"口径 + 可算集"，**不等于回答"更快/更准"**。接一站式/ISS 数据源是**后续事项，不计入 18 项待办**；登记在 `AiTest\质量度量口径_v1.md` 的"待接源"节，接源后另开版本。

**验收**：每个指标可回溯到 `文件:行号` 或明确 N/A；`--write` 幂等；`--check` 全绿；无编造数据。

### C. 仓库治理（治 P0-5、P1-3）

#### C1 回收垃圾（安全，不重写历史）

```bash
cd D:/tester/ZCodetest/agentqa_test
git count-objects -vH                                  # 留基线
mkdir -p D:/tester/ZCodetest/_归档区/20261203_git_pack
cp -a .git/objects/ D:/tester/ZCodetest/_归档区/20261203_git_pack/objects/
                                                       # 真回退：pack + loose 全量（v3 勘误 6）
git bundle create D:/tester/ZCodetest/_归档区/agentqa_test_pre_gc.bundle --all
                                                       # 仅 refs 可达历史；不是 gc 回退
git gc --prune=now                                     # 不用 --aggressive
git count-objects -vH                                  # 前后差值即实际回收量，当场记录
```

- 触发 `filter-repo` 的条件不变：gc 后 `size-pack` 仍 >100 MB（当前预判不会）。
- **写明**：只回收本机 `.git`；远端 GitHub pack 不受影响。
- **不用 `*.rev` 通配符**：无匹配时 cp 会报错；`cp -a` 目录整体复制规避。
- **验收当场做**：批次 1 内记录前后 `git count-objects -vH`，不等到批次 2（v3 勘误 10）。

#### C2 仓库边界（v3 默认：复制 + 脱跟踪，原位保留）

**前置**：先出**路径引用清单**（`grep -rn '用例目录\|需求目录\|计时' --include='*.py' --include='*.md' --include='*.json' --include='*.ps1' <仓根>`），登记所有引用点，作为是否物理迁移的依据。

| 类别 | 处置 | 理由 |
|---|---|---|
| `用例目录\`、`需求目录\`、`计时\`（51 个） | **复制到** `D:/tester/ZCodetest/total-case-library` → `git rm -r --cached` → `.gitignore` → **原位文件保留，不物理移动**，引用不断 | v3 修订：v2"直接迁出"未评估路径断链；路径是正本的一部分 |
| 物理迁移（可选） | 仅在路径引用清单逐项改完 + 全库回归通过后执行；未通过前**禁止** | 避免断链 |
| `_exec_artifacts\`、`公司包\lanhu_exec\out\`、根 `r47_*.png`、`recon_v2.tmp`、`rb.tmp`、`*_probe_*.json`、`cert.txt` | `git rm --cached` + `.gitignore`；**只脱离跟踪，不删本地文件** | 可再生产物，不是资产 |
| 12 个已跟踪 PNG（11 个 `公司包/skills/**/scripts/` + 1 个 `公司包/jt_exec/pw_layered/org_ZTOSH001_after.png`；登录/机构/租户证据图） | **保留** | 技能文档证据，不是执行产物 |
| `公司包\lanhu_exec\vendor\mermaid.min.js`（5.28 MB） | **保留** | 离线流程图渲染依赖，删了会破采集 |

- **回退**：操作前 `git branch backup/pre-boundary`；`git reset --mixed <commit>` 恢复跟踪；本地文件始终未删。
- 若用户不同意脱跟踪：改为"过渡期保留"，只清产物，并把 P0-5 结论改写为"私有仓全量、只清产物"。
- **验收**：路径引用清单 100% 登记；`git ls-files` 对 51 个业务文件零命中；本地原位文件仍在；引用回归全绿。

#### C3 删除冗余 rar（含嵌套凭证）

- 核验：`SHA256SUMS.txt` 19 行，覆盖 `1_workspace.part1/2.rar`、`2_devrepos_libreoffice.part1/2.rar`、`3_zcode_userdata.rar` + installers + 脚本；`sha256sum -c` 全绿才动。
- 删除外层 `D:/tester/ZCode_migration_20261201.rar`（3.5 GB）。
- **同时**：`_mig/extract/.../1_workspace.part*.rar`（含 `agent-secrets.json`、`ai-test-bench/.env`）与 `3_zcode_userdata.rar`（含 `.ssh` 私钥/provider key/Maven）**移出 `_mig/extract` 或删除**；保留 `2_devrepos_libreoffice` + 脚本/清单。
- `_mig/extract` 剩余部分与 `_mig/backup` 登记 30 天保留期，由 `cleanup_archive.py --check` 到期提醒。
- 这是"清理一律移入 `_归档区`"的**明确例外**，在风险表登记 + 记录 SHA256SUMS 结果。

### D. 环境自愈（治 P0-4、P1-2、P1-5）

**新增** `jt_chrome\launch_chrome.ps1`（统一入口，`-Port` 参数）：
- Chrome 路径按 **`%LOCALAPPDATA%` → `%ProgramFiles%` → 注册表 `App Paths\chrome.exe`** 顺序探测；命中后校验版本，不再优先选 Program Files 的 115 存根；
- 启动后自动 CDP 探活，返回 `__STARTED__ <version>` / `__FAILED__ <原因>`；
- 旧文件名保留 3 行薄封装（向后兼容）。

**替换范围（17 个，不是 8 个）**：

| 位置 | 数量 | 处置 |
|---|---|---|
| `jt_chrome/launch_chrome_9334.ps1`、`9336.ps1` | 2 | 直接替换为 wrapper |
| `jt_chrome/locks/launch_9333..9339.ps1` | 7 | 替换为 wrapper |
| `公司包/jt_exec/locks/launch_9334/9337/9339/9340/9341.ps1` | 5 | 替换为 wrapper |
| `公司包/skills/jingtian-login/scripts/launch_chrome_9333/9334.ps1`、`zbase-login/scripts/launch_chrome_9338.ps1` | 3 | **优先**（入 git、进同事包） |

**新增** `jt_chrome\lock.py`：
- `acquire/release/list/gc`；锁 JSON：`{port,pid,host,purpose,created_at,heartbeat_at,expires_at}`；
- `gc` **先查 PID 存活**，再看过期；TTL 按端口配置（9336 长回归默认 8h，短任务 60min）；
- 长任务 `heartbeat` 续期；`list` 标红"PID 已死/已过期"。

**新增** `Agent本体\tools\port_registry.json`：端口 → 用途单一真源（9333 鲸天交互 / 9334 蓝湖与 AI 执行 / 9335 执行 / 9336 回归 / 9338 ZBASE / 9340 备用；9337/9339/9341 先按 locks 实测登记，未确认用途前标 `legacy`）。v1 笼统写"9335-9336 鲸天"，v3 按实测细分；入口脚本从 registry 读，其余 legacy 只登记不追。

**验收**：`launch_chrome.ps1 -Port 9341` 在 Program Files 版本损坏的机器上仍能起；`lock.py list` 能列出 9336 残留锁并按 PID 判死；3 个入仓脚本在同事包内验证；`rewire --status` 保持绿。

### E. 副本治理（治 P1-1）

**定角色**（写入《Agent与工作区文件存放位置标准_v1》附录）：

| 位置 | 角色 | 允许的操作 | 比较对象 |
|---|---|---|---|
| `D:/tester/ZCodetest/agentqa_test` | **唯一正本**（git） | 一切写操作 | — |
| `D:/tester/projects/Zcode_agent/agentqa_test` | **分发包快照**（155 文件，无 `.git`） | 只由 `pack_for_colleague` 产生；禁止手工拷贝 | **pack 清单/manifest**，不是全量正本 |
| `D:/tester/20261203_0856` | 一次性冷备份 | 只读；30 天后归档或删除 | 快照自身 manifest |

- 若确实需要"部署验证沙箱"：**另建** `D:/tester/sandbox/agentqa_test` 用 `git clone` 产生，比较集=tracked files；不要拿现有 155 文件快照冒充 clone。
- **新增** `Agent本体\tools\verify_copies.py`：
  - 按角色选择比较集；正本 vs clone 比 tracked files；分发包快照 vs `pack_for_colleague` 清单；
  - 不同角色输出"不可比（角色不同）"，不误红；`--strict` 只对同角色 exit 1。
- `.gitignore` 补：`dist/_禁发归档_*/`、`*_probe_*.json`、`r47_*.png`、`cert.txt`（`_backup_*` 已有）。

**验收**：`verify_copies.py` 输出"正本 vs clone 一致"或"分发包 vs pack 清单一致"；无"155 vs 8,924"式误红。

### F. 口径单源（治 P1-4、P2-1）

**新增** `Agent本体\tools\gen_inventory.py`：

- **真源 = 磁盘实际 + 运行时 config**（v3 勘误 5）：
  - 技能：扫 `skills\` 实体目录 + junction 目标；
  - hooks：**读 `~/.zcode/cli/config.json` 的 `hooks.events` 实际注册**（8 脚本）+ `hooks\` 磁盘脚本数；
  - `rewire.py:hook_templates()` **降为期望状态参照**，不参与生成、不参与比对；
  - `port_registry.json` 提供端口表。
- 输出分类数：流程技能（10）/ 实体技能（14）/ 环境技能（3）/ 合计（17）；hooks：**5 道闸 / 8 个脚本 + 1 辅助**；端口表。
- **`--check` 比对三方**（磁盘 / 运行时 config / README）：任两者不一致即 exit 1。典型红例：磁盘新增 hook 但 README 未回填、运行时 config 少注册一个 hook、模板与实际不符。**不能只比 README 与模板**（那是自产自销）。
- 三份 README 保留各自语义：根 README 写"10 个流程技能"，本体 README 写"14 实体 + 3 环境"，不要统一成一个 17；用 `<!-- AUTO:skills -->` / `<!-- AUTO:hooks -->` 占位 + 生成器回填。

**改**
- `report_sync_lite.py` 降级为 `report_sync.py --lite` 的薄封装；主脚本补参数校验；
- H-2 已统一，不再改 ⑦ 定义；
- 不再处理 v1 P2-6（误报）。

**验收**：`gen_inventory.py --check` 全绿（三方一致）；三份 README 分类数各自正确；hooks 显示"5 道 / 8 脚本 + 1 辅助"；人为删一个运行时 hook 注册后 `--check` 必须红；`report_sync_lite` 只调用主脚本。

### G. 卫生与安全（治 P0-3、P2-2、P2-3、P2-4）

工作流 G 按优先级分两期：**G(P0-3)** 在批次 1 与 C3 同做；**G(P2-x)** 在批次 4。

- **凭证【G(P0-3)】**：
  - `secrets_audit.py` 改为**按内容**判定（有非空凭证字段才算），扫 `agent-secrets*.json`、`.env`、已知迁移/备份目录；骨架（仅 `_说明` 非空）白名单；
  - `dist/_禁发归档_*/测试agent_内部完整包/…/agent-secrets.json` 改 `***REDACTED***`；骨架保留；
  - C3 已处理 nested `1_workspace`/`3_zcode_userdata`；`pack_for_colleague.py` 出口门禁追加内容扫描（现只做路径排除）；
  - `D:/tester` 新增 `README_敏感.md`，写明 rar/zip 含明文凭证、禁止外发。
- **编码【G(P2-x)】**：
  - `check_encoding.py` 固化本轮扫描；`jt_chrome/bill2_exec/*.json` 进 `binary-ok` 白名单或转 UTF-8；`cert.txt` **先确认消费方**，是证书就不要转 UTF-8，只归档。
- **卫生【G(P2-x)】**：
  - 根 18 个 `r47_*.png` + `recon_v2.tmp`/`rb.tmp` → 移入 `_归档区\20261203_根目录清收\`（**移动不删除**）；
  - 21 个 `__pycache__` 全量删除（可再生）；
  - `_backup_20261202_cred`、`_backup_20261202_pathfix`、`_git归档`、`_mig/extract`、`_mig/backup`：`cleanup_archive.py --check` 登记 30 天到期，到期提醒/归档；不立即删。
- **蓝湖访客态【G(P2-x)】**：`lanhu-req-extract\SKILL.md` 前置节补"新 profile 首次采集前需人工登录一次"的触发条件与判断方法。

**验收**：`secrets_audit.py` 只白名单骨架；`check_encoding.py` 只剩白名单文件；根目录文件数降到白名单内；`cleanup_archive.py --check` 列出 30 天到期项。

### H. 核验与索引（治 P1-6、P1-7）

**P1-6 需求库索引**：新增 `Agent本体\tools\gen_req_index.py`：
- 扫 `需求用例库\需求文档` 顶层 1,086 份 md + `images`（7 子目录 / 179 文件）；读 `公司包/lanhu_exec/out/manifests` 17 个 JSON；
- 解析文件名 `_vN`，输出 `需求文档\_index.json`：文件名、版本、是否现行、更新时间、来源 manifest；
- `--check`：同一需求多个"现行"候选、manifest 与磁盘缺项、无版本文件名 → 红；
- **只读生成，不改任何需求文档**。

**P1-7 H-1 内容裁定（v3 补判据）**：

1. 用**短数字单号** `1794923846` 跑一次 `zlog_query` → 记命中数 A；
2. 用**完整 `wbmsEventConsumerId`（含字母前缀）** 跑一次 → 记命中数 B；
3. 判据：
   - 若 A ≈ 2.6 万、B = 精确命中（如 18）→ 两版**各自对各自输入正确**，不是口径冲突；在公司包版 SKILL.md 写清"短数字 → 模糊命中爆炸，需用完整 ID 精确查询"；
   - 若 A 与 B 命中数接近，且都等于某一版声称的值 → 按实测值改写 SKILL.md，并注明证据；
   - 若两次都有大量无关命中 → 查 zlog_query 参数，另立问题。
4. 把结论写回 `公司包/skills/zbase-log-query/SKILL.md:31`；加一行"单号口径实测记录（日期 / 输入类型 / 命中数）"。

**验收**：`gen_req_index.py --check` 无"多个现行"未解释项；P1-7 有两种输入各自的实测记录，SKILL.md 明确区分输入类型，不再自相矛盾。**只写一行"已核验"不算完成**。

---

## 6. 实施批次

批次改为**串行链 1→2→3→4**（v3 勘误 10）：F 全量在批次 3，G 明确分期 `G(P0-3)` / `G(P2-x)`，gc 验证留在批次 1。

| 批次 | 内容 | 工时拆解 | 合计 | 依赖 |
|---|---|---|---|---|
| **0** | 写 v3 到 `Agent体检\` | — | 已完成 | — |
| **1（P0）** | A 反宿主化（0.75：契约+8hook parity+detected_hosts 两步）+ D 环境自愈（0.5：17 脚本+lock PID/心跳+port_registry）+ C1 gc（0.25：含 objects 全量复制+当场验证）+ C3 删 rar/移 nested 凭证（0.25）+ G(P0-3) 凭证收敛（0.125）+ P1-7 H-1 核验（0.125） | 0.75+0.5+0.25+0.25+0.125+0.125 | **2 天** | 无 |
| **2（P0）** | B 质量度量（0.75：可算集+N/A+待接源节）+ C2 仓库边界（0.75：路径引用清单+复制+脱跟踪+回归） | 0.75+0.75 | **1.5 天** | 批次 1 |
| **3（P1）** | E 副本治理（0.4）+ F 口径单源全量（0.35：gen_inventory 三方 check+report_sync_lite）+ H 需求索引（0.25） | 0.4+0.35+0.25 | **1 天** | 批次 2 |
| **4（P2）** | G(P2-x)：编码 / 归档 / lanhu 访客态（0.5）+ 缓冲（0.5，应对路径引用回归等未知量） | 0.5+0.5 | **1 天** | 批次 3 |

**每批回归五步**：
1. `rewire --status --auto` 六宿主/能力档全绿（少一个即红）；
2. `qa_gate.py check` 通过 + 8 个 hook parity（trace 时间戳除外）；
3. 起一个浏览器 + 蓝湖 dry-run 采集；
4. 台账无副作用；
5. 记录 `git count-objects -vH`（**批次 1 当场对比 gc 前后**；批次 2 起加 `metrics_quality.py --check`）。

**批次结束更新**：v3 §4 对应行的状态（开/关/挂账），不另开文档。

---

## 7. 风险与回退

| 风险 | 处置 / 回退 |
|---|---|
| 改 hooks 封装致闸门失效 | 8 个 hook 逐个"旧 vs 新"parity；trace 只比事件/字段，不比时间戳；不一致回滚薄封装 |
| `gc --prune=now` 误删 | gc 前 `cp -a .git/objects/` 全量复制（pack + loose）到 `_归档区\20261203_git_pack\`；`bundle --all` 只当可达历史备份，不当 gc 回退；承认旧 unreachable 历史不保留 |
| 删 rar 不可逆 | `sha256sum -c` 19 行全绿才动；nested rar 含 `.ssh`/凭证，校验后移出/删除；记录 SHA256SUMS 结果 |
| 仓库边界断链 | 先出路径引用清单；默认"复制 + 脱跟踪、原位保留"，不物理移动；迁出前 `git branch backup/pre-boundary`；变更前广播；`git reset --mixed <commit>` 恢复跟踪 |
| 清理误删 | 一律"移入 `_归档区\`"，不 `rm`；`--dry-run` 先出清单；C3 是唯一例外，单独登记 |
| 质量指标口径争议 | 先出口径 + 可得性表；可算的照算，不可算的 N/A + 原因；接源列后续，不新增人工填报 |
| 质量结论缺失被当成完成 | B 的验收只覆盖"口径 + 可算集"；"证明更快/更准"需接源后另开版本，不在本版销账 |
| 锁 TTL 误释放 | PID 存活 + heartbeat 续期 + 按端口 TTL；`gc` 先判 PID，再判年龄 |
| 副本比较误红 | 按角色选比较集；不同角色输出"不可比"；`--strict` 只对同角色 |
| 迁移包凭证残留 | C3 移出/删除 nested `1_workspace`/`3_zcode_userdata`；`secrets_audit` 扫内容与已知敏感文件名 |
| gen_inventory 自证通过 | 真源为磁盘 + 运行时 config；`--check` 三方比对；验收含"人为删一个运行时 hook 必须红" |
| P1-7 一笔带过 | 两种输入分别实测；判据写进方案；只写"已核验"不算完成 |

**明确不做**
- 不改采集器 / 执行器业务逻辑；
- 不重写标准与用例；
- 不合并 login/部署入口（只登记，留待后续；v1 的 26 种命名记为 legacy，v3 采用逐项计数的 18 个）；
- 不执行 `filter-repo`（除非 gc 后 `size-pack` >100 MB）；
- 不动 `_mig\backup` 的 30 天保留期（nested 凭证 rar 除外，按 C3 处理）；
- 不物理迁移 `用例目录/需求目录/计时`（路径引用清单未过前）。

---

## 8. 假设

1. **宿主**：6 个宿主目录当前都存在，但能力不同；v3 按"能力分层"实现，DSH 先探测再决定是否写适配器；`detected_hosts()` 需先补列表再改路径。
2. **质量指标**：可算集（四态/通过率/覆盖率/spec 沉淀/复测）有数据；逃逸/漏测/假 PASS 需接一站式/ISS 或 qc 结构化后才能出，暂 N/A；接源是后续事项，不计入 18 项。
3. **副本**：`projects\Zcode_agent` 是分发包快照（155 文件、无 `.git`）；`20261203_0856` 是冷备份（7,925 文件/2.5GB）；二者不是 clone，不能与正本逐文件全量比较。
4. **依赖**：只新增文件与标准库/已有 requests/playwright，不引入外部依赖。
5. **仓库边界**：默认"复制 + 脱跟踪、原位保留"；物理迁移须先出路径引用清单并全库回归通过；若不同意脱跟踪，改为"过渡期保留"并改写 P0-5。
6. **P1-7**：两版 SKILL.md 可能描述不同输入（短数字 vs 完整 ID）；裁定按"分场景实测"而非"二选一"。

---

## 附：本文档与既有文档的关系

| 文档 | 关系 |
|---|---|
| `Agent体检\测试Agent全量体检报告_v1.md`（11-20） | **基线**；本文档复核其 15 项：已修 8、部分修 1、仍开 6 |
| `Agent体检\测试Agent全量体检整改验收_v1.md` | 早期 4 项修复验收记录；v2/v3 补充 H-2/M-3/L-4/L-5/L-6 的后续整改 |
| `Agent体检\测试Agent_问题清单与优化方案_v1.md` | v1 保留不删；v2 修正其 10 处事实/覆盖问题，v3 沿用 |
| `Agent体检\测试Agent_问题清单与优化方案_v2.md` | v2 保留不删；v3 修正其 10 处口径/逻辑/时序问题（§0.2） |
| `AiTest\Agent全景总览_当前agent_v2.md` | 现状盘点（非标准正本） |
| `Agent与工作区文件存放位置标准_v1.md` | 存放规则正本；v3 §5.E 的副本角色将写为其附录 |
| `公司包\标准体系\` | 业务标准正本；本文档**不修改**其中任何文件 |


---

## 附录 B　数字出处（每个数字一条可重跑命令）

> **新增硬规则（2026-12-03）**：本文档及后续同类文档中，**每个数字必须附一条可重跑命令**。
> 起因：v1→v2→v3 三方各错一次（v1 把 `≈159h` 读成 `259h`；v2/v3 用 `-Filter '_images'` 数出"0 个"；v2 把"1 个 images 目录含 7 文件"读成"7 个子目录"），全是"数字没有出处命令"造成。

仓库根＝`D:\tester\ZCodetest\agentqa_test`；下表中 `R` 指该路径。

| 数字 | 命令 |
|---|---|
| `.git` 体积 / 对象数 | `git -C R count-objects -vH` |
| 可达对象 2,611 | `git -C R rev-list --objects --all \| wc -l` |
| unreachable 6,842 | `git -C R fsck --unreachable --no-reflogs \| wc -l` |
| 跟踪文件 428 | `git -C R ls-files \| wc -l` |
| 提交数 224 | `git -C R rev-list --count --all` |
| 可达 blob 去重 29.1 MB | `git -C R rev-list --objects --all \| git -C R cat-file --batch-check=%(objectsize) \| ...`（按 blob 求和） |
| 工时下限 ≈159h | `grep -n "下限加总" "D:\tester\ZCodetest\1130版本_各菜单测试工时与提效分析_v1.md"` |
| 需求库 1,086 md / 2,230 文件 / 54.7 MB | `python -c "import pathlib;d=pathlib.Path(r'R\..\需求用例库\需求文档');f=[p for p in d.rglob('*') if p.is_file()];print(len(list(d.glob('*.md'))),len(f),round(sum(x.stat().st_size for x in f)/1048576,1))"` |
| `_images` 117 个 | `python -c "import pathlib;d=pathlib.Path(r'R\..\需求用例库\需求文档');print(len([p for p in d.rglob('*') if p.is_dir() and p.name.endswith('_images')]))"` |
| `images` 目录 1 个 / 7 文件 | 同上，改 `p.name=='images'` |
| 技能 17 个 | `Get-ChildItem "R\Agent本体\skills" -Directory \| Measure-Object` |
| hooks 8 个 | `python -c "import json,pathlib;d=json.loads(pathlib.Path(r'C:\Users\<用户>\.zcode\cli\config.json').read_text(encoding='utf-8'));print(sum(len(m.get('hooks',[])) for a in d['hooks']['events'].values() for m in a))"` |
| launch*.ps1 17 个 | `Get-ChildItem "D:\tester\ZCodetest\jt_chrome","R\公司包" -Filter launch*.ps1 -Recurse \| Measure-Object` |
| 锁年龄 | `Get-Item "D:\tester\ZCodetest\jt_chrome\locks\9336.lock" \| Select LastWriteTime` |
| 凭证叶子 | 见 §5.G 的 `secrets_audit.py`（本版待建，临时用 json 递归计数） |

## 附录 C　修订记录

| 版本 | 日期 | 说明 |
|---|---|---|
| v1 | 2026-12-03 14:47 | 首版（DSH 会话生成）：17 项待办；含 5 处取数错误（259h / 凭证 3 份 / 锁 >24h / bundle 路径 / launch 8 个）与 1 处算术矛盾 |
| v2 | 2026-12-03 15:09 | 独立复核（ZCode 会话）：修正 v1 上述错误，重做 15→26 映射；误改 `_images` 为 0 |
| v3 | 2026-12-03 15:28 | 复核 v2：修正 v2 的"新发现 11"叙事、566/568 混用、gen_inventory 真源、gc 回退缺 loose、C2 混写物理迁移、批次倒置；沿用 v2 的 `_images` 误数 |
| v3.1 | 2026-12-03 | **数字更正 + 版本归位**：P1-6 改回实测（2,230 / 54.7 MB / 117 个 `_images`）；标注现行版；v1/v2 移入 `历史版本\`；新增附录 B 硬规则。**内容结论不变** |
