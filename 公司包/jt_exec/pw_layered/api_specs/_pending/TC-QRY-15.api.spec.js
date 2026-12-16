// TC-QRY-15.api.spec.js — 仓内-R1 PASS 沉淀（API 通道·接口层补验）
// 源用例：财务需求2026_云仓_仓内作业价格_11.30_测试用例_v1.md · TC-QRY-15
// 证据：接口层 getPageList 行字段含 startDate/endDate/auditStatus；97506 同一条记录 startDate=1796054400000(2026-12-01)~endDate=1830182400000(2027-12-31) 处于生效中，auditStatus=1 审核通过；97
// 沉淀状态：草稿（未实跑）——R1 判定依据为网关直连 addOrUpdate/audit/delete/getPageList 实测
module.exports = {
  id: 'TC-QRY-15',
  title: "读取记录生效状态与审核状态",
  tenant: '智冷仓链',
  taskId: 'TC-QRY-15',
  lineage: { 源UI用例: 'TC-QRY-15', 菜单: '仓链云仓-仓内作业价格', 租户: '智冷仓链' },
  evidence: "接口层 getPageList 行字段含 startDate/endDate/auditStatus；97506 同一条记录 startDate=1796054400000(2026-12-01)~endDate=1830182400000(2027-12-31) 处于生效中，auditStatus=1 审核通过；97",
};
