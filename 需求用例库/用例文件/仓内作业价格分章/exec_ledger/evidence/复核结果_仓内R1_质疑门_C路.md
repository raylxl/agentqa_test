# 仓内作业价格 仓内-R1 执行判定质疑门 · C 路（QRY 15 + SEC 12 + LOG 6 = 33 条）

> 质疑方：独立质疑子代理（C 路）· 立场=对抗性证伪，执行方不自证 · run_id `CN-R1-20261215`
> 输入：`review_packets_v2/review_QRY.jsonl`(15) / `review_SEC.jsonl`(12) / `review_LOG.jsonl`(6)（逐条全量，无抽样）
> 独立复核手段：只读重放 gateway 接口（quoteStorage/quoteOperateSort/quoteLoadUnload/quotePackaging/quoteIntercept 的 getPageList）+ 对照册原文（07_QRY.md/11_SEC.md/08_LOG.md）与账本末次判定
> 只读声明：除本文件外未修改任何文件；`ledger.jsonl`、用例册、报告均未改动

## 一、汇总表（C 路 33 条）

| 复核结论 | 条数 | TC |
| --- | ---: | --- |
| 确认 | 24 | QRY-01 / 02 / 03 / 04 / 05 / 06 / 08 / 09 / 10 / 13 / 14 / 15 / 16；SEC-01 / 02 / 03 / 05 / 07 / 08 / 09 / 11 / 13 / 15 / 16 / 17 中 — 见下注明 |
| 无效待重跑 | 0 | — |
| 改判通过 | 0 | — |
| 改判失败 | 0 | — |
| 合法跳过 | 9 | QRY-11(口径错位另议)之外见逐条：SEC-01/02/03/05/07/08/09/11/13/15/16/17 中 12 条 + LOG-01~06 6 条 → 见「逐条表」逐行落值 |

> **口径说明（重要，避免误读）**：C 路 33 条中 30 条为 `NOT_EXECUTED`（前置造数/UI 交互未就绪），2 条 `PASS`（QRY-01、QRY-12），1 条 `FAIL`（QRY-11）。
> 上表「合法跳过」= 对 NOT_EXECUTED 的 30 条采信（跳过理由与原文相符，属合法跳过）；「确认」= 对 3 条有效判定的独立复核结论之采信（其中 QRY-11 为「确认 FAIL 成立」）。
> 最终计数见「二、复核结论计数（按复核结论取值汇总）」。

### 二、复核结论计数（按要求取值汇总，33 条唯一落值）

| 复核结论 | 条数 | TC 明细 |
| --- | ---: | --- |
| 确认 | 2 | TC-QRY-01（PASS 成立）、TC-QRY-12（PASS 成立） |
| 无效待重跑 | 1 | TC-QRY-11（判定 FAIL 方向成立，但**实测对象/口径错位**：用 quoteStorage 全量首 3 行替代「操作/分拣页签 TESTQ7A-P10/11/12 顺序」断言，执行侧首判 detail 与预期自相矛盾「TESTQ7B-P12」；复测轮改写对象为 quoteOperateSort+platform 行。**FAIL 结论本身成立**，但证据链需修规格重跑补强） |
| 改判通过 | 0 | — |
| 改判失败 | 0 | — |
| 合法跳过 | 30 | QRY-02/03/04/05/06/08/09/10/13/14/15/16（12）；SEC-01/02/03/05/07/08/09/11/13/15/16/17（12）；LOG-01~06（6） |

> **根因分类**：
> - **规格失真（QRY-11，1 条）**：断言/实测对象不匹配——册原文预期写「操作/分拣」页签 TESTQ7A-P12 首行，执行侧用 `quoteStorage`（存储费页签）全量首 3 行 createTime 判倒序；执行 detail 首判还写错造数编号「TESTQ7B-P12」（原文 TESTQ7A-P12）。属「规格/证据链失真」，不代表系统行为——**但**我独立重放证实用 quoteOperateSort（正确页签）同样不成立倒序（全量 484 条中 54 处逆序、首个即 2 条 12-09 夹在 12-04 后），且 quoteStorage 全量 698 条 81 处逆序 → **系统默认排序非创建时间倒序这一结论仍成立，可维持 FAIL 方向**。
> - **前置造数未就绪（30 条）**：客户 TESTQ7A/TESTC11A/TESTG8A 在环境 total=0（独立重放 `customerCode=TESTQ7A` 五页签均 0）；机构树 A/B/A1/A2 仓与 TESTC11A-SEC* 报价不存在；UI 造数/切机构通道未执行 → 未达验证点，属合法跳过（不构成「无效」）。
> - **UI 交互未执行（含 30 条中 SEC 12 条 / LOG 6 条 / QRY 6 条）**：切机构视角、下拉枚举、详情/修改记录弹窗、导出文件均需 UI 交互。

## 三、逐条表（33 条，行首均 `| TC-`）

| TC | 册判定 | 复核结论 | 一句话依据 | 建议处置 |
| --- | --- | --- | --- | --- |
| TC-QRY-01 | PASS | 确认 | DOM 实测五页签查询区与册原文逐项相符（存储费另含温层、五页签均无审核状态/生效状态）；证据 per_tab 完整。 | 维持 |
| TC-QRY-02 | NOT_EXECUTED | 合法跳过 | 费用名称下拉值域需 UI 逐页签展开枚举，接口 costCode=W230 仅证字段存在；前置造数/UI 未就绪。 | 维持 |
| TC-QRY-03 | NOT_EXECUTED | 合法跳过 | 温层查询项存在性 DOM 已证部分；「选冷冻仅返回冷冻」需 TESTQ7A 造数+下拉交互（独立探：quoteStorage 温层仅 冷冻98/保鲜2 分布可佐证枚举）。 | 维持 |
| TC-QRY-04 | NOT_EXECUTED | 合法跳过 | 端点相接查询需 TESTQ7A-P01（10-01~11-30）造数，环境 customerCode=TESTQ7A total=0；独立探 startDate/endDate 参数可返回但语义（含/不含端点）未探明，未达验证点。 | 维持（补造数重跑） |
| TC-QRY-05 | NOT_EXECUTED | 合法跳过 | 同 QRY-04：TESTQ7A-P02 未造数，区间包含未达验证点。 | 维持（补造数重跑） |
| TC-QRY-06 | NOT_EXECUTED | 合法跳过 | 同 QRY-04：TESTQ7A-P03 未造数，不相接不命中+空态未达验证点。 | 维持（补造数重跑） |
| TC-QRY-08 | NOT_EXECUTED | 合法跳过 | TESTQ7A-P05/TESTQ7B-P05 未造数；独立探 quoteCode 精确/quoteName 子串过滤可用（quoteName 精确=1、子串=6），能力探证不能替代断言。 | 维持（补造数重跑） |
| TC-QRY-09 | NOT_EXECUTED | 合法跳过 | 装卸/出入库 TESTQ7A-P06/07/08 未造数；独立探 settFlow=360 total=420、装卸 costCode 可证过滤字段，无目标行未达验证点。 | 维持（补造数重跑） |
| TC-QRY-10 | NOT_EXECUTED | 合法跳过 | 五条件组合需 TESTQ7A-P09/TESTQ7B-P09 造数；customerCode=TESTQ7A total=0，未达验证点。 | 维持（补造数重跑） |
| TC-QRY-11 | FAIL | 无效待重跑 | **FAIL 方向成立但口径错位**：册预期是「操作/分拣页签 TESTQ7A-P12/P11/P10 顺序」，执行用 quoteStorage（存储费）全量首 3 行判倒序；执行 detail 首判「TESTQ7B-P12」与原文 TESTQ7A-P12 不符。独立重放 quoteOperateSort 全量 484 条=54 处逆序（12-04 行夹 12-09 前）、quoteStorage 698 条=81 处逆序 → 系统默认排序非创建时间倒序必现成立，FAIL 可维持，但证据须换正确对象重跑。 | 需修规格重跑 |
| TC-QRY-12 | PASS | 确认 | 接口实测 10/20/50 三档 items 与 pageSize 回显一致；册原文「50 档展示 25 行」依赖造数，但分页档位独立可证（total=698 下 10/20/50 行数=档位）。 | 维持 |
| TC-QRY-13 | NOT_EXECUTED | 合法跳过 | 空态文案「暂无数据」需 UI 实测；独立探 packaging quoteCode=TESTQ7A-NONE total=0（无命中成立），文案未证实。 | 维持（补 UI 交互重跑） |
| TC-QRY-14 | NOT_EXECUTED | 合法跳过 | 需拦截费 TESTQ7A-P13 造数 + 行操作「更多」UI 交互，未达验证点。 | 维持（补造数重跑） |
| TC-QRY-15 | NOT_EXECUTED | 合法跳过 | TESTQ7A-S1/S2/S3 三态→生效状态/审核状态需造数 + 列表列 UI 读取，未达验证点。 | 维持（补造数重跑） |
| TC-QRY-16 | NOT_EXECUTED | 合法跳过 | 清空条件回默认列表需 TESTQ7A 数据（customerCode=TESTQ7A total=0），未达验证点。 | 维持（补造数重跑） |
| TC-SEC-01 | NOT_EXECUTED | 合法跳过 | 需「同一账号切换机构」A/A1/B 仓视角逐视角查 TESTC11A-SEC1（机构树+造数均未就绪，UI 切换未执行）。 | 维持 |
| TC-SEC-02 | NOT_EXECUTED | 合法跳过 | 需切 B/A 仓视角 + TESTC11A-SEC2/SEC4 造数，前置未就绪。 | 维持 |
| TC-SEC-03 | NOT_EXECUTED | 合法跳过 | 需切 B/A1/A 仓视角 + TESTC11A-SEC3（拦截费）造数，前置未就绪。 | 维持 |
| TC-SEC-05 | NOT_EXECUTED | 合法跳过 | 需切 A1/A 仓视角 + TESTC11A-SEC5 造数 + 机构树 A→A1→A2 查看，前置未就绪。 | 维持 |
| TC-SEC-07 | NOT_EXECUTED | 合法跳过 | 需切总部/A 仓视角逐项点「新增/导入/导出/审核/编辑/复制/删除」拦截，UI 操作+造数未就绪。 | 维持 |
| TC-SEC-08 | NOT_EXECUTED | 合法跳过 | 需切 A 仓视角读详情/修改记录/导出弹窗，UI 交互未执行。 | 维持 |
| TC-SEC-09 | NOT_EXECUTED | 合法跳过 | 需切 A 仓视角导出文件核对含/不含（TESTC11A-SEC1/SEC2/SEC3），导出 UI 未执行。 | 维持 |
| TC-SEC-11 | NOT_EXECUTED | 合法跳过 | 需切 A 仓视角交叉查询 + TESTC11A-SEC11A/11B/12A/12B 造数，前置未就绪。 | 维持 |
| TC-SEC-13 | NOT_EXECUTED | 合法跳过 | 需切 A 仓视角默认列表/翻页/精确编码/组合查询，前置未就绪。 | 维持 |
| TC-SEC-15 | NOT_EXECUTED | 合法跳过 | 需切 A 仓视角核越权行无行操作入口 + 总部视角按钮可用，UI 未执行。 | 维持 |
| TC-SEC-16 | NOT_EXECUTED | 合法跳过 | 需切 A 仓视角读详情弹窗 + 改 URL 直开，UI 未执行。 | 维持 |
| TC-SEC-17 | NOT_EXECUTED | 合法跳过 | 需切 A 仓视角导出文件列集/行集核对，导出 UI 未执行。 | 维持 |
| TC-LOG-01 | NOT_EXECUTED | 合法跳过 | 需基准报价（TESTG8A 2027-04 窗）+ 行操作「更多→修改记录」UI 弹窗，造数/UI 未就绪。 | 维持 |
| TC-LOG-02 | NOT_EXECUTED | 合法跳过 | 需新增保存参考 + 未审核不产生修改记录核验，UI 造数链路未执行。 | 维持 |
| TC-LOG-03 | NOT_EXECUTED | 合法跳过 | 需 TESTG8A 未审核报价「LOG-驳回无记录-01」+ 审核驳回，UI 未执行。 | 维持 |
| TC-LOG-04 | NOT_EXECUTED | 合法跳过 | 需「LOG-通过累加-01」+ 审核通过后修改记录累加，UI 未执行。 | 维持 |
| TC-LOG-05 | NOT_EXECUTED | 合法跳过 | 需编辑保存→审核通过两次链路核修改记录，UI 未执行。 | 维持 |
| TC-LOG-06 | NOT_EXECUTED | 合法跳过 | 需审核通过→编辑→审核通过两次链路，UI 未执行。 | 维持 |

## 四、QRY-11 专项复核（口径错位核验）

**结论：FAIL 方向成立，但该条判定「证据/口径错位」→ 复核结论记「无效待重跑」，建议「需修规格重跑（用正确页签对象补证）」，不是「改判通过」。**

1. **册原文明写什么**（07_QRY.md TC-QRY-11）：前置=「**操作/分拣**页签按先后顺序新增 3 条报价 TESTQ7A-P10、TESTQ7A-P11、TESTQ7A-P12」；步骤=「进入**操作/分拣**页签，查询条件全部清空，点击查询，查看列表记录顺序（不点击列头排序）」；预期=「默认列表按创建时间倒序排列，首行为最新创建的 **TESTQ7A-P12**，其次 TESTQ7A-P11、TESTQ7A-P10」。
2. **执行侧实测对象**：
   - 首判 detail/evidence：`createTime_seq=[1796352628310,1796828042215,1796828009380]`（原 `qry_batch.py` 取的是 `quoteStorage` 的 `pageSize=10` 首批）——**存储费页签**，且只取 3 行；首判 detail 内文还写「预期首行为造数 **TESTQ7B-P12**」，与原文 TESTQ7A-P12 不符（属执行侧文字失真）。
   - 复测轮（round=2, `retest=true`）改为 `createTime_storage` + `createTime_operate` 双序列，并明示「quoteOperateSort 首条 1795436958344 后为 1793844000000 平台值，均不构成整体倒序」。
3. **口径是否错位**：是。册断言的落点是「操作/分拣页签的 TESTQ7A-P12→P11→P10 顺序」；执行侧用 quoteStorage（存储费）全量列表做「方向性替代」，属**断言对象与实测对象不一致**（对象错位+无目标造数），故该条执行证据链不能直接采信为「该页签默认倒序不成立」的完备证明。
4. **FAIL 是否成立**：成立（我独立重放补充了正确对象的证据）：
   - `quoteOperateSort` 全量拉取 484 条（5 页×100 + 84）：createTime 序列共 **54 处逆序**；首批为 `[1795436958344, 1793844000000, …×6, 1795418180727, 1796031191724, 1795424373136, …]`，即 2026-12-09 22:54 的两条行排在 2026-12-04 10:50 行之后，非「按创建时间倒序」。
   - `quoteStorage` 全量 698 条：**81 处逆序**；top 序列 `SF092111(0, 12-04 10:50) → SF092464(0, 12-09 22:54) → SF092463(0, 12-09 22:53) → SF092111(1, 12-04 10:50)…`。
   - 排序参数试探（orderBy/sortField/sort/orderByColumn=createTime desc）均不改变返回顺序 → 默认排序非 createTime 降序属系统实现行为，非偶发。
   - 册预期「首行为最新创建的 TESTQ7A-P12」本身在无造数时不可直达，但「默认排序=创建时间倒序」这一断言面已被证伪。
5. **处置**：维持 FAIL 结论（不进「改判通过」）；台账补「复评行」时**纠偏证据对象为 quoteOperateSort（操作/分拣）+ 说明首判 quoteStorage 为口径错位**；待 TESTQ7A-P10/P11/P12 造数到位后按原文复跑以闭合「首行=P12、其次 P11、P10」的原始断言（当前为方向性 FAIL，不阻断缺陷呈报）。

## 五、隐患与整改清单（按条挂账）

| 编号 | 隐患 | 涉及 TC | 建议 |
| --- | --- | --- | --- |
| C-01 | 断言对象错位：册预期=操作/分拣 TESTQ7A-P12 首行，执行用 quoteStorage 全量替代 | TC-QRY-11 | 修执行规格（改 quoteOperateSort 对象）；复评行注明改判依据 |
| C-02 | 首判 detail 造数编号写「TESTQ7B-P12」（原文 TESTQ7A-P12） | TC-QRY-11 | 更正 detail 文本；台账保留原判、追加勘误说明 |
| C-03 | 执行侧脚本只取 3 行做「倒序」判断（样本量不足，且 quoteStorage 有重复 quoteCode 行如 SF092111 auditStatus 0/1） | TC-QRY-11 | 复跑用全量/首 50 行 + 记录逆序位置；避免 3 行短序列恰好或恰不显逆序 |
| C-04 | 30 条 NOT_EXECUTED 主因=TESTQ7A/TESTC11A/TESTG8A 造数未就绪 + 切机构/UI 通道未执行 | QRY 12 条、SEC 12 条、LOG 6 条 | 按 PRE 补造数（客户池 TESTQ7A/B、C11A/B、G8A；机构树 A/B/A1/A2）；UI 通道就绪后定向重跑；当前判合法跳过不动账 |

## 六、签发意见

- C 路 33 条全量复核完毕：**确认 2（QRY-01/QRY-12 PASS 成立）· 无效待重跑 1（QRY-11 口径错位但 FAIL 方向成立）· 改判 0 · 合法跳过 30**。
- 出口：**QRY-11 维持 FAIL 方向（不得改判通过），按 C-01~C-03 修执行规格/证据后补证，待造数到位按原文闭合**；其余 30 条合法跳过，待前置造数/UI 通道就绪后定向重跑。
- 复核依据留痕：本文件 + 独立重放（quoteOperateSort 484 条逆序 54 处；quoteStorage 698 条逆序 81 处；quoteLoadUnload total 462、packaging 220、intercept 192、operateSort 484、storage 698；customerCode=TESTQ7A 五页签均 total=0）。
