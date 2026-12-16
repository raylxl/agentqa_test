// TC-EDIT-01.api.spec.js — 仓内-R1 PASS 沉淀（API 通道·接口层补验）
// 源用例：财务需求2026_云仓_仓内作业价格_11.30_测试用例_v1.md · TC-EDIT-01
// 证据：{"api": "quoteOperateSort", "endpoint": "addOrUpdate", "probe": "带 id 改 quoteName+endDate", "result": "200、字段更新、modifyBy=房耀华、auditStatus=0", "created_id": 97456, "cleaned": true}
// 沉淀状态：草稿（未实跑）——R1 判定依据为网关直连 addOrUpdate/audit/delete/getPageList 实测
module.exports = {
  id: 'TC-EDIT-01',
  title: "保存成功提示；列表报价名称=EDIT-未审核-01改、失效日期=2027-04-29；审核状态仍=未审核；修改人=当前登",
  tenant: '智冷仓链',
  taskId: 'TC-EDIT-01',
  lineage: { 源UI用例: 'TC-EDIT-01', 菜单: '仓链云仓-仓内作业价格', 租户: '智冷仓链' },
  evidence: {"api": "quoteOperateSort", "endpoint": "addOrUpdate", "probe": "带 id 改 quoteName+endDate", "result": "200、字段更新、modifyBy=房耀华、auditStatus=0", "created_id": 97456, "cleaned": true},
};
