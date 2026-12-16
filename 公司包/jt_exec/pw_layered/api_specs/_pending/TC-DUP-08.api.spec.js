// TC-DUP-08.api.spec.js — 仓内-R1 PASS 沉淀（API 通道·接口层补验）
// 源用例：财务需求2026_云仓_仓内作业价格_11.30_测试用例_v1.md · TC-DUP-08
// 证据：接口层 quoteOperateSort addOrUpdate：同 7 维、startDate=endDate=ms(2027-03-31) 端点相等 → 拦截「存在重复的报价【CIO093033】」→ 未新增（端点相等判为重）。
// 沉淀状态：草稿（未实跑）——R1 判定依据为网关直连 addOrUpdate/audit/delete/getPageList 实测
module.exports = {
  id: 'TC-DUP-08',
  title: "同 7 维、生效/失效日期均相等（端点相等）→保存",
  tenant: '智冷仓链',
  taskId: 'TC-DUP-08',
  lineage: { 源UI用例: 'TC-DUP-08', 菜单: '仓链云仓-仓内作业价格', 租户: '智冷仓链' },
  evidence: "接口层 quoteOperateSort addOrUpdate：同 7 维、startDate=endDate=ms(2027-03-31) 端点相等 → 拦截「存在重复的报价【CIO093033】」→ 未新增（端点相等判为重）。",
};
