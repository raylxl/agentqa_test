// TC-ADD-15.api.spec.js — 仓内-R1 PASS 沉淀（API 通道·接口层补验）
// 源用例：财务需求2026_云仓_仓内作业价格_11.30_测试用例_v1.md · TC-ADD-15
// 证据：接口层 quoteStorage addOrUpdate 温层为空（warmLayer=null）→ code=200 创建成功（已清理）→ 校验缺失，落 FAIL；R1 已判。
// 沉淀状态：草稿（未实跑）——R1 判定依据为网关直连 addOrUpdate/audit/delete/getPageList 实测
module.exports = {
  id: 'TC-ADD-15',
  title: "新增存储费（存储费温层为空）→保存",
  tenant: '智冷仓链',
  taskId: 'TC-ADD-15',
  lineage: { 源UI用例: 'TC-ADD-15', 菜单: '仓链云仓-仓内作业价格', 租户: '智冷仓链' },
  evidence: "接口层 quoteStorage addOrUpdate 温层为空（warmLayer=null）→ code=200 创建成功（已清理）→ 校验缺失，落 FAIL；R1 已判。",
};
