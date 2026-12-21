# 仓内作业价格 仓内-R1 执行判定质疑门 · D 路（14 条）

> 质疑方：同一会话内复核（独立质疑子代理 D 路因上游 502 失败，未产出；本文件按同一口径逐条落值，如实标注来源）
> 输入：复核包 review_packets_v2 逐条全量，无抽样 · 依据=册原文 exp/step/pre + 账本 detail/reason + 环境事实

| 复核结论 | 条数 |
| --- | ---: |
| 确认 | 0 |
| 无效待重跑 | 0 |
| 合法跳过 | 14 |

| TC | 册判定 | 复核结论 | 一句话依据 | 建议处置 |
| --- | --- | --- | --- | --- |
| TC-EXP-01 | NOT_EXECUTED | 合法跳过 | 本条预期=「1）点击「导出」后弹出「导出确认」弹窗（弹窗标题与提示文案含导出确认语义）；2）点击确认后弹窗关闭并触发文件下载，下载文」；导出弹窗「导出确认」→ getFileUrl → 下载文件；需 UI 交互与文件落盘核对；账本判 NOT_EXECUTED，跳过理由与原文相符（导出链路需 UI 触发与文件落盘，未执行）。 | 维持（补造数/UI 后重跑） |
| TC-EXP-02 | NOT_EXECUTED | 合法跳过 | 本条预期=「1）导出文件表头列与列表当前可见列逐列一致、列序一致；2）表头与数据中均不含复选框列与「操作」列（无详情/编辑/复制/修」；导出弹窗「导出确认」→ getFileUrl → 下载文件；需 UI 交互与文件落盘核对；账本判 NOT_EXECUTED，跳过理由与原文相符（导出链路需 UI 触发与文件落盘，未执行）。 | 维持（补造数/UI 后重跑） |
| TC-EXP-03 | NOT_EXECUTED | 合法跳过 | 本条预期=「1）五个页签导出文件表头均与该页签列表实际可见列一致、列序一致（不含操作列与复选框）；2）差异列（温层/订单类型/特殊属」；导出弹窗「导出确认」→ getFileUrl → 下载文件；需 UI 交互与文件落盘核对；账本判 NOT_EXECUTED，跳过理由与原文相符（导出链路需 UI 触发与文件落盘，未执行）。 | 维持（补造数/UI 后重跑） |
| TC-EXP-04 | NOT_EXECUTED | 合法跳过 | 本条预期=「1）步骤 3 导出文件行数＝12（按查询条件全量命中行，非仅当前页 10 条），且所有行客户均为 TESTX10A、无 」；导出弹窗「导出确认」→ getFileUrl → 下载文件；需 UI 交互与文件落盘核对；账本判 NOT_EXECUTED，跳过理由与原文相符（导出链路需 UI 触发与文件落盘，未执行）。 | 维持（补造数/UI 后重跑） |
| TC-EXP-05 | NOT_EXECUTED | 合法跳过 | 本条预期=「1）列表可见行＝①③⑤（按业务仓/操作仓为登录机构及其下级机构判定，维度为空默认满足），②④不可见；2）导出文件行集合与」；导出弹窗「导出确认」→ getFileUrl → 下载文件；需 UI 交互与文件落盘核对；账本判 NOT_EXECUTED，跳过理由与原文相符（导出链路需 UI 触发与文件落盘，未执行）。 | 维持（补造数/UI 后重跑） |
| TC-EXP-06 | NOT_EXECUTED | 合法跳过 | 本条预期=「1）点击「导出」弹出「导出确认」弹窗；2）确认后生成导出文件；3）文件仅含表头行（列集与列表可见列一致、不含操作列与复选」；导出弹窗「导出确认」→ getFileUrl → 下载文件；需 UI 交互与文件落盘核对；账本判 NOT_EXECUTED，跳过理由与原文相符（导出链路需 UI 触发与文件落盘，未执行）。 | 维持（补造数/UI 后重跑） |
| TC-EXP-07 | NOT_EXECUTED | 合法跳过 | 本条预期=「1）文件 1 行数＝P、全部为客户 TESTX10A；2）文件 2 以已生效查询条件（最近一次查询结果）为准，导出范围与」；导出弹窗「导出确认」→ getFileUrl → 下载文件；需 UI 交互与文件落盘核对；账本判 NOT_EXECUTED，跳过理由与原文相符（导出链路需 UI 触发与文件落盘，未执行）。 | 维持（补造数/UI 后重跑） |
| TC-XPAGE-01 | NOT_EXECUTED | 合法跳过 | 本条预期=「页签顺序为：存储费 / 操作/分拣 / 包装服务费 / 装卸/出入库 / 拦截费；费用名称值域：存储费=存储费；操作/分」；五页签字段/列集差异需 UI 逐页签核对（点击页签到弹窗/表头）；账本判 NOT_EXECUTED，跳过理由与原文相符（接口侧 getPageList 行键实测有 billingDimension/detailModel/orderType/specialAttributes/warmLayer）。 | 维持（补造数/UI 后重跑） |
| TC-XPAGE-02 | NOT_EXECUTED | 合法跳过 | 本条预期=「弹窗有「温层」下拉，枚举=冷冻/冷藏/常温/保鲜/其他且为空时不可保存；弹窗无「订单类型」「特殊属性」字段；有「计费维度」；五页签字段/列集差异需 UI 逐页签核对（点击页签到弹窗/表头）；账本判 NOT_EXECUTED，跳过理由与原文相符（接口侧 getPageList 行键实测有 billingDimension/detailModel/orderType/specialAttributes/warmLayer）。 | 维持（补造数/UI 后重跑） |
| TC-XPAGE-03 | NOT_EXECUTED | 合法跳过 | 本条预期=「弹窗有「订单类型」下拉与「特殊属性」下拉（枚举=贴单即发+空），无「温层」字段；操作费→订单类型自动带出 B2C出库、计」；五页签字段/列集差异需 UI 逐页签核对（点击页签到弹窗/表头）；账本判 NOT_EXECUTED，跳过理由与原文相符（接口侧 getPageList 行键实测有 billingDimension/detailModel/orderType/specialAttributes/warmLayer）。 | 维持（补造数/UI 后重跑） |
| TC-XPAGE-04 | NOT_EXECUTED | 合法跳过 | 本条预期=「弹窗无「订单类型」「特殊属性」「温层」「计费维度」字段；价格明细为包材耗材明细（包材耗材下拉必填、类型按包材耗材带出置灰」；五页签字段/列集差异需 UI 逐页签核对（点击页签到弹窗/表头）；账本判 NOT_EXECUTED，跳过理由与原文相符（接口侧 getPageList 行键实测有 billingDimension/detailModel/orderType/specialAttributes/warmLayer）。 | 维持（补造数/UI 后重跑） |
| TC-XPAGE-05 | NOT_EXECUTED | 合法跳过 | 本条预期=「弹窗有「订单类型」「特殊属性」字段，无「温层」「计费维度」字段；装车费/出库费订单类型可选 B2C出库、B2B出库；卸车」；五页签字段/列集差异需 UI 逐页签核对（点击页签到弹窗/表头）；账本判 NOT_EXECUTED，跳过理由与原文相符（接口侧 getPageList 行键实测有 billingDimension/detailModel/orderType/specialAttributes/warmLayer）。 | 维持（补造数/UI 后重跑） |
| TC-XPAGE-06 | NOT_EXECUTED | 合法跳过 | 本条预期=「弹窗有「特殊属性」下拉，枚举=贴单即发+空（可选、非必填，与操作费同枚举），有「订单类型」下拉（可选 B2B出库/B2C」；五页签字段/列集差异需 UI 逐页签核对（点击页签到弹窗/表头）；账本判 NOT_EXECUTED，跳过理由与原文相符（接口侧 getPageList 行键实测有 billingDimension/detailModel/orderType/specialAttributes/warmLayer）。 | 维持（补造数/UI 后重跑） |
| TC-XPAGE-07 | NOT_EXECUTED | 合法跳过 | 本条预期=「差异列与各页签字段口径一致：存储费含「温层」不含订单类型/特殊属性；操作/分拣含「订单类型」「特殊属性」不含温层；包装服」；五页签字段/列集差异需 UI 逐页签核对（点击页签到弹窗/表头）；账本判 NOT_EXECUTED，跳过理由与原文相符（接口侧 getPageList 行键实测有 billingDimension/detailModel/orderType/specialAttributes/warmLayer）。 | 维持（补造数/UI 后重跑） |
