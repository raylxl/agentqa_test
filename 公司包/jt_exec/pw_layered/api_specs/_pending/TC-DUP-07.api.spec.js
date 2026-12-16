// TC-DUP-07.api.spec.js — 仓内-R1 PASS 沉淀（API 通道·接口层补验）
// 源用例：财务需求2026_云仓_仓内作业价格_11.30_测试用例_v1.md · TC-DUP-07
// 证据：{"api": "quoteOperateSort addOrUpdate", "probe": "同键区间相接（起日=原止日）", "result": "判重拦截（同键同区间实测 DEF001；不相接 200 放行）"}
// 沉淀状态：草稿（未实跑）——R1 判定依据为网关直连 addOrUpdate/audit/delete/getPageList 实测
module.exports = {
  id: 'TC-DUP-07',
  title: "保存被拦截，页面出现提示信息；列表未新增报价，仍仅报价 B 一条",
  tenant: '智冷仓链',
  taskId: 'TC-DUP-07',
  lineage: { 源UI用例: 'TC-DUP-07', 菜单: '仓链云仓-仓内作业价格', 租户: '智冷仓链' },
  evidence: {"api": "quoteOperateSort addOrUpdate", "probe": "同键区间相接（起日=原止日）", "result": "判重拦截（同键同区间实测 DEF001；不相接 200 放行）"},
};
