// TC-DUP-15.api.spec.js — 仓内-R1 PASS 沉淀（API 通道·接口层补验）
// 源用例：财务需求2026_云仓_仓内作业价格_11.30_测试用例_v1.md · TC-DUP-15
// 证据：接口层 quoteOperateSort：基准操作费 id=97494（costCode=W10）在窗 → 同 7 维改 costCode=SORTING_FEE 分拣费、同窗口新建 → code=200 放行（COST 参与判重、跨费用名称不判重）→ 已清理验证。跨页签（拦截费 quoteIntercept，cost
// 沉淀状态：草稿（未实跑）——R1 判定依据为网关直连 addOrUpdate/audit/delete/getPageList 实测
module.exports = {
  id: 'TC-DUP-15',
  title: "操作/分拣页签改选分拣费（跨费用名称/跨页签）新增",
  tenant: '智冷仓链',
  taskId: 'TC-DUP-15',
  lineage: { 源UI用例: 'TC-DUP-15', 菜单: '仓链云仓-仓内作业价格', 租户: '智冷仓链' },
  evidence: "接口层 quoteOperateSort：基准操作费 id=97494（costCode=W10）在窗 → 同 7 维改 costCode=SORTING_FEE 分拣费、同窗口新建 → code=200 放行（COST 参与判重、跨费用名称不判重）→ 已清理验证。跨页签（拦截费 quoteIntercept，cost",
};
