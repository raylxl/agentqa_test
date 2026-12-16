// TC-DUP-14.api.spec.js — 仓内-R1 PASS 沉淀（API 通道·接口层补验）
// 源用例：财务需求2026_云仓_仓内作业价格_11.30_测试用例_v1.md · TC-DUP-14
// 证据：{"api": "quoteOperateSort addOrUpdate", "probe": "同键 settFlow=360 与 380", "result": "两次均 code=200 成功，两条并存", "created_ids": [97461, 97462], "cleaned": true}
// 沉淀状态：草稿（未实跑）——R1 判定依据为网关直连 addOrUpdate/audit/delete/getPageList 实测
module.exports = {
  id: 'TC-DUP-14',
  title: "保存成功无判重提示；列表同时存在 2 条报价：结算流向=总部收业务仓 与 结算流向=总部付操作仓，双向并存",
  tenant: '智冷仓链',
  taskId: 'TC-DUP-14',
  lineage: { 源UI用例: 'TC-DUP-14', 菜单: '仓链云仓-仓内作业价格', 租户: '智冷仓链' },
  evidence: {"api": "quoteOperateSort addOrUpdate", "probe": "同键 settFlow=360 与 380", "result": "两次均 code=200 成功，两条并存", "created_ids": [97461, 97462], "cleaned": true},
};
