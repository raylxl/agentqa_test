// TC-AUD-02.api.spec.js — 仓内-R1 PASS 沉淀（API 通道·接口层补验）
// 源用例：财务需求2026_云仓_仓内作业价格_11.30_测试用例_v1.md · TC-AUD-02
// 证据：{"api": "quoteOperateSort", "endpoint": "audit", "probe": "auditStatus=2 直驳 / 已通过后再驳回", "result": "直驳:auditStatus=2 生效；已通过后再驳回:200 但状态仍=1", "created_ids": [97454, 97455], "cleaned": true}
// 沉淀状态：草稿（未实跑）——R1 判定依据为网关直连 addOrUpdate/audit/delete/getPageList 实测
module.exports = {
  id: 'TC-AUD-02',
  title: "1. 步骤 2：审核状态由「未审核」变为「审核通过」，审核人回填为当前登录账号，审核时间非空；<br>2. 步骤 3：审",
  tenant: '智冷仓链',
  taskId: 'TC-AUD-02',
  lineage: { 源UI用例: 'TC-AUD-02', 菜单: '仓链云仓-仓内作业价格', 租户: '智冷仓链' },
  evidence: {"api": "quoteOperateSort", "endpoint": "audit", "probe": "auditStatus=2 直驳 / 已通过后再驳回", "result": "直驳:auditStatus=2 生效；已通过后再驳回:200 但状态仍=1", "created_ids": [97454, 97455], "cleaned": true},
};
