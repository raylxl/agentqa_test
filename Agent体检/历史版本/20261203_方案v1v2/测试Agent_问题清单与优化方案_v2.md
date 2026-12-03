# 测试 Agent（agentqa_test）问题清单与优化方案 v2

- **建立**：2026-12-03（v1 同日修订；v1 保留不删）
- **性质**：问题盘点 + 优化方案（**非标准正本**；标准正本在 `公司包\标准体系\`）
- **基线**：《测试Agent全量体检报告_v1》（2026-11-20，15 项发现）
- **方法**：逐条复核磁盘现状（不采信文档自述）+ 2026-12-02/03 实测 + 对 v1 的逐项复核
- **一句话结论**：基线 15 项 → **已修 8、部分修 1（H-1 内容裁定）、仍开 6**；本轮新发现 **11**；合计 **18 项待办**（按 16 个编号组织）。v1 的 P2-6（lanhu_config 乱码）为误报，已销账；v1 把 H-2/M-3/L-5/L-6 记成未修，实际已修；v1 漏掉的 M-2/M-6/M-5/L-1/L-2/L-3 已并入本版。

---

## 0. v1 → v2 修订说明

### 0.1 为什么没有"拍板项"

v1 已把"方案评审"和"系统运行时硬规则 8（重启级/外发级先拍板）"分开，v2 沿用：**执行前不设悬空拍板项**。但有 4 个真实分叉，v2 给默认决定，执行前一句话即可单独回退，不影响其余工作流：

| # | 分叉 | v2 默认决定 | 回退 |
|---|---|---|---|
| 1 | P0-5 业务资产留还是迁 | **迁出** `用例目录/需求目录/计时` 到 `total-case-library`，agent 仓只留标准/流程/工具 | 一句话改为"过渡期保留"，只清产物，P0-5 结论改写 |
| 2 | 宿主全接还是分层 | **能力分层**：ZCode 原生 hooks、Claude 真机验收、其余软闸档；DSH 先探测再决定 | 一句话改为"只保 ZCode + Claude" |
| 3 | 质量指标做多少 | **先做可算集**（四态/通过率/覆盖率/spec 沉淀）；逃逸/漏测/假 PASS 标 N/A 待接数据源 | 一句话改为"先接一站式缺陷源再出表" |
| 4 | 沙箱是什么 | **分发包快照**（不是 clone）；另建真 clone 才做逐文件对比 | 一句话改为"重建为 clone 再比" |

### 0.2 v1 勘误（本版已改，均可磁盘复核）

| # | v1 写法 | 实测 | v2 处理 |
|---|---|---|---|
| 1 | P0-1 "有据工时下限 **≥259h**" | **≈159h**（8 项加总 158.9~162.7h） | 改为 159h；`1130版本_各菜单测试工时与提效分析_v1.md:26` |
| 2 | P1-6 "**102 个 `_images`** / 2,230 文件 / 54.7MB" | **0 个 `_images`**；只有 `images` 7 个子目录 / 179 文件 / 1.3MB（1,086 份顶层 md 对得上） | 改为实测值 |
| 3 | P2-6 "`lanhu_config.json` 的 `_说明` 是 GBK 乱码" | 现文件解码后是**干净中文**（"本机蓝湖默认地址…"），mtime 2026-11-18；v1 自己也写了"Get-Content 乱码是控制台代码页问题" | **整条销账**（误报） |
| 4 | P0-3 "**明文凭证 3 份**" | **2 份明文 + 1 份骨架**：`公司包` 17/17 非空、`dist/内部完整包` 15/15 非空；`dist/prev_2230/同事安全包` 16 个叶子只有 1 个非空（`_说明`），是空骨架 | 改为"2 明文 + 1 骨架"；另补迁移包内凭证（见 P0-3） |
| 5 | P1-2 "9336.lock 停留 16:17（**>24h**）" | 写方案时约 **22.5h**；锁里 `pid=16988`，`tasklist` 已查无此进程 | 改为"进程已死"；锁工具按 PID + 心跳设计 |
| 6 | C1 "bundle 到 `D:\tester\_归档区\`" | **该目录不存在**；实际归档区是 `D:\tester\ZCodetest\_归档区\` | 改为正确路径 |
| 7 | §1 "已修 4 + 仍开 13 + 新发现 4 = 17" | 4+13+4=21；且基线实际是 **已修 8 + 部分修 1 + 仍开 6**，新发现 11；v1 的 17 行与"4+13+4"对不上 | 重做 15→26 映射（见 §2/§4） |
| 8 | P1-5 "只收敛入口脚本 **8 个**"；D "替换 8 个 launch_*.ps1" | 现场 **17 个** launch*.ps1：jt_chrome 9（根 2 + locks 7）、公司包 8（jt_exec/locks 5 + skills 3，其中仅 3 个入 git） | 改为 17 个清单；入仓 3 个优先 |
| 9 | E "沙箱只允许 git clone/pull 产生，可由正本 clone 复现" | 沙箱 **155 文件 / 4.9MB / 无 `.git`**；正本 8,924（含 .git）/ 6,489（不含）；0856 是 7,925/2.5G 快照 | 角色改为"分发包快照"；另建 clone 才做全量对比 |
| 10 | P2-1 "17 个 r47 png / 4.0MB" | 18 个 / 4.2MB（14:47 又落一张） | 改为 18 个；并入 P2-3 |

### 0.3 历次拍板项的最终归宿

| # | 曾经的拍板项 | v2 最终决定 | 依据 |
|---|---|---|---|
| 1 | 质量指标口径 | **双口径并排**（需求线 + 用例数），但先做可算集；逃逸类 N/A 待接 | 发起人拍板 2026-12-03；v2 补数据可得性 |
| 2 | 3.4 GB 迁移 rar | **删除外层 rar**；nested `1_workspace`/`3_zcode_userdata` 含凭证，校验后移出/删除 | 发起人拍板 + SHA256SUMS 19 行可校验 |
| 3 | 主宿主选谁 | **无主宿主 + 能力分层**：ZCode 原生 hooks；Claude 待验收；其余软闸；DSH 先探测 | v2 修订（v1"全接 6 宿主"不可落地） |
| 4 | 是否重写 git 历史 | **不重写**；`git gc --prune=now`；gc 前复制 pack 作真回退 | 新证据：6,842 unreachable，可达仅 29.1MB |
| 5 | 仓库边界 | **业务资产迁出**到 `total-case-library`；agent 仓只留标准/流程/工具 | v2 修订（v1"业务资产保留"与 P0-5 结论矛盾） |
| 6 | 三份副本角色 | 正本 / **分发包快照** / 冷备份 三分 | v2 修订（沙箱不是 clone） |
| 7 | 归档保留期 | 30 天；新增 `cleanup_archive.py --check` 到点检查 | v2 补机制（v1 只有一句话） |
| 8 | 质量指标数据源 | **先做可算集**；逃逸/漏测/假 PASS 等接一站式/ISS 后再出 | v2 新增默认（避免"不新增填报"假承诺） |

---

## 1. 结论摘要

**基线 15 项**：已修 8（H-2/H-3/M-1/M-3/M-4/L-4/L-5/L-6）、部分修 1（H-1 物理已修、内容裁定待 P1-7）、仍开 6（M-2/M-5/M-6/L-1/L-2/L-3）。**本轮新发现 11**（P0-1~P0-5、P1-1~P1-3、P1-6、P2-2、P2-4）。**合计 18 项待办，按 16 个编号组织**（P1-4 合并 M-2/M-6，P1-5 合并 L-2/L-3）。

**最贵的四件事**（都不是"再写一份标准"能解决的）：

1. **宿主闸门只覆盖 ZCode** —— ZCode 8 个 hook 是唯一原生自动闸；Claude 的 `ensure_claude_hooks` 已写未启用；WorkBuddy/CodeX/CodeBuddy 没有 hooks 插槽；DSH 是 DeepSeek harness（bundles/plugins，未看到 skills/hooks 面）。v1 的"六宿主全接"按现设计落不了地。
2. **`.git` 的约 568 MiB 是垃圾**（v1 记 566 MB；可达对象仅 2,611 / 29.1 MB；unreachable 6,842）—— 一次 `gc --prune=now` 可回收；但 `bundle --all` 不含 unreachable，不能当 gc 的回退。
3. **质量侧零度量** —— AiTest 42 份 md 无漏测率/召回/缺陷密度/逃逸率成表；1130 分析自述"下限 **≈159h**"（v1 写成 259h）；逃逸/缺陷无结构化取数源。
4. **仓库混入 87 个非 agent 文件** —— 业务资产与执行产物让"两仓制"做不干净；v2 默认把 `用例目录/需求目录/计时` 迁到 `total-case-library`。

**总原则**：只动**工具层与治理层**，不动任何业务正本（标准体系 / 需求文档 / 用例 / 台账 / 采集器与执行器逻辑）。所有改动带 `--check`/`--dry-run`，可回退。

---

## 2. 复核：已修 8 项 + H-1 部分

| 原编号 | 项 | 复核证据 | 结论 |
|---|---|---|---|
| H-1 | zbase 环境技能双正本 | `Agent本体\skills\zbase-login`、`zbase-log-query`、`devops-login` 均为 junction → `公司包\skills\`；公司包侧为实体 | **物理已修**；内容裁定见 P1-7 |
| H-2 | "⑦收尾段"三份正本三种定义 | `usecase-executor\SKILL.md:152`、`usecase-orchestrator\SKILL.md:75`、`需求流水线台账_v1.md:39` 均统一为"⑤尾部沉淀、⑦=usecase-qc 独立质检" | **已修**（2026-11-20 口径统一） |
| H-3 | rewire 改名/修复无 dry-run | `rewire.py` 已有 `--dry-run` + `rename(dry_run=)` + `make_junction` target 校验 + try/except 逆序回滚 | **已修** |
| M-1 | 历史 `.bak` 被 git 跟踪 | `.gitignore` 含 `*.bak`/`*.bak_*`/`*.pyc`/`locks/`/`dist/`；`git ls-files` 对 `.bak`/`.pyc` 零命中 | **已修** |
| M-2 | hooks 数量三套口径 | 见 P1-4：根 README"5 hooks"、本体 README"7 hooks"、实际 8 脚本 + 1 辅助；**仍未统一** | **仍开 → P1-4** |
| M-3 | 五道质疑/复核/质检触发词撞车 | `usecase-orchestrator\SKILL.md:45` 已列 spec-gate/execution-challenger/defect-challenger/usecase-qc 四道门及时点；各技能 description 已加宾语限定（"用例设计稿""执行判定""提单前""规格"） | **已修** |
| M-4 | 技能里写死公司路径 | 17 个本体 `SKILL.md` + 公司包 `skills` 全文搜索 `D:/tester`、`D:\caiwu`、`C:\Users` → **0 命中** | **已修** |
| M-5 | report_sync 双轨 | 见 P2-1：`report_sync.py` 31,396B 与 `report_sync_lite.py` 3,557B 并存，lite 缺失败/质疑/回写校验 | **仍开 → P2-1** |
| M-6 | 技能清单文档过时 | 见 P1-4：根 README"10 个流程技能"、本体 README"14 实体 + 3 环境"、磁盘实际 17 个目录 | **仍开 → P1-4** |
| L-1 | 临时/缓存混入正式目录 | 见 P2-3：18 个 r47 png / 4.2MB、21 个 `__pycache__`、`_backup_*`/`_git归档`/`_mig` 无到期 | **仍开 → P2-3** |
| L-2 | 入口与 login 脚本泛滥 | 见 P1-5：17 个 launch*.ps1、login 类 18 个文件 + 部署入口 | **仍开 → P1-5** |
| L-3 | 端口硬编码不彻底 | 见 P1-5：171 个 js/cjs 含 9333；入口脚本未收敛 | **仍开 → P1-5** |
| L-4 | 客户端路径写死在 hook/工具层 | `reread_reminder.py:19`、`memory_health_check.py:75`、`rewire.py:31/258` 已用 `ZCODE_HOME`/`CLAUDE_CONFIG_DIR`/`CLAUDE_HOME` 覆盖；残余 `detected_hosts()`（`rewire.py:177`）仍用 `Path.home()/.claude` | **已修（残余一行，并入 A）** |
| L-5 | 文档膨胀与标题冲突 | `requirement-qa-loop\SKILL.md` 标题已改"阶段①"；executor 无成对重复（"沉淀准入""造数自清"各 1 处）；`usecase-pipeline\SKILL.md:46` 已写明 `../usecase-generator/scripts/assemble_universal.py` | **已修** |
| L-6 | 跨平台欠账 | `pathfilter.py` 已读 `pathfilter_layout.json`（OLD/LAYOUT 配置化）且有 `--selftest` roundtrip；`部署.command` 已走 `deploy.py` ASCII 跳板 | **已修** |

> v1 把 H-2/M-3/L-5/L-6 记成未修（其中 H-2 还在 P1-4 里当"仍未统一"证据），实际 11-20 之后已整改。v2 重新对账，避免重复劳动。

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
| 松散对象 | **2,394 个 / 51.27 MiB**（`.git` 总 625 MB；566 MB 是大 pack） |
| 按扩展名聚合（历史全版本） | `.js` 10.1 MB / `.md` 7.7 MB / `.png` 6.4 MB / `.py` 2.6 MB / `.json` 0.8 MB / `.xlsx` 0.7 MB |

**结论**：约 568 MiB 大 pack（v1 记 566 MB，量级一致）是 2026-11-16「git 历史重置为干净单提交」后**从未 gc** 的遗留。`git gc --prune=now` 即可压到 **约 35–45 MB**，**无需重写历史**；`filter-repo` 仅剩 png 6.4 MB + xlsx 0.7 MB 的收益，**不执行**。

**两个必须写明的边界**：
1. `git bundle create --all` **只含 refs 可达对象**，不含 6,842 个 unreachable；它不是 gc 的回退。要真回退，gc 前复制 `.git/objects/pack/*.pack`。
2. `git gc` **只回收本机 `.git`**；GitHub 远端 pack 不受影响，clone 也只拉可达对象。方案写"回收 540 MB"时应注明"仅本机磁盘"。

---

## 4. 问题清单（18 项待办，16 个编号）

### 4.1 P0 —— 正确性 / 安全（5 项）

| 编号 | 问题 | 证据 | 影响 | 工作流 |
|---|---|---|---|---|
| **P0-1** | **质量侧零度量** | `AiTest\` 42 份 md 无漏测率/召回率/缺陷密度/逃逸率成表；`1130版本_各菜单测试工时与提效分析_v1.md:26` 自述"下限 **≈159h**"（v1 写成 ≥259h）；`writeback_pending.jsonl` 字段是 `tc/field/old/new/status`，不是缺陷；台账缺陷数为叙述文字 | 只能证明"跑得通"，不能证明"更快/更准"；工时数字写错会带偏优先级 | B |
| **P0-2** | **宿主闸门只覆盖 ZCode** | 6 个宿主目录全在；ZCode `~/.zcode/cli/config.json` 的 `hooks.events` 注册 **8** 个脚本（PostToolUse 4 / PreToolUse 1 / UserPromptSubmit 1 / Stop 1 / SessionStart 1）；Claude `ensure_claude_hooks` 已写未启用（`~/.claude` → `D:\ClaudeCode`，settings.json 不存在，属真机首验）；`软闸工序包_v1.md §1` 明确 WorkBuddy/Codex/CodeBuddy **无 hooks 插槽**；`~/.dsh` 是 DeepSeek harness（profiles 里是 `@deepseek-ai/dsh-base`/`dsh-web-app` bundle，无 skills/hooks 目录）；`rewire.py:173-179` 的 `detected_hosts()` 只 4 个（无 `.dsh`/`.zcode`） | "六宿主全接"按现设计落不了地；换宿主只有软闸 | A |
| **P0-3** | **凭证与迁移包暴露** | **2 份明文 + 1 份骨架**：`公司包/agent-secrets.json`（17/17 非空）、`dist/_禁发归档_20261117/测试agent_内部完整包/…/agent-secrets.json`（15/15 非空）；`dist/prev_2230/测试agent_同事安全包/…/agent-secrets.json` 16 个叶子仅 1 个非空（`_说明`），是骨架；另 `_mig/extract/ZCode_migration_20261201/迁移步骤.md:104` 自述 `1_workspace` 含 `agent-secrets.json` + `ai-test-bench\.env`、`3_zcode_userdata` 含 `.ssh` 私钥/provider key/Maven 凭据；`_mig/extract` 目前保留 30 天 | 真实暴露面 >3 个文件；删外层 rar ≠ 清凭证 | G + C3 |
| **P0-4** | **Chrome 启动路径** | `C:\Program Files\Google\Chrome\Application\chrome.exe` 实测 **115.0.5790.102**（坏存根）；真 Chrome 在 `%LOCALAPPDATA%\Google\Chrome\Application\`；`jt_chrome/launch_chrome_9334.ps1`/`9336.ps1` 写死 Program Files；现场 **17 个** launch*.ps1，其中 3 个入仓的 `公司包/skills/.../scripts` 用 `@('Program Files', LOCALAPPDATA)` 但顺序把坏的放前面；`pack_for_colleague.py:493-494` 会把 `公司包/skills` 和 `jt_exec` 打进同事包 | 浏览器池不可用；同事首装撞坑 | D |
| **P0-5** | **仓库边界失守** | HEAD 428 文件中 agent 三包仅 341（公司包 222 / 手艺包 63 / Agent本体 56）；其余 87 为业务资产与产物：`用例目录` 39、`_exec_artifacts` 16、`计时` 10、`需求目录` 2、根目录 2 个 xlsx 等；v1 C2 却把 `用例目录/需求目录/计时`（51 个）标"保留"，与 P0-5 结论矛盾 | 与"终态两仓制"冲突；安全包做不干净 | C2 |

### 4.2 P1 —— 可分发 / 可维护（7 项）

| 编号 | 问题 | 证据 | 工作流 |
|---|---|---|---|
| **P1-1** | 三份副本角色不成立 | 正本 `agentqa_test` 8,924 文件（含 `.git`）/ 6,489（不含）；`D:/tester/projects/Zcode_agent/agentqa_test` **155 文件 / 4.9MB / 无 `.git`**（打包子集）；`D:/tester/20261203_0856` **7,925 文件 / 2.5GB**（projects 快照）。"只允许 git clone/pull 产生""可由正本 clone 复现"对现状不成立 | E |
| **P1-2** | 锁无 TTL / 无 PID 校验 | `jt_chrome/locks/9336.lock`：`ts=2026-12-02T08:17:28.825Z`（北京 16:17），`pid=16988`，`tasklist` 查无此进程；`9334.lock` 为 2026-12-03 13:59 DSH 会话，时间格式一 UTC 一本地 | D |
| **P1-3** | `.git` 566 MB 垃圾 | 见 §3：568.10 MiB pack / 7,099 in-pack / 2,611 可达 / 6,842 unreachable / 1,187 blobs 29.1 MB | C1 |
| **P1-4** | 文档口径三套（M-2/M-6） | 根 `README.md:10`"**10** 个流程技能"；`Agent本体\README.md:3`"**14** 个实体技能 + 3 个环境技能联接 + **7** hooks"；磁盘实际 **17** 个技能目录（14 实体 + 3 联接）、`hooks` **8** 脚本 + 1 辅助模块；H-2 已统一（不再算此条） | F |
| **P1-5** | 端口/入口硬编码（L-2/L-3） | `9333` 出现在 `jt_chrome` **171** 个 js/cjs；现场 **17 个** launch*.ps1（jt_chrome 9 + 公司包 8，其中仅 3 个入 git）；login 类 18 个文件 + 部署入口多种命名；v1"8 个"对不上任何一组 | D |
| **P1-6** | 需求库无可信索引 | `需求文档\` 顶层 **1,086** 份 md；**0 个 `_images`**（v1 的 102/2,230/54.7MB 是误数）；实际 `images` 7 个子目录 / 179 文件 / 1.3MB；`lanhu_exec/out/manifests` 17 个 JSON 只是采集清单，不含"现行版"判定 | H |
| **P1-7** | H-1 内容裁定未记录（残余） | `公司包/skills/zbase-log-query/SKILL.md:31` 写"1794923846→2.6 万条模糊命中爆炸"；体检报告记本体旧版说"18 命中=精确"。junction 已统一，但哪版口径正确未记录 | H |

### 4.3 P2 —— 卫生 / 低危（4 项）

| 编号 | 问题 | 证据 | 工作流 |
|---|---|---|---|
| **P2-1** | report_sync 双轨（M-5） | `report_sync.py` 31,396B 与 `report_sync_lite.py` 3,557B 并存；lite 缺失败用例/质疑门/回写校验，主脚本无参数校验 | F |
| **P2-2** | 非 UTF-8 文件 | `jt_chrome/bill2_exec/yz_r4d_probe_db1.json`（0xbf）、`yz_r4h_probe_w100.json`（0xe4）、`.zcode/tmp/hcxw/cert.txt`（0xd0）；全库 12,367 文本文件仅此 3 个解码失败 | G |
| **P2-3** | 卫生与归档无期限（L-1，含 v1 P2-1） | 根 18 个 `r47_*.png` + `recon_v2.tmp`/`rb.tmp`（4.2MB）；21 个 `__pycache__`；`_backup_20261202_cred`、`_backup_20261202_pathfix`、`_git归档`、`_mig/extract`、`_mig/backup` 无到期机制 | G |
| **P2-4** | 蓝湖访客态未文档化 | 新 profile 无登录态 → 横幅"由于打开过分享页，用户状态发生变化，请重新登录"；标准 R11 说"内容可见即可继续"，但 SKILL 前置节没写"何时必须人工登录" | G |

### 4.4 已销账 / 误报 / 已并入

- **v1 P2-6（lanhu_config `_说明` GBK 乱码）**：误报。现文件是干净 UTF-8；v1 自己也写了"Get-Content 乱码是控制台代码页问题"。**销账**。
- **v1 P2-1（根 17 个 r47 png）**：并入 P2-3，实测 18 个 / 4.2MB。
- **H-2 / M-3 / L-5 / L-6**：v1 未计已修，实际已整改；证据见 §2。
- **H-1**：物理已修；内容裁定拆到 P1-7（0.5h 核验）。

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

| 宿主 | 技能接线 | 自动闸 | v2 处置 |
|---|---|---|---|
| ZCode | ✅ | ✅ 8 个 hook | 原生；gate core + 8 个 wrapper；全量 parity |
| Claude Code | ✅ | ⚠ `ensure_claude_hooks` 已写、未启用 | 真机验收前按软闸档；验收后再开 hooks |
| WorkBuddy / Codex / CodeBuddy | ✅ | ❌ 无 hooks 插槽 | `install_hooks()` = no-op；技能 + 软闸工序包；状态标"soft-gate" |
| DSH（DeepSeek harness） | 未验证 | 未验证 | **先探测**：是否读 `SKILL.md`、是否有 hooks/插件面；确认前不写 `hosts/dsh.py`，只登记软闸 |

**改**
- `rewire.py`：把 `ensure_hooks()` / `ensure_claude_hooks()` 的重复逻辑抽到 `hosts\*`；主流程遍历适配器；`--auto` 纳入 `.zcode`/`.workbuddy`/`.claude`/`.codex`/`.codebuddy`/`.dsh`（`.dsh` 只探测能力，不强行接线）。
- 适配器**必须**有 `parse_event()` / `emit_decision()`：ZCode 与 Claude 的 stdin JSON、退出码/输出协议不同；没有这两层，A 的"逐字一致"不成立。
- **保 8 个 hook**：`block_master_edit`、`reread_reminder`、`paiban_ledger_reminder`、`memory_guard`、`activity_trace`、`session_memory_context`、`turn_in_trace`、`turn_out_trace`。`session_memory_context` 不是"计时打点"，是 SessionStart 注入，wrapper 必须保留；验收要做 **8 个 hook 的逐项 parity**，不是只测正本拦截。
- **L-4 残余**：`detected_hosts()` 改用 `CLAUDE_HOME`/`ZCODE_HOME`（一行），避免 `CLAUDE_CONFIG_DIR` 机器上误判。

**验收**
1. 同一批文件改动，ZCode hook 与手工 `python qa_gate.py check --stage 生成 --files …` 的**判定**逐字一致（trace 时间戳除外）。
2. `rewire --status --auto` 列出 6 个宿主及能力档（native / pending / soft-gate / probe）。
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

**验收**：每个指标可回溯到 `文件:行号` 或明确 N/A；`--write` 幂等；`--check` 全绿；无编造数据。

### C. 仓库治理（治 P0-5、P1-3）

#### C1 回收 540 MB（安全，不重写历史）

```bash
cd D:/tester/ZCodetest/agentqa_test
git count-objects -vH                                  # 留基线
mkdir -p D:/tester/ZCodetest/_归档区/20261203_git_pack
cp .git/objects/pack/*.{pack,idx,rev} \
   D:/tester/ZCodetest/_归档区/20261203_git_pack/       # 真回退：复制全部 pack（unreachable 在里面）
git bundle create D:/tester/ZCodetest/_归档区/agentqa_test_pre_gc.bundle --all
                                                       # 仅 refs 可达历史；不是 gc 回退
git gc --prune=now                                     # 不用 --aggressive
git count-objects -vH                                  # 目标 35–45 MB
```

- 触发 `filter-repo` 的条件不变：gc 后 `size-pack` 仍 >100 MB（当前预判不会）。
- **写明**：只回收本机 `.git`；远端 GitHub pack 不受影响。

#### C2 仓库边界（v2 默认：业务资产迁出）

| 类别 | 处置 | 理由 |
|---|---|---|
| `用例目录\`、`需求目录\`、`计时\`（51 个） | **默认迁出**到 `D:/tester/ZCodetest/total-case-library`（或独立业务仓）；迁完 `git rm -r --cached` + `.gitignore` | v2 修订：v1"保留"与 P0-5 结论矛盾；agent 仓只放标准/流程/工具 |
| `_exec_artifacts\`、`公司包\lanhu_exec\out\`、根 `r47_*.png`、`recon_v2.tmp`、`rb.tmp`、`*_probe_*.json`、`cert.txt` | `git rm --cached` + `.gitignore`；**只脱离跟踪，不删本地文件** | 可再生产物，不是资产 |
| 12 个已跟踪 PNG（11 个 `公司包/skills/**/scripts/` + 1 个 `公司包/jt_exec/pw_layered/org_ZTOSH001_after.png`；登录/机构/租户证据图） | **保留** | 技能文档证据，不是执行产物 |
| `公司包\lanhu_exec\vendor\mermaid.min.js`（5.28 MB） | **保留** | 离线流程图渲染依赖，删了会破采集 |

- **回退**：迁出前 `git branch backup/pre-boundary`；`git reset --mixed <commit>` 恢复跟踪；本地文件不删。
- 若用户不同意迁出：改为"过渡期保留"，只清产物，并把 P0-5 结论改写为"私有仓全量、只清产物"。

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

**新增** `Agent本体\tools\port_registry.json`：端口 → 用途单一真源（9333 鲸天交互 / 9334 蓝湖与 AI 执行 / 9335 执行 / 9336 回归 / 9338 ZBASE / 9340 备用；9337/9339/9341 先按 locks 实测登记，未确认用途前标 `legacy`）；入口脚本从 registry 读；其余 legacy 只登记不追。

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
- 数据源：**`rewire.py` 的 `hook_templates()`**（仓内唯一真源）+ `skills\` + `port_registry.json`；`~/.zcode/cli/config.json` 只作"部署检查"，不作生成源；
- 输出分类数：流程技能（10）/ 实体技能（14）/ 环境技能（3）/ 合计（17）；hooks：**5 道闸 / 8 个脚本 + 1 辅助**；端口表；
- `--check`：与三份 README 现状比对，不一致 exit 1；README 用 `<!-- AUTO:skills -->` / `<!-- AUTO:hooks -->` 占位；
- 三份 README 保留各自语义：根 README 写"10 个流程技能"，本体 README 写"14 实体 + 3 环境"，不要统一成一个 17。

**改**
- `report_sync_lite.py` 降级为 `report_sync.py --lite` 的薄封装；主脚本补参数校验；
- H-2 已统一，不再改 ⑦ 定义；
- 不再处理 v1 P2-6（误报）。

**验收**：`gen_inventory.py --check` 全绿；三份 README 的分类数各自正确；hooks 显示"5 道 / 8 脚本 + 1 辅助"；`report_sync_lite` 只调用主脚本。

### G. 卫生与安全（治 P0-3、P2-2、P2-3、P2-4）

- **凭证**：
  - `secrets_audit.py` 改为**按内容**判定（有非空凭证字段才算），扫 `agent-secrets*.json`、`.env`、已知迁移/备份目录；骨架（仅 `_说明` 非空）白名单；
  - `dist/_禁发归档_*/测试agent_内部完整包/…/agent-secrets.json` 改 `***REDACTED***`；骨架保留；
  - C3 已处理 nested `1_workspace`/`3_zcode_userdata`；`pack_for_colleague.py` 出口门禁追加内容扫描（现只做路径排除）；
  - `D:/tester` 新增 `README_敏感.md`，写明 rar/zip 含明文凭证、禁止外发。
- **编码**：
  - `check_encoding.py` 固化本轮扫描；`jt_chrome/bill2_exec/*.json` 进 `binary-ok` 白名单或转 UTF-8；`cert.txt` 先确认消费方，再决定转换/归档（不要盲转证书）。
- **卫生**：
  - 根 18 个 `r47_*.png` + `recon_v2.tmp`/`rb.tmp` → 移入 `_归档区\20261203_根目录清收\`（**移动不删除**）；
  - 21 个 `__pycache__` 全量删除（可再生）；
  - `_backup_20261202_cred`、`_backup_20261202_pathfix`、`_git归档`、`_mig/extract`、`_mig/backup`：`cleanup_archive.py --check` 登记 30 天到期，到期提醒/归档；不立即删。
- **蓝湖访客态**：`lanhu-req-extract\SKILL.md` 前置节补"新 profile 首次采集前需人工登录一次"的触发条件与判断方法。

**验收**：`secrets_audit.py` 只白名单骨架；`check_encoding.py` 只剩白名单文件；根目录文件数降到白名单内；`cleanup_archive.py --check` 列出 30 天到期项。

### H. 核验与索引（治 P1-6、P1-7）

**P1-6 需求库索引**：新增 `Agent本体\tools\gen_req_index.py`：
- 扫 `需求用例库\需求文档` 顶层 1,086 份 md + `images`（7 子目录 / 179 文件）；读 `公司包/lanhu_exec/out/manifests` 17 个 JSON；
- 解析文件名 `_vN`，输出 `需求文档\_index.json`：文件名、版本、是否现行、更新时间、来源 manifest；
- `--check`：同一需求多个"现行"候选、manifest 与磁盘缺项、无版本文件名 → 红；
- **只读生成，不改任何需求文档**。

**P1-7 H-1 内容裁定**：
- 用同一单号 `1794923846`（短数字）与完整 `wbmsEventConsumerId`（含字母前缀）各跑一次 `zlog_query`，记录命中数；
- 把结论写回 `公司包/skills/zbase-log-query/SKILL.md:31`（若公司包版正确则保留"2.6 万条模糊命中爆炸"；若本体旧版正确则改回并注明证据）；
- 在技能里加一行"单号口径实测记录（日期/命中数）"。

**验收**：`gen_req_index.py --check` 无"多个现行"未解释项；P1-7 有实测记录，且 SKILL.md 不再自相矛盾。

---

## 6. 实施批次

| 批次 | 内容 | 预估 | 依赖 |
|---|---|---|---|
| **0** | 写 v2 到 `Agent体检\` | 已完成 | — |
| **1（P0）** | A 反宿主化（能力分层 + payload + 8 hook parity + L-4 残余）+ D 环境自愈（Chrome 17 脚本 + lock PID/心跳）+ C1 `git gc`（复制 pack）+ C3 删 rar/移 nested 凭证 + P1-7 H-1 核验 | 2 天 | 无 |
| **2（P0）** | B 质量度量（可算集 + N/A）+ C2 仓库边界（业务资产迁出/产物脱跟踪）+ G 的 P0-3 凭证收敛 | 1.5 天 | 批次 1 |
| **3（P1）** | E 副本治理（角色/比较集）+ F 口径单源（gen_inventory/report_sync）+ H 需求索引（P1-6） | 1 天 | 批次 2 |
| **4（P2）** | G 的 P2-2/P2-3/P2-4（编码/归档/lanhu）+ F 的 P2-1（report_sync_lite） | 1 天 | 批次 1 |

**每批回归五步**：
1. `rewire --status --auto` 六宿主/能力档全绿；
2. `qa_gate.py check` 通过 + 8 个 hook parity（trace 时间戳除外）；
3. 起一个浏览器 + 蓝湖 dry-run 采集；
4. 台账无副作用；
5. 记录 `git count-objects -vH`（批次 2 起加 `metrics_quality.py --check`）。

**批次结束更新**：v2 §4 对应行的状态（开/关/挂账），不另开文档。

---

## 7. 风险与回退

| 风险 | 处置 / 回退 |
|---|---|
| 改 hooks 封装致闸门失效 | 8 个 hook 逐个"旧 vs 新"parity；trace 只比事件/字段，不比时间戳；不一致回滚薄封装 |
| `gc --prune=now` 误删 | gc 前复制 `.git/objects/pack/*.pack` 到 `_归档区\20261203_git_pack\`；`bundle --all` 只当可达历史备份，不当 gc 回退；承认旧 unreachable 历史不保留 |
| 删 rar 不可逆 | `sha256sum -c` 19 行全绿才动；nested rar 含 `.ssh`/凭证，校验后移出/删除；记录 SHA256SUMS 结果 |
| 仓库边界变更打断同事 | `git rm --cached` 不动本地文件；迁出前 `git branch backup/pre-boundary`；变更前广播；`git reset --mixed <commit>` 恢复跟踪 |
| 清理误删 | 一律"移入 `_归档区\`"，不 `rm`；`--dry-run` 先出清单；C3 是唯一例外，单独登记 |
| 质量指标口径争议 | 先出口径 + 可得性表；可算的照算，不可算的 N/A + 原因；不新增人工填报 |
| 锁 TTL 误释放 | PID 存活 + heartbeat 续期 + 按端口 TTL；`gc` 先判 PID，再判年龄 |
| 副本比较误红 | 按角色选比较集；不同角色输出"不可比"；`--strict` 只对同角色 |
| 迁移包凭证残留 | C3 移出/删除 nested `1_workspace`/`3_zcode_userdata`；`secrets_audit` 扫内容与已知敏感文件名 |

**明确不做**
- 不改采集器 / 执行器业务逻辑；
- 不重写标准与用例；
- 不合并 login/部署入口（只登记，留待后续；v1 的 26 种命名未逐项枚举）；
- 不执行 `filter-repo`（除非 gc 后 `size-pack` >100 MB）；
- 不动 `_mig\backup` 的 30 天保留期（nested 凭证 rar 除外，按 C3 处理）。

---

## 8. 假设

1. **宿主**：6 个宿主目录当前都存在，但能力不同；v2 按"能力分层"实现，DSH 先探测再决定是否写适配器。
2. **质量指标**：可算集（四态/通过率/覆盖率/spec 沉淀/复测）有数据；逃逸/漏测/假 PASS 需接一站式/ISS 或 qc 结构化后才能出，暂 N/A。
3. **副本**：`projects\Zcode_agent` 是分发包快照（155 文件、无 `.git`）；`20261203_0856` 是冷备份（7,925 文件/2.5GB）；二者不是 clone，不能与正本逐文件全量比较。
4. **依赖**：只新增文件与标准库/已有 requests/playwright，不引入外部依赖。
5. **仓库边界**：默认把 `用例目录/需求目录/计时` 迁到 `total-case-library`；若不同意，改为"过渡期保留"并改写 P0-5。

---

## 附：本文档与既有文档的关系

| 文档 | 关系 |
|---|---|
| `Agent体检\测试Agent全量体检报告_v1.md`（11-20） | **基线**；本文档复核其 15 项：已修 8、部分修 1、仍开 6 |
| `Agent体检\测试Agent全量体检整改验收_v1.md` | 早期 4 项修复验收记录；v2 补充 H-2/M-3/L-4/L-5/L-6 的后续整改 |
| `Agent体检\测试Agent_问题清单与优化方案_v1.md` | v1 保留不删；v2 修正其 10 处事实/覆盖问题（§0.2） |
| `AiTest\Agent全景总览_当前agent_v2.md` | 现状盘点（非标准正本） |
| `Agent与工作区文件存放位置标准_v1.md` | 存放规则正本；v2 §5.E 的副本角色将写为其附录 |
| `公司包\标准体系\` | 业务标准正本；本文档**不修改**其中任何文件 |
