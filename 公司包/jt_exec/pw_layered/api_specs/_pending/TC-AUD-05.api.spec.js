// TC-AUD-05.api.spec.js — 仓内-R1 PASS 沉淀（API 通道·接口层补验）
// 源用例：财务需求2026_云仓_仓内作业价格_11.30_测试用例_v1.md · TC-AUD-05
// 证据：接口层 quoteOperateSort audit 批量 auditIds 混勾 → 部分成功（非整批原子）、落 FAIL；R1 已判。
// 沉淀状态：草稿（未实跑）——R1 判定依据为网关直连 addOrUpdate/audit/delete/getPageList 实测
module.exports = {
  id: 'TC-AUD-05',
  title: "批量勾选审核通过/驳回混勾提交",
  tenant: '智冷仓链',
  taskId: 'TC-AUD-05',
  lineage: { 源UI用例: 'TC-AUD-05', 菜单: '仓链云仓-仓内作业价格', 租户: '智冷仓链' },
  evidence: "接口层 quoteOperateSort audit 批量 auditIds 混勾 → 部分成功（非整批原子）、落 FAIL；R1 已判。",
};
