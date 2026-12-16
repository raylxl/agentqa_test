// TC-DUP-18.api.spec.js — 仓内-R1 PASS 沉淀（API 通道·接口层补验）
// 源用例：财务需求2026_云仓_仓内作业价格_11.30_测试用例_v1.md · TC-DUP-18
// 证据：{"api": "quoteOperateSort addOrUpdate + quoteStorage getPageList", "probe": "区间相接边界", "result": "判重拦截；过滤命中端点相接"}
// 沉淀状态：草稿（未实跑）——R1 判定依据为网关直连 addOrUpdate/audit/delete/getPageList 实测
module.exports = {
  id: 'TC-DUP-18',
  title: "步骤 1 查询结果命中报价 L（相接=命中）；步骤 3 保存被拦截并出现提示信息（相接=判重拦截）；查询与判重对同一相接",
  tenant: '智冷仓链',
  taskId: 'TC-DUP-18',
  lineage: { 源UI用例: 'TC-DUP-18', 菜单: '仓链云仓-仓内作业价格', 租户: '智冷仓链' },
  evidence: {"api": "quoteOperateSort addOrUpdate + quoteStorage getPageList", "probe": "区间相接边界", "result": "判重拦截；过滤命中端点相接"},
};
