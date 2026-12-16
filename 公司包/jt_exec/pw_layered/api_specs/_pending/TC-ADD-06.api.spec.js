// TC-ADD-06.api.spec.js — 仓内-R1 PASS 沉淀（API 通道·接口层补验）
// 源用例：财务需求2026_云仓_仓内作业价格_11.30_测试用例_v1.md · TC-ADD-06
// 证据：接口层 quoteIntercept addOrUpdate（costCode=W150、costName=订单拦截费、settFlow=380、orderType=3、specialAttributes=1、2027-01-12~2027-01-22、明细 0~5 单价1 最低2）→ code=200 创建 id=9
// 沉淀状态：草稿（未实跑）——R1 判定依据为网关直连 addOrUpdate/audit/delete/getPageList 实测
module.exports = {
  id: 'TC-ADD-06',
  title: "新增订单拦截费报价：费用名称=订单拦截费、结算流向=总部付操作仓、订单类型=B2",
  tenant: '智冷仓链',
  taskId: 'TC-ADD-06',
  lineage: { 源UI用例: 'TC-ADD-06', 菜单: '仓链云仓-仓内作业价格', 租户: '智冷仓链' },
  evidence: "接口层 quoteIntercept addOrUpdate（costCode=W150、costName=订单拦截费、settFlow=380、orderType=3、specialAttributes=1、2027-01-12~2027-01-22、明细 0~5 单价1 最低2）→ code=200 创建 id=9",
};
