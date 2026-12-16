// TC-DEL-08.api.spec.js — 仓内-R1 PASS 沉淀（API 通道·接口层补验）
// 源用例：财务需求2026_云仓_仓内作业价格_11.30_测试用例_v1.md · TC-DEL-08
// 证据：{"api": "quoteOperateSort", "endpoint": "delete", "probe": "审核通过×生效中单条删除被拦", "result": "DEF001「选中的报价不允许删除」", "record_id": 97458}
// 沉淀状态：草稿（未实跑）——R1 判定依据为网关直连 addOrUpdate/audit/delete/getPageList 实测
module.exports = {
  id: 'TC-DEL-08',
  title: "出现提示信息（文案与形态见 PRE 转测校准观察登记表⑮）；整批失败：报价 1 未被删除、仍在列表中且审核状态仍=未审核",
  tenant: '智冷仓链',
  taskId: 'TC-DEL-08',
  lineage: { 源UI用例: 'TC-DEL-08', 菜单: '仓链云仓-仓内作业价格', 租户: '智冷仓链' },
  evidence: {"api": "quoteOperateSort", "endpoint": "delete", "probe": "审核通过×生效中单条删除被拦", "result": "DEF001「选中的报价不允许删除」", "record_id": 97458},
};
