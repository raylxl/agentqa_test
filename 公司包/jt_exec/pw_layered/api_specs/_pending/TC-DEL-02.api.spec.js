// TC-DEL-02.api.spec.js — 仓内-R1 PASS 沉淀（API 通道·接口层补验）
// 源用例：财务需求2026_云仓_仓内作业价格_11.30_测试用例_v1.md · TC-DEL-02
// 证据：{"api": "quoteOperateSort addOrUpdate+delete", "probe": "未审核记录 delete", "result": "200 删除成功、记录移除", "created_id": 97464, "cleaned": true}
// 沉淀状态：草稿（未实跑）——R1 判定依据为网关直连 addOrUpdate/audit/delete/getPageList 实测
module.exports = {
  id: 'TC-DEL-02',
  title: "步骤 3 弹出二次确认弹窗（提示删除操作需确认）；步骤 4 确认后提示删除成功，列表不再出现该报价行（记录被移除，不是仅",
  tenant: '智冷仓链',
  taskId: 'TC-DEL-02',
  lineage: { 源UI用例: 'TC-DEL-02', 菜单: '仓链云仓-仓内作业价格', 租户: '智冷仓链' },
  evidence: {"api": "quoteOperateSort addOrUpdate+delete", "probe": "未审核记录 delete", "result": "200 删除成功、记录移除", "created_id": 97464, "cleaned": true},
};
