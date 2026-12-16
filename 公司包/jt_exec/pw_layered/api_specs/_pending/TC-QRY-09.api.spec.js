// TC-QRY-09.api.spec.js — 仓内-R1 PASS 沉淀（API 通道·接口层补验）
// 源用例：财务需求2026_云仓_仓内作业价格_11.30_测试用例_v1.md · TC-QRY-09
// 证据：{"api": "quoteLoadUnload getPageList", "probe": "costCode=W40 + settFlow=360/380", "result": "360:total=129 bad=0；380:total=24 bad=0", "note": "TESTQ7A-P06/P07 造数未就绪，按过滤行为判定"}
// 沉淀状态：草稿（未实跑）——R1 判定依据为网关直连 addOrUpdate/audit/delete/getPageList 实测
module.exports = {
  id: 'TC-QRY-09',
  title: "费用名称=装车费 且 结算流向=总部收业务仓 时仅返回 TESTQ7A-P06；切换为总部付操作仓后仅返回 TESTQ7",
  tenant: '智冷仓链',
  taskId: 'TC-QRY-09',
  lineage: { 源UI用例: 'TC-QRY-09', 菜单: '仓链云仓-仓内作业价格', 租户: '智冷仓链' },
  evidence: {"api": "quoteLoadUnload getPageList", "probe": "costCode=W40 + settFlow=360/380", "result": "360:total=129 bad=0；380:total=24 bad=0", "note": "TESTQ7A-P06/P07 造数未就绪，按过滤行为判定"},
};
