// TC-EDIT-05.api.spec.js — 仓内-R1 PASS 沉淀（API 通道·接口层补验）
// 源用例：财务需求2026_云仓_仓内作业价格_11.30_测试用例_v1.md · TC-EDIT-05
// 证据：{"api": "quoteOperateSort addOrUpdate(id)", "probe": "7维+区间不变仅改 name", "result": "200、同 id 就地改、无判重、modifyBy=房耀华、auditStatus=0", "created_id": 97472, "cleaned": true}
// 沉淀状态：草稿（未实跑）——R1 判定依据为网关直连 addOrUpdate/audit/delete/getPageList 实测
module.exports = {
  id: 'TC-EDIT-05',
  title: "保存成功提示（不出现判重拦截提示）；列表报价名称=EDIT-自比对-01改；审核状态=未审核；修改人=当前登录账号、修改",
  tenant: '智冷仓链',
  taskId: 'TC-EDIT-05',
  lineage: { 源UI用例: 'TC-EDIT-05', 菜单: '仓链云仓-仓内作业价格', 租户: '智冷仓链' },
  evidence: {"api": "quoteOperateSort addOrUpdate(id)", "probe": "7维+区间不变仅改 name", "result": "200、同 id 就地改、无判重、modifyBy=房耀华、auditStatus=0", "created_id": 97472, "cleaned": true},
};
