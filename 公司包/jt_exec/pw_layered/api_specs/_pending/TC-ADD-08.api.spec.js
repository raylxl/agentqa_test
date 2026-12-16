// TC-ADD-08.api.spec.js — 仓内-R1 PASS 沉淀（API 通道·接口层补验）
// 源用例：财务需求2026_云仓_仓内作业价格_11.30_测试用例_v1.md · TC-ADD-08
// 证据：{"api": "quoteOperateSort addOrUpdate", "probe": "customerCode/businessWhCode/operateWhCode/specialAttribute 全留空", "result": "code=200 创建成功", "created_id": 97480, "cleaned": true}
// 沉淀状态：草稿（未实跑）——R1 判定依据为网关直连 addOrUpdate/audit/delete/getPageList 实测
module.exports = {
  id: 'TC-ADD-08',
  title: "1. 客户、业务仓、操作仓、特殊属性 留空时不触发必填拦截<br>2. 保存成功，有保存成功提示信息<br>3. 操作/",
  tenant: '智冷仓链',
  taskId: 'TC-ADD-08',
  lineage: { 源UI用例: 'TC-ADD-08', 菜单: '仓链云仓-仓内作业价格', 租户: '智冷仓链' },
  evidence: {"api": "quoteOperateSort addOrUpdate", "probe": "customerCode/businessWhCode/operateWhCode/specialAttribute 全留空", "result": "code=200 创建成功", "created_id": 97480, "cleaned": true},
};
