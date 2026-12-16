// TC-DUP-12.api.spec.js — 仓内-R1 PASS 沉淀（API 通道·接口层补验）
// 源用例：财务需求2026_云仓_仓内作业价格_11.30_测试用例_v1.md · TC-DUP-12
// 证据：接口层 quoteOperateSort：已审核通过记录 97506（auditStatus=1）同 7 维同窗口新增 → 拦截「存在重复的报价【CSF097506】」；getDetail 97506 auditStatus 仍=1 未变 → 与预期一致。
// 沉淀状态：草稿（未实跑）——R1 判定依据为网关直连 addOrUpdate/audit/delete/getPageList 实测
module.exports = {
  id: 'TC-DUP-12',
  title: "对已审核通过报价 F 同 7 维同日期新增",
  tenant: '智冷仓链',
  taskId: 'TC-DUP-12',
  lineage: { 源UI用例: 'TC-DUP-12', 菜单: '仓链云仓-仓内作业价格', 租户: '智冷仓链' },
  evidence: "接口层 quoteOperateSort：已审核通过记录 97506（auditStatus=1）同 7 维同窗口新增 → 拦截「存在重复的报价【CSF097506】」；getDetail 97506 auditStatus 仍=1 未变 → 与预期一致。",
};
