// TC-AUD-10.api.spec.js — 仓内-R1 PASS 沉淀（API 通道·接口层补验）
// 源用例：财务需求2026_云仓_仓内作业价格_11.30_测试用例_v1.md · TC-AUD-10
// 证据：{"api": "quoteOperateSort audit after edit", "probe": "编辑设 modifyBy 后审核", "result": "modifyBy/modifyTime 审核前后完全一致；auditBy/auditTime 新回填", "created_id": 97476, "cleaned": true}
// 沉淀状态：草稿（未实跑）——R1 判定依据为网关直连 addOrUpdate/audit/delete/getPageList 实测
module.exports = {
  id: 'TC-AUD-10',
  title: "1. 审核状态变为「审核通过」；<br>2. 「审核人」「审核时间」回填为当前登录账号与审核操作当时系统时间（非空）；<",
  tenant: '智冷仓链',
  taskId: 'TC-AUD-10',
  lineage: { 源UI用例: 'TC-AUD-10', 菜单: '仓链云仓-仓内作业价格', 租户: '智冷仓链' },
  evidence: {"api": "quoteOperateSort audit after edit", "probe": "编辑设 modifyBy 后审核", "result": "modifyBy/modifyTime 审核前后完全一致；auditBy/auditTime 新回填", "created_id": 97476, "cleaned": true},
};
