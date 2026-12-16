// TC-SEG-09.api.spec.js — 仓内-R1 PASS 沉淀（API 通道·接口层补验）
// 源用例：财务需求2026_云仓_仓内作业价格_11.30_测试用例_v1.md · TC-SEG-09
// 证据：{"api": "quoteOperateSort", "endpoint": "addOrUpdate", "probe": "minPrice=10,maxPrice=10", "result": "code=200 创建成功", "created_id": 97444, "expected": "保存成功", "cleaned": true}
// 沉淀状态：草稿（未实跑）——R1 判定依据为网关直连 addOrUpdate/audit/delete/getPageList 实测
module.exports = {
  id: 'TC-SEG-09',
  title: "保存成功，提示有提示信息，列表新增 1 条报价；详情明细第 1 段最低收费、最高收费均显示 10",
  tenant: '智冷仓链',
  taskId: 'TC-SEG-09',
  lineage: { 源UI用例: 'TC-SEG-09', 菜单: '仓链云仓-仓内作业价格', 租户: '智冷仓链' },
  evidence: {"api": "quoteOperateSort", "endpoint": "addOrUpdate", "probe": "minPrice=10,maxPrice=10", "result": "code=200 创建成功", "created_id": 97444, "expected": "保存成功", "cleaned": true},
};
