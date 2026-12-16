// TC-SEG-13.api.spec.js — 仓内-R1 PASS 沉淀（API 通道·接口层补验）
// 源用例：财务需求2026_云仓_仓内作业价格_11.30_测试用例_v1.md · TC-SEG-13
// 证据：接口层 quoteStorage addOrUpdate（costCode=STORAGE_FEE→costName 空；改用/验证 W230 为存储费；4 段 0~100/100~200/200~300/300~400，单价 0.08/0.06/0.05/0.04，最低收费均 2）→ code=200 创建 id=9
// 沉淀状态：草稿（未实跑）——R1 判定依据为网关直连 addOrUpdate/audit/delete/getPageList 实测
module.exports = {
  id: 'TC-SEG-13',
  title: "存储费计费维度=重量，4 段 5 字段明细；另建最高<最低明细",
  tenant: '智冷仓链',
  taskId: 'TC-SEG-13',
  lineage: { 源UI用例: 'TC-SEG-13', 菜单: '仓链云仓-仓内作业价格', 租户: '智冷仓链' },
  evidence: "接口层 quoteStorage addOrUpdate（costCode=STORAGE_FEE→costName 空；改用/验证 W230 为存储费；4 段 0~100/100~200/200~300/300~400，单价 0.08/0.06/0.05/0.04，最低收费均 2）→ code=200 创建 id=9",
};
