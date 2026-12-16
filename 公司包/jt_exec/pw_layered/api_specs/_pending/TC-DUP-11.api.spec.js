// TC-DUP-11.api.spec.js — 仓内-R1 PASS 沉淀（API 通道·接口层补验）
// 源用例：财务需求2026_云仓_仓内作业价格_11.30_测试用例_v1.md · TC-DUP-11
// 证据：{"api": "quoteOperateSort addOrUpdate", "probe": "7维+区间同、明细完全不同（2段其他数值）", "result": "rejected「存在重复的报价【CSF097458】」"}
// 沉淀状态：草稿（未实跑）——R1 判定依据为网关直连 addOrUpdate/audit/delete/getPageList 实测
module.exports = {
  id: 'TC-DUP-11',
  title: "保存被拦截，页面出现提示信息；列表未新增报价，仍仅报价 E 一条（明细/段值不同不豁免判重）",
  tenant: '智冷仓链',
  taskId: 'TC-DUP-11',
  lineage: { 源UI用例: 'TC-DUP-11', 菜单: '仓链云仓-仓内作业价格', 租户: '智冷仓链' },
  evidence: {"api": "quoteOperateSort addOrUpdate", "probe": "7维+区间同、明细完全不同（2段其他数值）", "result": "rejected「存在重复的报价【CSF097458】」"},
};
