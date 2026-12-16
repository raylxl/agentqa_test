// TC-AUD-08.api.spec.js — 仓内-R1 PASS 沉淀（API 通道·接口层补验）
// 源用例：财务需求2026_云仓_仓内作业价格_11.30_测试用例_v1.md · TC-AUD-08
// 证据：{"api": "getDetail auditStatus/dateRange", "probe": "三态字段取值", "result": "auditStatus 0/1/2 三态值与预期一致；审核不改区间"}
// 沉淀状态：草稿（未实跑）——R1 判定依据为网关直连 addOrUpdate/audit/delete/getPageList 实测
module.exports = {
  id: 'TC-AUD-08',
  title: "1. 步骤 1：AUD-08A 生效状态「未生效」、AUD-08B「生效中」、AUD-08C「已失效」，三行审核状态均为",
  tenant: '智冷仓链',
  taskId: 'TC-AUD-08',
  lineage: { 源UI用例: 'TC-AUD-08', 菜单: '仓链云仓-仓内作业价格', 租户: '智冷仓链' },
  evidence: {"api": "getDetail auditStatus/dateRange", "probe": "三态字段取值", "result": "auditStatus 0/1/2 三态值与预期一致；审核不改区间"},
};
