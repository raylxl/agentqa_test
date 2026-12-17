# agentqa_test —— 测试 Agent 产品总目录

> 建立：2026-11-14（用户拍板"抽离 agent 为独立文件夹，再分手艺包/公司包，整体收拢于 agentqa_test"）。
> 本目录 = 测试 Agent 的**物理正本**。ZCode 的固定运行位（`.zcode\skills`、用户级 skills、hook 配置）通过**目录联接（junction）**指到这里，单一正本、无副本。

## 三包结构

| 目录 | 是什么 | 出门规则 |
|---|---|---|
| `Agent本体\` | 运行本体：**25 个技能目录**（22 个流程技能 + 3 个环境技能联接）+ **10 个 hook**（判定闸：正本拦截/重读提醒/拍板对账/记忆守卫 + 回合收口 qa_stop_close；记账与注入：工具时刻/回合起/回合止/会话记忆注入；另有 qa_timing_gate 已落盘、待放开）+ `tools\qa_gate.py`（宿主无关闸门 CLI：check/hook/list/selftest）+ `tools\gen_inventory.py`（技能/hook/端口口径单源，三方比对）+ `tools\secrets_audit.py`（源码凭证明文门禁）+ `tools\projection_check.py`（本体→手艺包投影漂移）+ `tools\verify_copies.py`（副本按角色比对）+ `tools\metrics_quality.py`（质量度量可算集）+ `tools\rewire.py`（接线与改名）+ `pack_for_colleague.py`（历史兼容出包器，现行分发走 Git）+ `memory_health_check.py`（记忆体检）+ `migrate_paths.py`（换机路径换算）+ `timeline_check.py`（计时校验） | 参数化后可出门；hooks 逻辑通用 |
| `手艺包\` | 通用方法论分发件（标准 v4.0/接口 v1.2 + 提示词与模板八件 + 机检 + 十四技能通用副本），git 管理 | **发版机检全绿才出门**（零公司数据） |
| `公司包\` | 公司家底：agent-company.json（公司适配 48+ 值）+ agent-secrets.json（**明文账密/DB 连接唯一落点**）+ 词表 + param_check + 9 个环境/业务技能 | **整包永不出门**（已列禁发清单） |

## 接线（运行位 → 物理正本）

| 运行位（ZCode 认这里） | 联接到 |
|---|---|
| `/Users/kimfang/WorkBuddy/ai测试agent\.zcode\skills` | `agentqa_test\Agent本体\skills`（devops-login 再联到公司包） |
| `C:\Users\…\.zcode\skills\{jingtian×3, pm-center-login}` | `agentqa_test\公司包\skills\…` |
| `C:\Users\…\.zcode\cli\hooks` | `agentqa_test\Agent本体\hooks`（旧路径兼容联接；新会话直接走 config.json 新路径，稳定后可删） |
| `/Users/kimfang/WorkBuddy/ai测试agent\通用测试agent包` | `agentqa_test\手艺包`（旧名兼容联接） |

改接线/改目录名：`python agentqa_test\Agent本体\tools\rewire.py --status|--repair|--rename 旧名 新名`（目录改名免疫：脚本按文件名逐级定位公司配置与凭证，不写死目录名）。

## 新机直接克隆本仓（唯一获取与更新通道）

本仓=私有仓·过渡期全量（公司包在内）。**同事侧统一从 Git 获取**：首次克隆，此后更新一律 `git pull`；不再生成、分发或维护 ZIP 安全包。**克隆 ≠ 可用**：`公司包/agent-company.json` 的 paths 全指向发起人 `D:/tester/ZCodetest/...`，新机（尤其 macOS）不可达；不处理就开工，技能会误判"无配置→降级通用模式"，**整层 L2 族标准静默丢失**（首例=外部参考价首轮 229 条缺族标准返工）。
**首次部署一次，此后日常更新=纯 `git pull`（零额外动作）**：Windows 双击根目录 `部署.bat` / macOS 双击或 `bash 部署.command`。部署器自动完成：git pull → 路径换算 → 宿主接线 → 依赖自装 → param_check → **装路径过滤器**（本地 `.gitattributes` `* filter=agentpath` + smudge/clean：检出自动把发起人路径换成本机路径、比较时自动换回——无本地改动、无 pull 冲突）。此后：

- **拉最新=直接 `git pull`**：新内容自动本地化，什么都不用再做（技能/标准有更新需重开宿主会话才生效；你新建的文件不受影响）；
- 仅这些情况重跑部署：换宿主/换机器、拉到"新增依赖"提示、或 pull 出现意外冲突（部署器会先备份你本地改过的文件到 `_local_edits_backup_*/`）；
- 你手工改过仓内跟踪文件（如 agent-company.json 三段换线值）再遇远端同文件更新 → pull 会正常报冲突，重放你的改动即可（属 git 正常语义）。

发起人正本机（/Users/kimfang/WorkBuddy/ai测试agent）跑克隆通道部署会被防呆拦截（`--force` 才放行）。正式分发统一使用本仓 Git；历史安全包不再生成或维护。

## 发给同事（Git 分发）

向发起人获取私有仓地址和读取权限后执行：

```powershell
git clone <私有仓地址> agentqa_test
cd agentqa_test
```

- 同事无需使用 ZIP；克隆后 Windows 双击 `部署.bat` / macOS 运行 `部署.command`，在菜单选择要接入的宿主。依赖、路径迁移、接线和校验由部署器自动完成；
- 日常更新只需在仓库执行 `git pull`；新增依赖、换宿主或换机器时再重跑部署器；
- `pack_for_colleague.py` 的 `internal` 模式只作历史兼容工具保留，不再进入分发流程，也不需要在体检或部署时调用；
- `external` 模式仅用于另行需要的外发通用方法论包，与同事日常 Git 分发无关。

排障入口以部署器输出和 `Agent本体\tools\rewire.py --status` 为准；不要为了绕开部署问题重新制作安全包。

## 工作区数据（不在本目录、被 agent 引用）

需求文档库/用例文件/标准体系/台账/jt_chrome/AiTest —— 见 agent-company.json `paths`。

## 文件归属与 git

**《Agent与工作区文件存放位置标准_v1.md》**（本目录根）＝文件归属（通用/手艺/公司三分）与放置正本：根目录准入白名单、`_归档区\` 政策、搬迁纪律（锚点目录禁搬、只经 rewire/migrate_paths）、git 终态两仓制+过渡期全量（私有仓=github raylxl/agentqa_test，agent-secrets.json 永不入库）、R1~R5 分轮治理路线图。

## 隔离验收入口

- 验收报告：`/Users/kimfang/WorkBuddy/ai测试agent\AiTest\05_问题与台账\Agent本体_手艺包物理隔离验收报告_v1.md`
- 本体规则：只保留流程/通用引擎/适配器契约；公司值、环境连接、域词、执行工具和凭证在公司包。
- 手艺包门禁：`generic_layer_check.py` + 外置公司词表；机检自测样例使用运行时拼接，避免把样例当泄漏。

