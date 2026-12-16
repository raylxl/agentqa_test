// TC-QRY-08.api.spec.js — 仓内-R1 PASS 沉淀（API 通道·接口层补验）
// 源用例：财务需求2026_云仓_仓内作业价格_11.30_测试用例_v1.md · TC-QRY-08
// 证据：接口层 quoteOperateSort getPageList：按 quoteCode=CSF097506 查询 → total=1 且仅返回 id=97506；按 quoteName=SELF-DEL11-A 查询 → total=1 且仅返回 id=97506；两次查询均不混入其他报价。过滤字段生效且结果唯一。
// 沉淀状态：草稿（未实跑）——R1 判定依据为网关直连 addOrUpdate/audit/delete/getPageList 实测
module.exports = {
  id: 'TC-QRY-08',
  title: "按报价编码查询；按报价名称查询",
  tenant: '智冷仓链',
  taskId: 'TC-QRY-08',
  lineage: { 源UI用例: 'TC-QRY-08', 菜单: '仓链云仓-仓内作业价格', 租户: '智冷仓链' },
  evidence: "接口层 quoteOperateSort getPageList：按 quoteCode=CSF097506 查询 → total=1 且仅返回 id=97506；按 quoteName=SELF-DEL11-A 查询 → total=1 且仅返回 id=97506；两次查询均不混入其他报价。过滤字段生效且结果唯一。",
};
