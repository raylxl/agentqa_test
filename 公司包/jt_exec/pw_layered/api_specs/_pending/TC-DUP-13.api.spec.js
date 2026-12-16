// TC-DUP-13.api.spec.js — 仓内-R1 PASS 沉淀（API 通道·接口层补验）
// 源用例：财务需求2026_云仓_仓内作业价格_11.30_测试用例_v1.md · TC-DUP-13
// 证据：接口层 quoteOperateSort：客户=null、业务仓=L230302、操作仓=L230304（空值维度参与判重）、同 7 维同窗口新建 → 拦截「存在重复的报价【CSF097201】」→ 未新增。
// 沉淀状态：草稿（未实跑）——R1 判定依据为网关直连 addOrUpdate/audit/delete/getPageList 实测
module.exports = {
  id: 'TC-DUP-13',
  title: "操作费客户留空/业务仓留空/操作仓有值（空值维度）复述报价 G 同 7 维同日期",
  tenant: '智冷仓链',
  taskId: 'TC-DUP-13',
  lineage: { 源UI用例: 'TC-DUP-13', 菜单: '仓链云仓-仓内作业价格', 租户: '智冷仓链' },
  evidence: "接口层 quoteOperateSort：客户=null、业务仓=L230302、操作仓=L230304（空值维度参与判重）、同 7 维同窗口新建 → 拦截「存在重复的报价【CSF097201】」→ 未新增。",
};
