// TC-ADD-13.api.spec.js — 仓内-R1 PASS 沉淀（API 通道·接口层补验）
// 源用例：财务需求2026_云仓_仓内作业价格_11.30_测试用例_v1.md · TC-ADD-13
// 证据：{"api": "quoteOperateSort addOrUpdate", "probe": "customerCode 空 + businessWhCode=L230302", "result": "code=200 创建成功、无归属校验拦截", "created_id": 97482, "cleaned": true}
// 沉淀状态：草稿（未实跑）——R1 判定依据为网关直连 addOrUpdate/audit/delete/getPageList 实测
module.exports = {
  id: 'TC-ADD-13',
  title: "1. 客户为空时业务仓不触发归属校验，未出现拦截提示<br>2. 保存成功，有保存成功提示信息<br>3. 操作/分拣 ",
  tenant: '智冷仓链',
  taskId: 'TC-ADD-13',
  lineage: { 源UI用例: 'TC-ADD-13', 菜单: '仓链云仓-仓内作业价格', 租户: '智冷仓链' },
  evidence: {"api": "quoteOperateSort addOrUpdate", "probe": "customerCode 空 + businessWhCode=L230302", "result": "code=200 创建成功、无归属校验拦截", "created_id": 97482, "cleaned": true},
};
