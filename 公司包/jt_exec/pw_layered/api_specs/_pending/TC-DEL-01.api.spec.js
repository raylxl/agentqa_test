// TC-DEL-01.api.spec.js — 仓内-R1 PASS 沉淀（API 通道·接口层补验）
// 源用例：财务需求2026_云仓_仓内作业价格_11.30_测试用例_v1.md · TC-DEL-01
// 证据：{"api": "quoteOperateSort", "endpoint": "delete", "probe": "审核通过×生效中 deleteIds", "result": "rejected「选中的报价不允许删除」", "record_id": 97458, "still_exists": true, "note": "该探测记录因业务规则不可删，留作残留（已如实登记）", "clean
// 沉淀状态：草稿（未实跑）——R1 判定依据为网关直连 addOrUpdate/audit/delete/getPageList 实测
module.exports = {
  id: 'TC-DEL-01',
  title: "出现提示信息，记录仍在列表中，审核状态仍=审核通过、生效状态仍=生效中（提示文案与展示形态见 PRE 转测校准观察登记表",
  tenant: '智冷仓链',
  taskId: 'TC-DEL-01',
  lineage: { 源UI用例: 'TC-DEL-01', 菜单: '仓链云仓-仓内作业价格', 租户: '智冷仓链' },
  evidence: {"api": "quoteOperateSort", "endpoint": "delete", "probe": "审核通过×生效中 deleteIds", "result": "rejected「选中的报价不允许删除」", "record_id": 97458, "still_exists": true, "note": "该探测记录因业务规则不可删，留作残留（已如实登记）", "cleaned": false},
};
