# 测试 Agent（agentqa_test）问题清单与优化方案 v1

- **建立**：2026-12-03
- **性质**：问题盘点 + 优化方案（**非标准正本**；标准正本在 `公司包\标准体系\`）
- **基线**：《测试Agent全量体检报告_v1》（2026-11-20，15 项发现）
- **方法**：逐条复核磁盘现状（不采信文档自述）+ 2026-12-02/03 实测（接线自检、CDP 接管、启动脚本、git 对象统计）
- **一句话结论**：已修 **4** 项、仍开 **13** 项、本轮新发现 **4** 项 —— 共 **17** 项待办；最贵的四件事全部与"再写一份标准"无关。

---

## 0. 为什么方案里总有一个"拍板项"

这是本文档第一版就改掉的东西，记在这里备查。

**原因两条**：
1. 这套系统自己的硬规则（《Agent与工作区文件存放位置标准_v1》硬规则 8）规定"重启级/外发级操作先宣告、拍板后再执行"。制定方案时把这条**从"系统运行时规则"误用到了"方案评审"上**，于是每轮都留一个口子，方案永远收敛不了；
2. 有几件事确实不可逆（删 3.4 GB、重写 git 历史、改仓库边界），不敢替发起人做。

**本版处置**：所有事项**全部给出默认决定并落定**，不留开口；不可逆操作全部配"前置校验"或"回退路径"。

### 0.1 历次拍板项的最终归宿

| # | 曾经的拍板项 | 最终决定 | 依据 |
|---|---|---|---|
| 1 | 质量指标口径 | **双口径并排**（需求线 + 用例数） | 发起人拍板 2026-12-03 |
| 2 | 3.4 GB 迁移 rar | **删除** | 发起人拍板 + 已核验 24/24 冗余（§5.C3） |
| 3 | 主宿主选谁 | **无主宿主**（host-agnostic core + 薄适配器） | 发起人拍板 2026-12-03 |
| 4 | 是否重写 git 历史 | **不重写**，仅 `git gc` | 新证据：566 MB 里 95% 是垃圾（§3） |
| 5 | 仓库边界 | **执行**：产物脱离跟踪，业务资产保留 | 默认决定（可回退，§5.C2） |
| 6 | 三份副本角色 | 正本 / 沙箱 / 冷备份 三分 | 默认决定（§5.E） |
| 7 | 归档保留期 | 30 天 | 默认决定（§5.E、§5.G） |

> 本文档无未决项。第 5~7 项若在执行前有异议，一句话即可单独回退，不影响其余工作流。

---

## 1. 结论摘要

以《测试Agent全量体检报告_v1（2026-11-20，15 项）》为基线逐条复核现状：**已修 4 项、仍开 13 项**，叠加本轮实测新发现 **4 项**，共 **17 项待办**。

**最贵的四件事**（都不是"再写标准"能解决的）：

1. **无主宿主不成立** —— 本机 `.zcode`/`.workbuddy`/`.claude`/`.codex`/`.codebuddy`/`.dsh` 六个宿主目录全在，但闸门实现只覆盖 ZCode + Claude 两家；
2. **`.git` 的 566 MB 是垃圾**（可达对象仅 29.1 MB）—— 一次 `gc` 就能回收，与"重写历史"无关；
3. **质量侧零度量** —— 只有工时下限（≥259h，且自认"真实投入远高于此"），没有漏测率/召回/缺陷密度；
4. **仓库混入 87 个非 agent 文件** —— 业务资产与执行产物让"两仓制"永远做不干净。

**总原则**：只动**工具层与治理层**，不动任何业务正本（标准体系 / 需求文档 / 用例 / 台账 / 采集器与执行器逻辑）。所有改动带 `--check`/`--dry-run`，可回退。

---

## 2. 复核：已修的 4 项（销账）

| 原编号 | 项 | 复核证据 | 结论 |
|---|---|---|---|
| H-1 | zbase 环境技能双正本 | `Agent本体\skills\zbase-login`、`zbase-log-query` 现均为 **junction** → `公司包\skills\`；公司包侧为实体 | 已修 |
| H-3 | rewire 改名/修复无 dry-run | `rewire.py` 已有 `--dry-run` 参数与 `rename(dry_run=)` 全套 `[DRY-RUN]` 分支 | 已修 |
| M-1 | 历史 `.bak` 被 git 跟踪 | `.gitignore` 含 `*.bak`/`*.bak_*`/`*.pyc`/`locks/`/`dist/`；`git ls-files` 对 `.bak`/`.pyc` 零命中 | 已修 |
| M-4 | 技能里写死公司路径 | 17 个 `SKILL.md` 全文搜索 `D:/tester`、`D:\caiwu`、`C:\Users` → **0 命中** | 已修 |

> 这 4 项说明"体检 → 整改 → 验收"闭环真跑过，不必重复做。

---

## 3. 关键新证据：`.git` 的 95% 是垃圾

| 指标 | 值 |
|---|---|
| 仓库 | `git@github.com:raylxl/agentqa_test.git`（私有仓，过渡期全量） |
| 提交数 | 224 |
| HEAD 跟踪文件 | **428** |
| pack 文件 | `pack-428508ff…` **566.58 MB** + 1 MB + 0.33 MB |
| in-pack 对象 | **7,099** |
| 全部 refs 可达对象 | **2,611** |
| unreachable 条目（`git fsck --unreachable --no-reflogs`） | **6,842** |
| 可达 blob（去重，1,187 个）总体积 | **29.1 MB** |
| 最大单个可达 blob | `公司包\lanhu_exec\vendor\mermaid.min.js`（5.28 MB） |
| 按扩展名聚合（历史全版本） | `.js` 10.1 MB / `.md` 7.7 MB / `.png` 6.4 MB / `.py` 2.6 MB / `.json` 0.8 MB / `.xlsx` 0.7 MB |

**结论**：566 MB 大 pack 是 2026-11-16「git 历史重置为干净单提交」后**从未 gc** 的遗留。`git gc --prune=now` 即可压到 **约 35–45 MB**，**无需重写历史**；`filter-repo` 仅剩 png 6.4 MB + xlsx 0.7 MB 的收益，**不执行**。

---

## 4. 问题清单（17 项）

### 4.1 P0 —— 正确性 / 安全（5 项）

| 编号 | 问题 | 证据 | 影响 |
|---|---|---|---|
| **P0-1** | **质量侧零度量** | `AiTest\` 42 份 md 中无漏测率/召回率/缺陷密度/逃逸率成表（`逃逸` 仅出现在《测试策略与风险治理标准》条文里）；《1130版本_各菜单测试工时与提效分析_v1.md》自述"有据工时**下限 ≥259h**""**真实投入远高于此**" | 只能证明"跑得通"，不能证明"更快/更准"；对外汇报无质量抓手 |
| **P0-2** | **无主宿主不成立** | 六个宿主目录全部存在（`.zcode`/`.workbuddy`/`.claude`/`.codex`/`.codebuddy`/`.dsh`）；但 `rewire.py` 的 hooks 实现只有 `ensure_hooks()`（ZCode `config.json`）与 `ensure_claude_hooks()`（Claude `settings.json`）两套**各自独立**的代码；WorkBuddy/Codex/CodeBuddy 只有技能接线、没有 hook 接线；DSH 完全未适配 | 换宿主即降级为"人肉软闸"；新增一个宿主就要复制一份 hook 逻辑 |
| **P0-3** | **明文凭证 3 份** | `公司包\agent-secrets.json`（1,132 B）+ `dist\_禁发归档_20261117\测试agent_内部完整包\…`（925 B）+ `…\prev_2230\…`（573 B）；另有 `agent-secrets.template.json`（743 B，空骨架，允许） | 防线只剩《新机还原_操作说明》里"请妥善保管，勿上传公开网盘"一句纪律 |
| **P0-4** | **环境启动即坏（实测）** | `jt_chrome\launch_chrome_9334.ps1`、`launch_chrome_9336.ps1` 写死 `C:\Program Files\Google\Chrome\Application\chrome.exe`，该目录是坏掉的 115 版存根 → 实测报 `side-by-side configuration is incorrect`；真实 Chrome 在 `%LOCALAPPDATA%\Google\Chrome\Application\` | 同事首装必撞；浏览器池不可用 = 执行侧全线阻塞 |
| **P0-5** | **仓库边界失守** | HEAD 428 文件中 agent 三包仅 341（公司包 222 / 手艺包 63 / Agent本体 56）；其余 87 为业务资产与产物：`用例目录` 39、`_exec_artifacts` 16、`计时` 10、`需求目录` 2、根目录 `外部参考价_AI测试流程执行统计表.xlsx`/`平台价格_AI测试流程复盘.xlsx` 等 | 与"终态两仓制"冲突；只要业务资产在仓里，安全包永远做不干净 |

### 4.2 P1 —— 可分发 / 可维护（6 项）

| 编号 | 问题 | 证据 |
|---|---|---|
| **P1-1** | 三份副本漂移，无真源判定 | `ZCodetest\agentqa_test` 8,923 文件 / 880.3 MB（git 正本） vs `projects\Zcode_agent\agentqa_test` 155 文件 / 4.4 MB vs `20261203_0856\projects\Zcode_agent\agentqa_test` 155 文件 / 4.4 MB（后两者文件数相同、时间差 4 分钟） |
| **P1-2** | 锁无 TTL | `jt_chrome\locks\9336.lock` 停留于 2026-12-02 16:17（>24h）；"是否占用"靠人读时间戳 |
| **P1-3** | `.git` 566 MB 垃圾 | 见 §3 |
| **P1-4** | 文档口径三套 | 根 `README.md:10` 写"**10** 个流程技能"；`Agent本体\README.md:3` 写"**14** 个实体技能 + 3 个环境技能联接 + **7** hooks"；磁盘实际 **17** 个技能目录（14 实体 + 3 联接）、`config.json` 注册 **8** 个 hook + 1 个辅助模块 `_company_profile.py`；另"⑦收尾段"在三份正本里三种定义（体检 H-2 仍未统一） |
| **P1-5** | 端口/入口硬编码 | `9333` 出现在 `jt_chrome`/`jet_chrome` 下 **171** 个 js/cjs；login 与部署入口 **26 种文件名**（`login_9333~9340`、`chrome_jt_login_*` 7 变体、`pw_login*`、`部署.bat`×3 等） |
| **P1-6** | 需求库无可信索引 | `需求文档\` 1,086 份 md + 102 个 `_images\`（2,230 文件 / 54.7 MB），现行版靠人工看文件名 `_vN`，无机器可校验的"现行版"清单 |

### 4.3 P2 —— 卫生 / 低危（6 项）

| 编号 | 问题 | 证据 |
|---|---|---|
| P2-1 | 根目录残渣 | `ZCodetest\` 根 17 个 `r47_*.png` + `recon_v2.tmp`/`rb.tmp`，共 4.0 MB |
| P2-2 | report_sync 双轨 | `公司包\jt_exec\report_sync.py`（31 KB）与 `report_sync_lite.py`（3 KB）并存，对账口径分裂 |
| P2-3 | 非 UTF-8 文件 | `jt_chrome\bill2_exec\yz_r4d_probe_db1.json`、`yz_r4h_probe_w100.json`、`.zcode\tmp\hcxw\cert.txt`（全库 12,367 文本文件扫描，仅此 3 个解码失败） |
| P2-4 | 归档无期限 | `__pycache__` 散落 tools/hooks/标准体系；`_backup_20261202_cred`、`_backup_20261202_pathfix`、`_git归档` 无到期 |
| P2-5 | 蓝湖访客态未文档化 | 新 profile 无登录态 → 横幅"由于打开过分享页，用户状态发生变化，请重新登录"；标准 R11 说明"内容可见即可继续"，但"何时必须人工登录"未写进 SKILL 前置节 |
| P2-6 | `lanhu_config.json` 的 `_说明` 是 GBK 乱码 | 该 JSON 能通过 UTF-8 解码（说明字节合法），但字段内容是乱码 —— 属于"写入时就错"，非显示问题 |

> 附：全库编码扫描结论 —— 12,367 个文本文件中仅 3 个非 UTF-8。此前用 `Get-Content` 看到的大面积乱码是**控制台代码页显示问题**，文件本身干净，不作为问题登记。

---

## 5. 优化方案（7 个工作流）

### A. 反宿主化：闸门核心 + 薄适配器（治 P0-2）

**目标**：闸门逻辑只写一份，宿主只做"接线"；新增宿主 ≤50 行。谁用谁就是宿主，**没有主宿主**。

```
Agent本体\
  gate\                     # 宿主无关闸门核心（纯逻辑，不 import 任何宿主 API）
    __init__.py
    core.py                 # 5 道闸门：正本拦截 / 改后重读 / 拍板对账 / 记忆守卫 / 计时打点
    cli.py                  # qa_gate.py check --stage 生成|执行|收尾 [--files ...] [--json]
                            #           trace begin|end --id <册名> --phase <阶段>
  hosts\                    # 薄适配器，每个实现 base.py 的 4 个方法
    base.py                 # detect() / skills_dir() / install_hooks() / uninstall()
    zcode.py  claude.py  workbuddy.py  codex.py  codebuddy.py  dsh.py
  hooks\                    # 保留文件名（兼容），内容降为 3 行 subprocess 转调 gate/cli.py
```

**改**
- `rewire.py`：把 `ensure_hooks()` / `ensure_claude_hooks()` 的重复逻辑抽到 `hosts\*`，主流程改为遍历适配器；`--auto` 复用已存在的 `detected_hosts()` 自动纳入全部 6 个宿主；
- 新增 `hosts\dsh.py`（探测 `%USERPROFILE%\.dsh`，本机存在）；
- 各 `hosts\*.py` 的 `install_hooks()` 只负责"把 `qa_gate.py check --stage X` 写进该宿主自己的配置文件"，不含任何判定逻辑。

**验收**
1. 同一批文件改动，分别由 ZCode hook 与手工 `python qa_gate.py check --stage 生成 --files …` 触发，输出**逐字一致**；
2. `rewire --status --auto` 列出 6 个宿主及各自接线状态；
3. 把六个宿主目录全部改名（模拟"无宿主"环境）后，`qa_gate.py check` 仍能独立跑通；
4. 新增一个假宿主（`hosts\fake.py`）只需实现 4 个方法，且不改 `gate\` 与 `rewire.py` 主流程。

### B. 质量度量：双口径（治 P0-1）

**新增**
- `AiTest\质量度量口径_v1.md` —— 只定义口径，不填数：

| 指标 | 公式 | 取数源 |
|---|---|---|
| **漏测率（需求线口径）** | 上线后逃逸缺陷数 ÷ 该需求线已交付用例数 | `需求流水线台账_v1.md` + `writeback_pending.jsonl` |
| **漏测率（用例口径）** | 逃逸缺陷数 ÷ 已执行用例数 | 同上 + `_exec_artifacts\` |
| 缺陷检出密度 | 该需求线缺陷数 ÷ 用例数 | 执行结果 |
| 假 PASS 率 | qc 判定假 PASS 数 ÷ PASS 数 | `usecase-qc` 记录 |
| 复测通过率 / 四态分布 | 固定定义 | 台账四态 |

- `Agent本体\tools\metrics_quality.py` —— 从**已有**记录取数，双口径**并排输出**（防单口径被游戏化）；`--check` 10 秒内出表；输出 `AiTest\质量度量_当前_v1.md` + `quality_metrics.json`。

**改**
- 《1130版本_各菜单测试工时与提效分析_v1.md》追加"质量侧对照"节，明确"工时下限"与"质量结论"分栏，杜绝用提效数字代替质量结论。

**验收**：指标全部可回溯到 `文件:行号`；表内无"待补"占位；`metrics_quality.py --check` 幂等。

### C. 仓库治理（治 P0-5、P1-3）

**C1 回收 540 MB（安全，不重写历史）**

```bash
git count-objects -vH                                                   # 留基线
git bundle create D:\tester\_归档区\agentqa_test_pre_gc.bundle --all     # 回退用
git gc --prune=now --aggressive
git count-objects -vH                                                   # 目标 35–45 MB
```

- 触发 `filter-repo` 的条件：gc 后 `size-pack` 仍 >100 MB（当前预判不会）。

**C2 仓库边界（默认执行）**

| 类别 | 处置 | 理由 |
|---|---|---|
| `用例目录\`、`需求目录\`、`计时\` | **保留** | 业务资产，私有仓全量设计 |
| `_exec_artifacts\`、`公司包\lanhu_exec\out\collect_cache\`、`*.png` 截图 | `git rm --cached` + `.gitignore` | 可再生产物，不是资产；**只脱离跟踪，不删本地文件** |
| `公司包\lanhu_exec\vendor\mermaid.min.js`（5.28 MB） | 保留 | 离线流程图渲染依赖，删了会破采集 |

**回退**：`git reset --mixed <pre-gc-commit>` 即恢复跟踪关系。

**C3 删除冗余 rar（已核验）**

- 核验：`tar -tf ZCode_migration_20261201.rar` 出 **24** 个文件条目，与已解压的 `_mig\extract\ZCode_migration_20261201\`（24 文件 / **3,548.8 MB**）逐项对应；3 条差异均为假差异（`_installers`/`_logs` 只是目录条目；其余 1 条是 bsdtar 对 RAR 内 GBK 文件名的显示乱码，实际即 `迁移步骤.md`）；
- **删除前最后一道保险**：用 `_mig\extract\…\SHA256SUMS.txt` 校验三个嵌套 rar（`1_workspace.part*`、`2_devrepos_libreoffice.part*`、`3_zcode_userdata.rar`），**全绿才删**，任一不匹配即中止并出报告；
- 回收 **3.43 GB**；`_mig\extract`（3.55 GB）与 `_mig\backup` 暂留，登记 30 天保留期后单独清理（不在本次范围）。

### D. 环境自愈（治 P0-4、P1-2、P1-5）

**新增**
- `jt_chrome\launch_chrome.ps1`（统一入口，`-Port` 参数）**替换** 8 个 `launch_*.ps1`：Chrome 路径按 `%LOCALAPPDATA%` → `%ProgramFiles%` → 注册表 `App Paths\chrome.exe` 顺序探测，全失败给出安装指引；启动后自动 CDP 探活，返回 `__STARTED__ <version>` / `__FAILED__ <原因>`；旧文件名保留 3 行薄封装（向后兼容）；
- `jt_chrome\lock.py`：`acquire/release/list/gc`，锁文件带 `expires_at`（默认 60 分钟）；`list` 标红过期锁；`gc` 清理 >24h 残留；
- `Agent本体\tools\port_registry.json`：端口 → 用途单一真源（9333 鲸天交互 / 9334 蓝湖与 AI 执行 / 9335-9336 鲸天 / 9338 ZBASE / 9340 备用），脚本从 registry 读。

**改**
- 171 处 `9333` 硬编码**只收敛入口脚本 8 个**（被 `pool_run.sh` / `browser_pool` 调用者），其余标记 `legacy` 不追。

**验收**：`launch_chrome.ps1 -Port 9341` 在 `Program Files` 版本损坏的机器上仍能起；`lock.py list` 能列出 9336 残留锁并 `gc` 掉；`rewire --status` 保持全绿。

### E. 副本治理（治 P1-1）

**定角色**（写入《Agent与工作区文件存放位置标准_v1》附录）

| 位置 | 角色 | 允许的操作 |
|---|---|---|
| `ZCodetest\agentqa_test` | **唯一正本**（git） | 一切写操作 |
| `projects\Zcode_agent` | 部署验证沙箱 | **只允许 `git clone`/`git pull` 产生**，禁止手工拷贝 |
| `20261203_0856\` | 一次性冷备份 | 只读；30 天后归档或删除 |

**新增** `Agent本体\tools\verify_copies.py`：对三份算 `sha256(文件名+内容)` 清单，输出差异报告；`--strict` 时若沙箱与正本不一致则 exit 1。

**改**：`.gitignore` 补 `dist/_禁发归档_*/`、`*_probe_*.json`、`r47_*.png`、`cert.txt`。

**验收**：`verify_copies.py` 输出"三份一致"或"差异已登记"；`git count-objects -vH` 的 `size-pack` 记录在案并下降。

### F. 口径单源（治 P1-4、P2-2、P2-6）

**新增** `Agent本体\tools\gen_inventory.py`：
- 从 `skills\`、`hooks\`、`config.json`、`port_registry.json` **生成**技能表 / hooks 表 / 端口表；
- `--check`：与文档现状比对，不一致 exit 1（可挂 pre-commit 或 CI）；
- 三份 README 的清单段改为 `<!-- AUTO:skills -->` 占位 + 生成器回填，从此不再手写数字。

**改**
- `report_sync_lite.py` 降级为 `report_sync.py --lite` 的薄封装（保留 CLI，去掉双实现）；
- `lanhu_config.json` 的 `_说明` 用 UTF-8 重写。

**验收**：`gen_inventory.py --check` 全绿；三份 README 技能数均为 17、hooks 均为"8 注册 + 1 辅助"。

### G. 卫生清理（治 P2-1/3/4/5、P0-3）

- 根 17 个 `r47_*.png` + `recon_v2.tmp` + `rb.tmp` → 移入 `_归档区\20261203_根目录清收\`（**移动不删除**，符合"只增不覆盖"）；
- `__pycache__` 全量删除（已被 `.gitignore` 覆盖，可再生）；
- 3 个非 UTF-8 文件：`_exec_artifacts` 类的进 `binary-ok` 白名单，`cert.txt` 转 UTF-8；
- 新增 `Agent本体\tools\check_encoding.py`（把本轮一次性扫描固化为可重复检查）；
- 新增 `Agent本体\tools\secrets_audit.py`：全盘扫 `agent-secrets*.json`，除白名单 1 份外任何命中即 **exit 1**；两处 `dist\_禁发归档_*\` 内的 secrets 改 `***REDACTED***` 占位；`pack_for_colleague.py` 出口门禁**追加内容扫描**（现只做路径排除，会漏内容）；
- `D:\tester` 新增 `README_敏感.md`，把"rar/zip 含明文凭证，禁止外发"写成文件级声明；
- `lanhu-req-extract\SKILL.md` 前置节补"新 profile 首次采集前需人工登录一次"的触发条件。

**验收**：`check_encoding.py` 只剩白名单内文件；`secrets_audit.py` 全绿；根目录文件数降到白名单内。

---

## 6. 实施批次

| 批次 | 内容 | 预估 | 依赖 |
|---|---|---|---|
| **0** | 写本文档到 `Agent体检\` | 已完成 | — |
| **1（P0）** | A 反宿主化 + D 环境自愈 + C1 `git gc` + C3 删 rar | 1.5 天 | 无 |
| **2（P0）** | B 质量度量 + C2 仓库边界 + 凭证收敛 | 1 天 | 批次 1 完成 |
| **3（P1）** | E 副本治理 | 0.5 天 | 批次 2 完成 |
| **4（P2）** | F 口径单源 + G 卫生清理 | 0.5 天 | 无 |

**每批回归四步**：`rewire --status --auto` 六宿主全绿 → `qa_gate.py check` 通过 → 起一个浏览器 + 蓝湖 dry-run 采集 → 台账无副作用 → 记录 `git count-objects -vH`。

---

## 7. 风险与回退

| 风险 | 处置 / 回退 |
|---|---|
| 改 hooks 封装致闸门失效 | 旧 hook 与新 CLI **双跑对比**，逐字一致才切换；不一致回滚薄封装 |
| `gc --prune=now` 误删 | 只清 unreachable；执行前 `git bundle create … --all` 到 `_归档区\` |
| 删 rar 不可逆 | 先校验嵌套 rar 的 `SHA256SUMS.txt`，全绿才删；不绿即中止 |
| 仓库边界变更打断同事 | `git rm --cached` 不动本地文件；`git reset --mixed <commit>` 可恢复跟踪；变更前广播 |
| 清理误删 | 一律"移入 `_归档区\`"，不 `rm`；`--dry-run` 先出清单 |
| 质量指标口径争议 | 口径文档先行；指标只从**已有**记录取数，不新增填报负担 |

**明确不做**
- 不改采集器 / 执行器业务逻辑；
- 不重写标准与用例；
- 不合并 26 个 login/部署入口（只登记，留待后续）；
- 不执行 `filter-repo`（除非 gc 后 `size-pack` >100 MB）；
- 不动 `_mig\extract`（30 天保留期内）。

---

## 8. 假设

1. **无主宿主**：六个宿主目录当前都存在，方案按"全接、互不依赖"实现；今后新增宿主走 `hosts\base.py` 契约。
2. 质量指标取数源（台账四态 + `writeback_pending.jsonl` + `_exec_artifacts`）完整，**不新增人工填报**。
3. `projects\Zcode_agent` 与 `20261203_0856` 的内容可由正本 `git clone` 复现。
4. 只新增文件、不引入外部依赖（Python 标准库 + 已有 requests / playwright）。

---

## 附：本文档与既有文档的关系

| 文档 | 关系 |
|---|---|
| `Agent体检\测试Agent全量体检报告_v1.md`（11-20） | **基线**；本文档复核其 15 项，销账 4 项、接手 11 项 |
| `Agent体检\测试Agent全量体检整改验收_v1.md` | 上述 4 项的修复验收记录 |
| `AiTest\Agent全景总览_当前agent_v2.md` | 现状盘点（非标准正本） |
| `Agent与工作区文件存放位置标准_v1.md` | 存放规则正本；本方案 §5.E 的副本角色将写为其附录 |
| `公司包\标准体系\` | 业务标准正本；本文档**不修改**其中任何文件 |
