// TC-SEG-14.api.spec.js — 仓内-R1 PASS 沉淀（API 通道·接口层补验）
// 源用例：财务需求2026_云仓_仓内作业价格_11.30_测试用例_v1.md · TC-SEG-14
// 证据：接口层 quoteStorage addOrUpdate（costCode=STORAGE_FEE、billingDimension=PALLET、warmLayer=LD、4 段 0~7/7~15/15~30/30~90 单价 2/1.8/1.5/1.2）→ code=200 创建 id=93024（已清理）→ ge
// 沉淀状态：草稿（未实跑）——R1 判定依据为网关直连 addOrUpdate/audit/delete/getPageList 实测
module.exports = {
  id: 'TC-SEG-14',
  title: "存储费计费维度=托盘，4 段存储天数区间（0~7/7~15/15~30/30~9",
  tenant: '智冷仓链',
  taskId: 'TC-SEG-14',
  lineage: { 源UI用例: 'TC-SEG-14', 菜单: '仓链云仓-仓内作业价格', 租户: '智冷仓链' },
  evidence: "接口层 quoteStorage addOrUpdate（costCode=STORAGE_FEE、billingDimension=PALLET、warmLayer=LD、4 段 0~7/7~15/15~30/30~90 单价 2/1.8/1.5/1.2）→ code=200 创建 id=93024（已清理）→ ge",
};
