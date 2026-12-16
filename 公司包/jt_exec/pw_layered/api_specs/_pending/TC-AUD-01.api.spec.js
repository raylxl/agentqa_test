// TC-AUD-01.api.spec.js — 仓内-R1 PASS 沉淀（API 通道·接口层补验）
// 源用例：财务需求2026_云仓_仓内作业价格_11.30_测试用例_v1.md · TC-AUD-01
// 证据：{"api": "quoteOperateSort", "endpoint": "audit", "probe": "auditStatus=0→1", "result": "auditBy=房耀华 auditTime 非空 modifyBy/modifyTime 保持 null", "created_id": 97453, "cleaned": true}
// 沉淀状态：草稿（未实跑）——R1 判定依据为网关直连 addOrUpdate/audit/delete/getPageList 实测
module.exports = {
  id: 'TC-AUD-01',
  title: "1. 操作后出现成功提示信息；<br>2. 「审核状态」由「未审核」变为「审核通过」；<br>3. 「审核人」回填为当前",
  tenant: '智冷仓链',
  taskId: 'TC-AUD-01',
  lineage: { 源UI用例: 'TC-AUD-01', 菜单: '仓链云仓-仓内作业价格', 租户: '智冷仓链' },
  evidence: {"api": "quoteOperateSort", "endpoint": "audit", "probe": "auditStatus=0→1", "result": "auditBy=房耀华 auditTime 非空 modifyBy/modifyTime 保持 null", "created_id": 97453, "cleaned": true},
};
