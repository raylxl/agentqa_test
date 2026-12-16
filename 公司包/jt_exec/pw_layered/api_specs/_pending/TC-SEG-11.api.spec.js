// TC-SEG-11.api.spec.js — 仓内-R1 PASS 沉淀（API 通道·接口层补验）
// 源用例：财务需求2026_云仓_仓内作业价格_11.30_测试用例_v1.md · TC-SEG-11
// 证据：{"api": "quoteOperateSort addOrUpdate", "probe": "第2段 unitPrice=null,minPrice=null", "result": "rejected「第2行【】单价、最低收费不允许同时为空」"}
// 沉淀状态：草稿（未实跑）——R1 判定依据为网关直连 addOrUpdate/audit/delete/getPageList 实测
module.exports = {
  id: 'TC-SEG-11',
  title: "第 3 步提示有提示信息，保存被拦截（第 2 段单价与最低收费同时为空）；第 4 步保存成功，列表新增 1 条报价，详情",
  tenant: '智冷仓链',
  taskId: 'TC-SEG-11',
  lineage: { 源UI用例: 'TC-SEG-11', 菜单: '仓链云仓-仓内作业价格', 租户: '智冷仓链' },
  evidence: {"api": "quoteOperateSort addOrUpdate", "probe": "第2段 unitPrice=null,minPrice=null", "result": "rejected「第2行【】单价、最低收费不允许同时为空」"},
};
