// TC-ADD-04.api.spec.js — 仓内-R1 PASS 沉淀（API 通道·接口层补验）
// 源用例：财务需求2026_云仓_仓内作业价格_11.30_测试用例_v1.md · TC-ADD-04
// 证据：接口层 quotePackaging addOrUpdate（costCode=W100、costName=包装服务费、settFlow=360、detailModel=MATERIAL、2027-01-05~2027-01-25、明细 materialCode=LMN230524001/materialTypeCod
// 沉淀状态：草稿（未实跑）——R1 判定依据为网关直连 addOrUpdate/audit/delete/getPageList 实测
module.exports = {
  id: 'TC-ADD-04',
  title: "新增包装服务费报价：费用名称=包装服务费、结算流向=总部收业务仓、1 行包材耗材",
  tenant: '智冷仓链',
  taskId: 'TC-ADD-04',
  lineage: { 源UI用例: 'TC-ADD-04', 菜单: '仓链云仓-仓内作业价格', 租户: '智冷仓链' },
  evidence: "接口层 quotePackaging addOrUpdate（costCode=W100、costName=包装服务费、settFlow=360、detailModel=MATERIAL、2027-01-05~2027-01-25、明细 materialCode=LMN230524001/materialTypeCod",
};
