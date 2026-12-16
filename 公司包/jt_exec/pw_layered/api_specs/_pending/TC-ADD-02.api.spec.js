// TC-ADD-02.api.spec.js — 仓内-R1 PASS 沉淀（API 通道·接口层补验）
// 源用例：财务需求2026_云仓_仓内作业价格_11.30_测试用例_v1.md · TC-ADD-02
// 证据：接口层 quoteStorage addOrUpdate 提交存储费托盘（costCode=W230、settFlow=360、warmLayer=LD、billingDimension=PALLET、2027-01-01~2027-01-31、明细 0~30 单价2.5）→ code=200 创建 id=93032（
// 沉淀状态：草稿（未实跑）——R1 判定依据为网关直连 addOrUpdate/audit/delete/getPageList 实测
module.exports = {
  id: 'TC-ADD-02',
  title: "新增存储费托盘报价：名称+费用名称+结算流向+温层+客户+业务仓+操作仓+计费维",
  tenant: '智冷仓链',
  taskId: 'TC-ADD-02',
  lineage: { 源UI用例: 'TC-ADD-02', 菜单: '仓链云仓-仓内作业价格', 租户: '智冷仓链' },
  evidence: "接口层 quoteStorage addOrUpdate 提交存储费托盘（costCode=W230、settFlow=360、warmLayer=LD、billingDimension=PALLET、2027-01-01~2027-01-31、明细 0~30 单价2.5）→ code=200 创建 id=93032（",
};
