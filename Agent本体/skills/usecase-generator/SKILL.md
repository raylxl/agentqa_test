---
name: usecase-generator
description: 用例生成（生成方）——理解说明闭环后，依 L1 经典测试设计方法正本及适用族/域规则，完成 BRIEF、覆盖矩阵、章节对账、分章生成和结构组装，移交独立质疑方。生成方不自证；由 usecase-pipeline 编排完整链路。
---

# 用例生成（生成工序）

## 0a. 公司适配层（开工第 0 步·2026-11-13 参数化）

读 `公司包/agent-company.json`（解析顺序：`AGENT_COMPANY_CONFIG` → 包根 `公司包/` → workspace `.zcode/`；机器级覆盖 `agent-company.local.json`；工具=`Agent本体/tools/agent_paths.py`）解析公司值；下文 `{paths.X}`/`{naming.X}`/`{standards.X}`/`{域词.X}`/`{白名单.X}` 均由该文件取值。（2026-11-19 三段嵌套化：`naming/域词/白名单` 物理归 `业务线.{业务线.当前线}` 段下，占位符按当前线解析）**无该文件→降级通用模式**：文档目录=workspace`需求文档\`、正本=手艺包`01_标准\`（§1 条目格式/§2 步骤/§6.2 方法矩阵/§11 就绪度）、治理 JSON 缺失=BRIEF 内文本策略卡承载（异域试跑 2026-11-13 实证可行）、造数前缀=OBJ{章码}；并提示用户先建配置（模板=手艺包`04_技能包\agent-company.example.json`）。**文件在但 paths 物理不可达≠标准不存在**（2026-11-19 Mac 真机首跑教训：误降级走通用视图，整层 L2 族标准静默丢失，首轮 229 条返工）——先查部署登记 `~/.testagent_deploy.json`：**无登记但本机是发起机正本布局（`agentqa_test/公司包/agent-company.json` 可达且三包齐全）→ 按发起机继续**；无登记且非正本布局→停工，请用户先跑仓根 `部署.bat`/`部署.command`（同日二次实证：同事未部署直接开工=全程消费发起人路径，属错误状态禁带病续跑）；**有登记但根失联**→先就近取仓内正本（`公司包\标准体系\`→`手艺包\01_标准\`）继续开工，并提示用户跑 `Agent本体/tools/migrate_paths.py` 换算路径；仓内两处全无才降级，且降级必须向用户宣告缺了哪层。**先判线（2026-11-19 立）**：读 `业务线.当前线`（单线默认零打扰）；族/租户标准**按线适用**——非财务线跳过 L2 三族/L3 云仓租户与本线无关的域词（00 索引定位序第 0.5 步），通用层＋域沉淀起步。

分工：本技能只管**生成到结构门禁**；内容质疑与证书＝`usecase-challenger`（独立质疑方）；全链编排（go＝生成→质疑→证书）＝`usecase-pipeline` 壳。资产沿用 pipeline 目录：`{paths.pipeline_assets}`（references/brief-and-prompts.md、assets/matrices.md、scripts/assemble.py）。


## ⛩ 宿主软闸（无 hooks 宿主必做·2026-12-02）

> 细则=《宿主软闸工序包_v1.md》（Agent本体/宿主适配/；手艺包分发版在 05_宿主适配/）。ZCode 有自动闸时以自动闸为准；本技能不涉及的条目跳过。

- **正本拦截**：改「组装正本」前确认不在白名单；只改分章源，改后跑组装校验（=block_master_edit）。
- **改后重读**：改标准/配置/正本后重读受影响文件；重启级配置（cli/config.json、hooks、MCP）提醒用户重开会话（=reread_reminder）。
- **拍板对账**：写报告/收尾前回查《呈报-拍板台账》与《当前余项清单》两节（=paiban_ledger_reminder）。
- **记忆守护**：写 MEMORY.md 后跑 `memory_health_check.py --full`，红/黄当场处置（=memory_guard）。
- **计时打点**：按《计时与时间线规范》记起止；无脚本宿主用对话内北京时间戳自记（=activity/turn 钩子）。

## ⏱ 计时打点（《计时与时间线规范》·2026-11-25 接入·开工第一步／收工最后一步）

```bash
# 先把 {paths.Agent本体} 解析成 agent-company.json 里的绝对路径，再执行；<册名>＝流水线台账里的需求名，同一需求各阶段沿用同名
python -X utf8 "{paths.Agent本体}/tools/timeline_mark.py" begin --id "<册名>" --phase generate --actor usecase-generator [--round "<如：v3 重生成>"]
python -X utf8 "{paths.Agent本体}/tools/timeline_mark.py" end   --id "<册名>" --phase generate --actor usecase-generator --artifact "<成册md绝对路径>" --evidence "assemble 结构门禁全绿·N 条"
```

- `begin` 先于 BRIEF 组装等一切读写；`end` 在组装正本落盘、结构门禁全绿之后、移交质疑方／汇报之前（分章子代理的运行时长工具自动计入）；工具打印的 `⏱` 行**原样转述给用户**；
- 耗时取底账自动算（不含用户等待），**禁手填、禁事后补造**；被打断／中途停机同样先 end（`--note` 写原因），续做重新 begin；质疑后的修复重组装属 `challenge` 段，不在此计时；整段漏记只能 `miss --id "<册名>" --phase generate --reason "…"` 如实申报。

## 0. 开工前核验（缺一不开工）

| 输入 | 位置约定 | 判据 |
| --- | --- | --- |
| **角色自检（L0）** | 《{standards.L0_角色}》（{paths.标准体系}） | 六层能力姿态＋**本任务全谱系清单**（功能/UI/性能/兼容/安全/体验：测哪几维、不测哪几维及理由；无明确要求的维度主动提出建议）；结论与标准定位结论并列记入 BRIEF 首行 |
| **治理 JSON 清单** | 《{standards.L5_治理}》 | 需求策略与风险基线唯一机器正本；planning/qa阶段可只有风险目标与目标章节，进入 design/verification 前必须补齐风险→TC/不测批准映射；存量八册显式 historical_exempt（白名单已外置配置，脚本自加载）；**无治理基建的部署→BRIEF 文本策略卡降级承载** |
| 理解说明 | `{paths.需求文档}\{naming.理解说明模式}` | 文首"N 项拍板全闭环"、无"待确认/待拍板" |
| 域标准 | `{paths.需求文档}\{naming.域标准模式}` | 答疑阶段已建则直接复用，勿重复建 |
| 分层标准 | `{paths.标准体系}\`（00 索引导航）：通用§1/§1.1/§2/§4/§5/§13/§14/§15/§16/§21/§22/§23＋适用族标准（正本章节表随配置；降级=手艺包`01_标准\`） | 生成前必读；经典方法选择与覆盖以通用§22为唯一正本，执行期参考只提供 AI 编译契约 |
| 交付版本号 | {naming.交付版本惯例} | 成册文件名用它，不用需求版本号 |

理解说明仍有未决项→先停，回 `requirement-qa-loop` 收口。

## 1. BRIEF 组装与三矩阵前置

1. 读 `../usecase-pipeline/references/brief-and-prompts.md` 填入本需求路径作为子代理公共段；**必须内嵌进每个 prompt，只给路径＝未分发**（必嵌：条目格式与优先级体系、执行设计纪律、方法选择与覆盖矩阵、族/专项标准按需引用、判重和风险—覆盖深度/NFR矩阵、可执行写法边界——正本章节清单由 {standards} 解析，降级=通用包 §1/§2/§6.2/§11）。避免把历史方法矩阵或旧 P0/P1/P2 映射当现行口径。
1a. **策略卡先行**：BRIEF 首行必须写入口档位、关键风险、P0/P1/P2/P3预估、全谱系测/不测理由、执行集、入口/出口条件；没有策略卡和风险—覆盖深度矩阵不得派发分章代理。
2. 章节规划：按理解说明"用例规划"落章；每章定章号/章名/TC 前缀/章码/业务日期窗（按章错峰）/目标条数区间/覆盖要求（列到拍板编号+与相邻章分工边界）。
3. **章节指派对账表**（§9-1a）：逐功能点对账"已落位到章 X"，**无落位禁派发**。
4. **三矩阵前置**（`../usecase-pipeline/assets/matrices.md`）：口径交叉表/操作时序对/越权路径清单，逐格指定归属章并写进该章覆盖要求。
5. 造数隔离：业务对象前缀按 {域词.造数前缀}（降级默认 OBJ{章码}），各对象名＝前缀+章码+序号；日期窗按章错峰。
6. **接口章前置扒卡（2026-11-17 接线，公司层 `integrations.knowledge_base`）**：BRIEF 组装时对 `API-` 接口章按接口名/服务名查开发知识库（`{paths.公司包}/tools/wk_kb.py search "<接口名/服务名>"`）——IF 卡的**入参字段枚举／L2·L3 断言语汇／易混接口辨析**作为该章 prompt 素材注入（子代理禁自行检索，KB 结论经 BRIEF 分发）；判断依据可引用卡编号（如 IF-waybill-send-bill）。IF 卡缺失/存疑→**直读 Controller/DTO**（`integrations.dev_git`，**用户指定当前分支时先按 sync_policy 安全同步，再只读取证**——字段/类型/必填/校验注解以代码为最终契约，引用带`仓:分支:类:行号`）；两源均无→按需求文档＋流量首录走，记 BLOCKED 不阻塞。

## 2. 分章生成（子代理并行）

**每批 ≤8 章**（批内同消息并发、整批返回再发下一批；15+ 章一次并发撞 1302 限流实测 48min，8+7 分批约 28min）。约束：只许 Read 理解说明与域标准、**禁读其他用例文件**；Write 到 `{paths.用例文件}\{naming.分章目录模式}\NN_前缀.md`；只回报统计不贴正文。撞限章合并 ≤4 章小批重发。全批完成后抽读一份确认横表格式；格式跑偏用 SendMessage 让该章代理就地整改，主流程不手改。

## 3. 组装与结构门禁（脚本）

```bash
# 竖排：pipeline 自带
python ../usecase-pipeline/scripts/assemble.py --dir "<分章目录>" --check-only
python ../usecase-pipeline/scripts/assemble.py --dir "<分章目录>" --out "<成册md>" --title "..." \
  --intro-file 导语.md --pre-file PRE.md --footer-file 修改记录.md
```

结构门禁＝重号/断号/表结构/判断依据/计数自洽等，全零才全绿；编号字母集、历史豁免和组装入口从公司 profile 解析。**承载条铁则**：TC-SYS/TC-DEF/TC-IMP/TC-CHG 块判断依据必须挂`老用例编号：`或`原用例无对应：…`（assemble.py 机器拦；**初版册的系统守护条同样适用**，标『原用例无对应：初版系统守护条』）；正本=《{standards.L6_闭环}》§13.3 第 2 条（2026-11-19 真机：规则原只在闭环标准的修订场景述，generator 侧未述，门禁红了"不明所以"）。**治理正本＝治理 JSON**（风险—TC/执行集/P0123/阶段 readiness 由校验器硬门；策略卡是派生视图；设计/验证阶段允许 awaiting_environment，执行阶段必须 ready）。

**双源同步纪律（铁则）**：①**分章＝唯一源**——任何直改成册的改动下一次重组装即被冲掉，改用例必改分章；②**重组装后必须核对总条数**，与预期不符立即停并比对；③组装违例写 `.draft` 不覆盖正本（正本＝上版全绿的免费备份）。

## 3.5 沉淀预判（只 dry-run·2026-11-20 接入，2026-11-20 修订时机）

**正式沉淀不在本环节**——真跑实证（对客账单 11-20）表明：质疑会改条数（25→28）、执行会回填四态、收尾会拍板收口，任何一步都发生在生成之后。若在生成后立即落变更单，变更单必过期作废重跑。故：

- **本环节只做 dry-run 预判**（看 NEW/MODIFY 判定与模块归属，不写盘），供质疑/交付参考；**正式生成变更单在 `usecase-feedback-loop` 收尾段执行**。
- **绝不在此写 `changes/active/` 或 `cases/`**：AI 不自助生成正式变更单、不写真本（一期 §5 铁律）。

```bash
# 先把 {paths.Agent本体} 解析成 agent-company.json 里的绝对路径，再执行；禁止把占位符或相对路径直接交给 shell
# --profile 按业务线选：external-price（默认，外部参考价）/ customer-bill（对客账单）；新域先在 md_to_changeset.py 的 PROFILES 加档
python -X utf8 "{paths.Agent本体}/tools/case_library.py" bridge \
  --dir "<本轮分章目录>" --profile <profile名> --dry-run   # 只预判，不写盘
```

- **判定语义**：分章里的原编号命中当前 profile 正本的 `legacy_ids` → MODIFY（版本+1）；未命中 → NEW（分配新流水）；legacy 按 `requirement_id` 隔离，跨业务线同名原编号不会串判。
- **降级**：锚点未配置 / 格式桥不存在 / 输出异常 → 记一句 BLOCKED 到台账、跳过预判，不影响生成与移交主流程。

## 4. 产出移交（→ usecase-challenger）

移交三样：①成册初稿（＋分章目录路径）②BRIEF 公共段全文＋章节规划 ③三矩阵（含逐格归属）。移交后**禁再自行改动**；质疑方违例清单回来后在**分章源**上当轮根治、重组装、复审总条数。

## 通用组装脚本（2026-11-09 立·B 方案根治）
`scripts/assemble_universal.py` = 通用组装、结构门禁和统计摘要引擎；每个需求只提供轻量配置，不在本体复制公司路径或业务常量。
