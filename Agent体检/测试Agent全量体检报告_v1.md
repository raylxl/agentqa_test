# 测试 Agent 全量体检报告 v1

- **版本**：v1（2026-11-20）
- **审查对象**：`D:\tester\ZCodetest\agentqa_test\`（三包：Agent本体 / 手艺包 / 公司包 + 根层部署治理文件）
- **审查方式**：三路并行——通读全局文档与历史台账 + 两路独立审查（15 个技能 / hooks+tools+执行脚本），发现后逐条读源码核实，剔除误报
- **本轮性质**：只读体检，未改动任何被审文件；本报告为新增文档，只增不覆盖
- **关联正本**：
  - 技能清单：`Agent本体\skills\`、`Agent本体\README.md`
  - 隔离契约：`Agent本体\README.md` §隔离契约、`AiTest\05_问题与台账\Agent本体_手艺包物理隔离验收报告_v1.md`
  - 阶段字典：`D:\tester\ZCodetest\需求流水线台账_v1.md` §二
  - 全流程总图：`AiTest\Agent全景总览_当前agent_v2.md` §十一

---

## 一、总体结论

工程化水平高：隔离、机器闸、参数化、打包门禁成体系，绝大多数设计意图（单一正本、公司数据不出门、验门不采信自述）都有脚本与机检背书。

发现的问题集中在两类：
1. **文档口径打架**——同一事实在多份正本里写法不一（hooks 数量、⑦段定义、技能清单），随时间会误导维护与路由；
2. **双正本与破坏性工具缺安全网**——环境技能本体/公司包两份实体且结论相反；接线改名工具无 dry-run/备份/回滚。

下面按【高 / 中 / 低】列出，每条含证据、影响、建议。

---

## 二、核实后修正的两条审查意见（避免误报）

诚实记录，防止把已做对的事当问题改：

1. **凭证外泄风险——降级**。审查初判"打包忘加 flag 就泄露明文凭证"不成立。核实 `Agent本体\tools\pack_for_colleague.py:300`：打包器默认强制 `--no-secrets`，不加直接 `sys.exit` 拒绝出包；`公司包\agent-secrets.json` 已被 `.gitignore` 排除且未被 git 跟踪，外发防线有效。真实遗留仅一条：历史 `.bak` 被 git 跟踪（见 M-1）。
2. **⑦收尾段"空壳"——改判为"定义分裂"**。坑库沉淀 + 置信度判断实际在 `usecase-executor\SKILL.md:106-107` 做了，只是放在⑤执行段尾部。真实问题是同一"⑦"在三份正本里三种含义（见 H-2），不是没干活。

---

## 三、高优先级（影响正确性 / 隔离，建议尽快）

### H-1　zbase 环境技能双正本漂移，且口径相反

- **证据**：
  - `Agent本体\skills\zbase-login`、`zbase-log-query` 均为**实体目录**（非 junction）；对照 `devops-login` 在 `Agent本体\skills` 下是 junction → 公司包。
  - 公司包 `skills\` 下同时存在 `zbase-login`、`zbase-log-query` 实体。
  - `zbase-log-query` 两版对同一单号 `1794923846` 结论相反：本体版"18 命中=精确"，公司包版"2.6 万条=模糊命中爆炸"。
  - 违反 `Agent本体\README.md:24`（环境技能物理正本在公司包、本体侧只留 junction）隔离契约。
- **影响**：路由到哪份不确定；取证结论可能相反；公司内容混入可出门的本体侧，隔离验收被破坏。
- **建议**：删本体侧两份实体副本，统一为公司包 junction 单正本；核实两版口径哪一版正确，以正确版为准；重跑一次隔离机检确认零命中。

### H-2　"⑦收尾段"三份正本三种定义

- **证据**：
  - `需求流水线台账_v1.md` §二:36：⑦出口门 = 坑库沉淀 + 标准回写候选 + 置信度判断。
  - `usecase-executor\SKILL.md:106-107`：新坑沉淀、置信度判断在⑤执行段收尾动作里完成。
  - `usecase-orchestrator\SKILL.md:55-59`：⑦收尾动作只有更新台账 + 停机卡。
  - `AiTest\Agent全景总览_当前agent_v2.md:158`：⑦ = usecase-qc（六查证伪 → 复检绿放行）。
- **影响**：状态机末段名存实亡，谁做⑦说不清；跨段验门时"⑦出口门"无可核对文件证据。
- **建议**：三选一定死归属——(a) 三件沉淀动作迁回⑦，⑤出口门收窄；(b) 台账删⑦、把 qc 归⑥；(c) 维持现状但三份文档统一改为"⑤尾部沉淀、⑦=独立质检"。推荐 (c)，改动最小。

### H-3　rewire 改名/修复无 dry-run、无备份、无回滚

- **证据**：`Agent本体\tools\rewire.py`
  - `rename()`（:288-324）直接 `os.rename`（:301）+ 改写两份 JSON（:304-313）+ 重建 junction（:314-321），全程无 try/except；对比 `ensure_hooks()`（:175-176）有改前备份。
  - `make_junction()`（:97-116）不校验 target 是否存在。
  - `main()`（:327-342）无 `--dry-run`。
- **影响**：这是改"接线命脉"的工具，中途异常留下"目录已改、配置半写、联接断裂"的不一致态，且 dangling junction 会静默失效。
- **建议**：加 `--dry-run` 预览 + 改前备份 + 异常回滚；`make_junction` 先校验 `target.is_dir()`。

---

## 四、中优先级（一致性 / 可维护）

### M-1　历史 `.bak` 被 git 跟踪（唯一实证残留的凭证/产物风险）

- **证据**：`git ls-files` 命中 `公司包\tools\legacy\assemble_universal.py.bak_20261109`。
- **影响**：备份文件携带旧代码进入版本库；若其中含旧凭证或内网信息即为隐患。
- **建议**：确认内容无敏感信息后移出版本库并加 `.gitignore` 规则 `*.bak_*`；同时 `.gitignore` 补 `*.pyc`、`logs/`、`locks/`（现有只排了部分路径）。

### M-2　hooks 数量三套口径打架

- **证据**：`Agent本体\README.md:3,12` 写"3 hooks / 3 道"；根 `README.md:10` 写"5 hooks"；存放标准与全景总览 v2 写 5 个；`rewire.py:12,15,133-144` 注释"四件/三件/五件/第四件"混用，实际 `hook_templates()` 注册 5 件 + 辅助模块 `_company_profile.py`。
- **影响**：维护者漏注册漏审；分发文档误导。
- **建议**：以 `hook_templates()` 为唯一真源，全部统一"5 道机器闸"，清除三/四件旧注释。

### M-3　五道"质疑/复核/质检"技能触发词撞车

- **证据**：`usecase-challenger`（质疑/复检）、`usecase-execution-challenger`（复核判定）、`usecase-defect-challenger`（提单前质疑）、`usecase-spec-gate`（规格复核/保真门）、`usecase-qc`（质检）description 均含"复核/质疑/质检"泛词；`orchestrator` 分工表（:16）只列了部分。
- **影响**：用户说"复核一下"路由不确定，可能调错门。
- **建议**：各 description 加宾语限定（如"用例设计稿的独立质疑""执行结果的过败复核"）；在 orchestrator 分工表补齐这四道门及其调用时点。

### M-4　硬编码公司路径残留，与参数化纪律矛盾

- **证据**：
  - `lanhu-req-extract\SKILL.md:24,54` 写死 `D:/tester/ZCodetest/需求用例库/需求文档`（已有 `paths.需求文档`）。
  - `zbase-log-query\SKILL.md:24` 写死 `D:\caiwu`（已有 `integrations.dev_git.clone_root`）。
  - `orchestrator\SKILL.md:34`、`executor\SKILL.md:42-43` 写死 `python jt_chrome/gate_scan.py`、`book_lock.py`（已有 `paths.执行工具`）。
- **影响**：换机即断；与"技能不写死公司路径"的隔离契约直接矛盾。
- **建议**：一律改 `{paths.X}` / `{环境.X}` 占位符。

### M-5　report_sync 双轨，对账口径分裂

- **证据**：`公司包\jt_exec\report_sync.py:2-7`（JSON 账本、7 项硬校验、约 350 行）与 `report_sync_lite.py:2-5`（文本日志、4 项检查、约 83 行）都做"账本→报告四态对账 + 收尾日期"，lite 缺失败用例/质疑门/回写校验；主脚本无参数校验（lite:11-13 有）。
- **影响**：同一份报告用不同脚本结论不同；维护分叉。
- **建议**：lite 改为薄封装调用统一解析层，或明确标注"仅烟雾回归用、不作出口门依据"；主脚本补参数校验。

### M-6　技能清单文档过时

- **证据**：`Agent本体\README.md:10` 列 10 个流程技能；实际 `skills\` 下 15 个，漏 spec-gate / defect-challenger / execution-challenger 三道门与 lanhu-req-extract / zbase-login / zbase-log-query 三工具。
- **影响**：无法据文档判断技能全集，与 M-3 路由问题叠加。
- **建议**：按 `skills\` 目录重列清单并标阶段归属。

---

## 五、低优先级（整洁 / 体验，可择机）

- **L-1 临时/缓存混入正式目录**：`__pycache__/`（tools、hooks、标准体系多处）、`公司包\tools\legacy\*.bak`、`jt_exec\locks\*.lock`、`lanhu_exec\logs\*.log`、根层 `recon_v2.tmp`。`Agent本体\README.md:25` 自称"不保留 .bak/.pyc"却与实际矛盾。建议打包脚本硬排除 `*.pyc/*.bak/logs/locks`，legacy 单独归档。
- **L-2 入口与 login 脚本泛滥**：部署入口 4 个（`自举/部署` × `bat/command`）同调 `deploy_colleague.py`；login 至少 5 份（`chrome_jt_login.js`、`chrome_jt_login_9334.js`（文件名 9334、注释写 9333）、`pw_layered\pw_login.js`、`locks\login_9339.js`、`login_9340.js`）。建议入口合并为一对，login 收敛到单模板 + `--port` 参数。
- **L-3 端口硬编码不彻底**：`chrome_jt_switch_tenant_api.js:26`、`chrome_jt_tenant_tour.js:30` 写死 9333，`chrome_jt_open_menu.js:12` 自认例外；端口池另在 `browser_pool.js:16,19`。建议统一由端口池/配置注入，删例外说明。
- **L-4 客户端路径写死在 hook/工具层**：`reread_reminder.py:40,57-58`、`memory_health_check.py:193`、`rewire.py:29-31,188` 写死 `~/.zcode`、`~/.claude`，与 README"不写死目录名"矛盾。建议收敛到 profile 配置或单一 `CLIENT_HOME` 常量。
- **L-5 文档膨胀与标题冲突**：`executor\SKILL.md` 141 行最长，:116-125 沉淀准入/四态/造数自清/preflight 成对重复；`requirement-qa-loop\SKILL.md:6` 标题"阶段①②"与职责（仅①）冲突；`usecase-pipeline\SKILL.md:33` 资产宿主指向 generator §3，但 `assemble_universal.py` 无明确路径。
- **L-6 跨平台欠账**：`pathfilter.py:9-10,20-21` 自认 Windows git bash 中文路径编码损坏、OLD 根硬编码；`.bat` 走 ASCII 跳板（`deploy.py`）而 `.command` 直传中文路径。建议配置化 OLD/LAYOUT 并加 smudge→clean 幂等自测，command 也走统一跳板。

---

## 六、建议优先三项与拍板清单

按"改动安全 + 收益明确"排序，三项均为**不改动运行逻辑**的整理类操作：

| 序 | 项 | 类型 | 说明 |
|---|---|---|---|
| 1 | H-1 zbase 双正本 | 正确性 | 删本体实体副本、统一 junction、核实口径——最该先动 |
| 2 | H-2 ⑦定义统一 | 纯文档 | 三份正本统一一句话，成本最低、立刻消除认知偏差 |
| 3 | H-3 rewire 安全网 | 防灾难 | 加 dry-run + 备份 + 回滚，防接线半截态 |

**需用户拍板项**（本轮未执行）：
- H-1 两版 zbase-log-query 口径哪版为准？
- H-2 ⑦归属选 (a)/(b)/(c)？（报告推荐 c）
- M-1 `.bak` 是否确认无敏感信息后移出版本库？
- L-2 入口/login 是否合并收敛（涉及历史兼容）？

> 凡涉及 hooks 配置、`.gitignore`、远端、junction 接线等改动属"重启级/外发级"操作，按存放标准硬规则 8 需先宣告、拍板后再执行。

---

## 修订记录

| 版本 | 日期 | 说明 |
|---|---|---|
| v1 | 2026-11-20 | 首版：三路并行全量体检，共 15 项发现（高 3 / 中 6 / 低 6），含 2 条核实修正；只读、未改被审文件 |
