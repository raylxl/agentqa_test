// TC-ADD-14.api.spec.js — 仓内-R1 PASS 沉淀（API 通道·接口层补验）
// 源用例：财务需求2026_云仓_仓内作业价格_11.30_测试用例_v1.md · TC-ADD-14
// 证据：{"api": "quoteOperateSort addOrUpdate", "probe": "endDate<startDate / endDate==startDate", "result": "小于:拦截「生效日期不能晚于失效日期」；等于:code=200 创建成功", "created_id": 97481, "cleaned": true}
// 沉淀状态：草稿（未实跑）——R1 判定依据为网关直连 addOrUpdate/audit/delete/getPageList 实测
module.exports = {
  id: 'TC-ADD-14',
  title: "1. 新增弹窗生效日期默认=T+1（次日），可手工修改<br>2. 第 2 步：失效日期早于生效日期，保存被拦截，有提示",
  tenant: '智冷仓链',
  taskId: 'TC-ADD-14',
  lineage: { 源UI用例: 'TC-ADD-14', 菜单: '仓链云仓-仓内作业价格', 租户: '智冷仓链' },
  evidence: {"api": "quoteOperateSort addOrUpdate", "probe": "endDate<startDate / endDate==startDate", "result": "小于:拦截「生效日期不能晚于失效日期」；等于:code=200 创建成功", "created_id": 97481, "cleaned": true},
};
