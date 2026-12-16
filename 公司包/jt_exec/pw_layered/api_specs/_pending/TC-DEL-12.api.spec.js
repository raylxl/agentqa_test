// TC-DEL-12.api.spec.js — 仓内-R1 PASS 沉淀（API 通道·接口层补验）
// 源用例：财务需求2026_云仓_仓内作业价格_11.30_测试用例_v1.md · TC-DEL-12
// 证据：{"api": "quoteOperateSort audit+delete", "probe": "审核通过×未生效 delete", "result": "200 删除成功、记录移除", "created_id": 97467, "cleaned": true}
// 沉淀状态：草稿（未实跑）——R1 判定依据为网关直连 addOrUpdate/audit/delete/getPageList 实测
module.exports = {
  id: 'TC-DEL-12',
  title: "步骤 2 审核通过成功；步骤 3 弹出二次确认弹窗（未被拦截为不可删）；步骤 4 确认后提示删除成功，列表不再出现该报价",
  tenant: '智冷仓链',
  taskId: 'TC-DEL-12',
  lineage: { 源UI用例: 'TC-DEL-12', 菜单: '仓链云仓-仓内作业价格', 租户: '智冷仓链' },
  evidence: {"api": "quoteOperateSort audit+delete", "probe": "审核通过×未生效 delete", "result": "200 删除成功、记录移除", "created_id": 97467, "cleaned": true},
};
