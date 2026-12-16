// TC-DUP-01.api.spec.js — 仓内-R1 PASS 沉淀（API 通道·接口层补验）
// 源用例：财务需求2026_云仓_仓内作业价格_11.30_测试用例_v1.md · TC-DUP-01
// 证据：{"api": "quoteOperateSort addOrUpdate", "probe": "照抄 7 维 + 同区间", "result": "rejected「存在重复的报价【CSF097458】」"}
// 沉淀状态：草稿（未实跑）——R1 判定依据为网关直连 addOrUpdate/audit/delete/getPageList 实测
module.exports = {
  id: 'TC-DUP-01',
  title: "保存被拦截，页面出现提示信息；列表仍仅 1 条报价 X，未新增重复报价；列表刷新后无新增行",
  tenant: '智冷仓链',
  taskId: 'TC-DUP-01',
  lineage: { 源UI用例: 'TC-DUP-01', 菜单: '仓链云仓-仓内作业价格', 租户: '智冷仓链' },
  evidence: {"api": "quoteOperateSort addOrUpdate", "probe": "照抄 7 维 + 同区间", "result": "rejected「存在重复的报价【CSF097458】」"},
};
