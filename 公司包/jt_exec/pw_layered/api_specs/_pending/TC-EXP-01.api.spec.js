// TC-EXP-01.api.spec.js — 仓内-R1 PASS 沉淀（ui 通道 · round=5）
// 源用例：财务需求2026_云仓_仓内作业价格_11.30_测试用例_v1.md · TC-EXP-01
// 证据：UI实测（总部机构账号，操作/分拣页签）：
1) 查询命中 2 条（quoteName=Q16-）→ 点击「导出」→ 弹出 .el-message-box「导出确认」，文案「现在查看并下载文件｜取消｜确认」（含导出确认语义）；
2) 点击「确认」→ 弹窗关闭 → 触发 POST gateway-ll.../cwbms/quoteOperateSort/export（body {"page":1,"pageSize":10,"idList":[]}）→ 页面跳转导出任务页 /app/#/basicComponent/taskTemplateTable，任务列表出现新任务「仓链云仓-操作分拣费20261216103645175」（状态 已完成/30，dataNum=2）；
3) 点击该任务行「下载」→ POST .../import/getFileUrl（实际为导出下载取链接接口）→ 返回 result 为加密文件链接 → fetch 下载得 xlsx 5595 字节（非空）→ 解析可正常打开：sheet1(操作费明细 40列空数据) + sheet2(分拣费明细 27列 2 行数据 CSF097549/CSF097548)。

// 沉淀状态：草稿（未实跑）——判定依据为ui通道实测（见 evidence/detail）
module.exports = {
  id: 'TC-EXP-01',
  title: "操作/分拣页签按 quoteName 条件查询（命中 2 条）→点击主操作区「导出」→ 观察弹窗 → 点「确认」→ 导出任务页 → 下载任务文件 → 打开",
  tenant: '智冷仓链',
  taskId: 'TC-EXP-01',
  lineage: { 源UI用例: 'TC-EXP-01', 菜单: '仓链云仓-仓内作业价格', 租户: '智冷仓链' },
  evidence: "UI实测（总部机构账号，操作/分拣页签）： 1) 查询命中 2 条（quoteName=Q16-）→ 点击「导出」→ 弹出 .el-message-box「导出确认」，文案「现在查看并下载文件｜取消｜确认」（含导出确认语义）； 2) 点击「确认」→ 弹窗关闭 → 触发 POST gateway-ll.../cwbms/quoteOperateSort/export（body {\"page\":1,\"pageSize\":10,\"idList\":[]}）→ 页面跳转导出任务页 /app/#/basicComponent/taskTemplateTable，任务列表出现新任务「仓链云仓-操作分拣费20261216103645175」（状态 已完成/30，dataNum=2）； 3) 点击该任务行「下载」→ POST .../import/getFileUrl（实际为导出下载取链接接口）→ 返回 result 为加密文件链接 → fetch 下载得 xlsx 5595 字节（非空）→ 解析可正常打开：sheet1(操作费明细 40列空数据) + sheet2(分拣费明细 27列 2 行数据 CSF097549/CSF097548)。 ",
};
