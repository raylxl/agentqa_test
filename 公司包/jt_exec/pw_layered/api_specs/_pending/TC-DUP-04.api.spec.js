// TC-DUP-04.api.spec.js — 仓内-R1 PASS 沉淀（API 通道·接口层补验 round=4）
// 源用例：财务需求2026_云仓_仓内作业价格_11.30_测试用例_v1.md · TC-DUP-04
// 证据：接口层 quoteStorage：建基准 R4-DUP04-01（costCode=W230存储费、settFlow=360、billingDimension=PALLET、业务仓L230302/操作仓L230304、区间2061-09-01~2061-09-30）→ id=93042 成功；同7维同区间再建 R4-DUP04-02 → 拦截「存在重复的报价【SF093042】」。与预期一致（基准已删，delete 200）。
// 沉淀状态：草稿（未实跑）——R1 判定依据为网关直连 addOrUpdate/audit/delete/getPageList 实测
module.exports = {
  id: 'TC-DUP-04',
  title: "存储费页签：费用名称存储费、settFlow=360、客户空、业务仓杭州一号仓、操作仓杭州一号仓、温层冷藏、计费维度托盘，同区间再建 TESTD3-存储-01",
  tenant: '智冷仓链',
  taskId: 'TC-DUP-04',
  lineage: { 源UI用例: 'TC-DUP-04', 菜单: '仓链云仓-仓内作业价格', 租户: '智冷仓链' },
  evidence: "接口层 quoteStorage：建基准 R4-DUP04-01（costCode=W230存储费、settFlow=360、billingDimension=PALLET、业务仓L230302/操作仓L230304、区间2061-09-01~2061-09-30）→ id=93042 成功；同7维同区间再建 R4-DUP04-02 → 拦截「存在重复的报价【SF093042】」。与预期一致（基准已删，delete 200）。",
};
