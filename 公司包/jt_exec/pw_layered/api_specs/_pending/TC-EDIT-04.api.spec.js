// TC-EDIT-04.api.spec.js — 仓内-R1 PASS 沉淀（API 通道·接口层补验）
// 源用例：财务需求2026_云仓_仓内作业价格_11.30_测试用例_v1.md · TC-EDIT-04
// 证据：{"api": "quoteOperateSort audit(2)+addOrUpdate(id)", "probe": "驳回记录编辑", "result": "200、同 id 就地改、auditStatus 2→0、modifyBy=房耀华", "created_id": 97473, "cleaned": true}
// 沉淀状态：草稿（未实跑）——R1 判定依据为网关直连 addOrUpdate/audit/delete/getPageList 实测
module.exports = {
  id: 'TC-EDIT-04',
  title: "保存成功提示；列表报价名称=EDIT-驳回-01改；审核状态=未审核（由审核驳回复活为未审核）；修改人=当前登录账号、修",
  tenant: '智冷仓链',
  taskId: 'TC-EDIT-04',
  lineage: { 源UI用例: 'TC-EDIT-04', 菜单: '仓链云仓-仓内作业价格', 租户: '智冷仓链' },
  evidence: {"api": "quoteOperateSort audit(2)+addOrUpdate(id)", "probe": "驳回记录编辑", "result": "200、同 id 就地改、auditStatus 2→0、modifyBy=房耀华", "created_id": 97473, "cleaned": true},
};
