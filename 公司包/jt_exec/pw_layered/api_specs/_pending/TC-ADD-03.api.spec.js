// TC-ADD-03.api.spec.js — 仓内-R1 PASS 沉淀（API 通道·接口层补验）
// 源用例：财务需求2026_云仓_仓内作业价格_11.30_测试用例_v1.md · TC-ADD-03
// 证据：接口层 quoteOperateSort addOrUpdate（costCode=W10、costName=操作费、settFlow=380、orderType=1、billingDimension=SKU、specialAttributes=1、2027-01-10~2027-01-20、SKU 明细 basicV
// 沉淀状态：草稿（未实跑）——R1 判定依据为网关直连 addOrUpdate/audit/delete/getPageList 实测
module.exports = {
  id: 'TC-ADD-03',
  title: "新增操作费 SKU 贴单即发报价：费用名称=操作费、结算流向=总部付操作仓、特殊",
  tenant: '智冷仓链',
  taskId: 'TC-ADD-03',
  lineage: { 源UI用例: 'TC-ADD-03', 菜单: '仓链云仓-仓内作业价格', 租户: '智冷仓链' },
  evidence: "接口层 quoteOperateSort addOrUpdate（costCode=W10、costName=操作费、settFlow=380、orderType=1、billingDimension=SKU、specialAttributes=1、2027-01-10~2027-01-20、SKU 明细 basicV",
};
