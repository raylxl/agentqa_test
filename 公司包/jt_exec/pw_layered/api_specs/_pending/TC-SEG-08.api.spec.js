// TC-SEG-08.api.spec.js — 仓内-R1 PASS 沉淀（API 通道·接口层补验）
// 源用例：财务需求2026_云仓_仓内作业价格_11.30_测试用例_v1.md · TC-SEG-08
// 证据：{"api": "quoteOperateSort", "endpoint": "addOrUpdate", "probe": "minPrice=10,maxPrice=9.99", "result": "rejected", "message": "最高收费需大于等于最低收费"}
// 沉淀状态：草稿（未实跑）——R1 判定依据为网关直连 addOrUpdate/audit/delete/getPageList 实测
module.exports = {
  id: 'TC-SEG-08',
  title: "第 3 步与第 4 步均提示有提示信息，保存被拦截；第 5 步查询无该报价",
  tenant: '智冷仓链',
  taskId: 'TC-SEG-08',
  lineage: { 源UI用例: 'TC-SEG-08', 菜单: '仓链云仓-仓内作业价格', 租户: '智冷仓链' },
  evidence: {"api": "quoteOperateSort", "endpoint": "addOrUpdate", "probe": "minPrice=10,maxPrice=9.99", "result": "rejected", "message": "最高收费需大于等于最低收费"},
};
