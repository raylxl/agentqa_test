// TC-ADD-05.api.spec.js — 仓内-R1 PASS 沉淀（API 通道·接口层补验）
// 源用例：财务需求2026_云仓_仓内作业价格_11.30_测试用例_v1.md · TC-ADD-05
// 证据：接口层 quoteLoadUnload addOrUpdate（costCode=CP00001、costName=装车费、settFlow=360、orderType=1、detailModel=TIER、2027-01-31~2027-01-31、明细 0~10 单价0.3 最低1）→ code=200 创建 id
// 沉淀状态：草稿（未实跑）——R1 判定依据为网关直连 addOrUpdate/audit/delete/getPageList 实测
module.exports = {
  id: 'TC-ADD-05',
  title: "新增装卸/出入库报价：费用名称=装车费、结算流向=总部收业务仓、1 段重量明细（",
  tenant: '智冷仓链',
  taskId: 'TC-ADD-05',
  lineage: { 源UI用例: 'TC-ADD-05', 菜单: '仓链云仓-仓内作业价格', 租户: '智冷仓链' },
  evidence: "接口层 quoteLoadUnload addOrUpdate（costCode=CP00001、costName=装车费、settFlow=360、orderType=1、detailModel=TIER、2027-01-31~2027-01-31、明细 0~10 单价0.3 最低1）→ code=200 创建 id",
};
