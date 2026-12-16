// TC-ADD-07.api.spec.js — 仓内-R1 PASS 沉淀（API 通道·接口层补验）
// 源用例：财务需求2026_云仓_仓内作业价格_11.30_测试用例_v1.md · TC-ADD-07
// 证据：{"api": "quoteOperateSort", "endpoint": "addOrUpdate", "probe": "逐字段留空 8 项", "result": "8/8 rejected", "messages": ["quoteName不能为空", "costCode不能为空", "settFlow不能为空", "orderType不能为空", "billingDimension不
// 沉淀状态：草稿（未实跑）——R1 判定依据为网关直连 addOrUpdate/audit/delete/getPageList 实测
module.exports = {
  id: 'TC-ADD-07',
  title: "1. 第 1 步保存成功<br>2. 第 2~8 步每次保存均被拦截，有提示信息，弹窗不关闭<br>3. 操作/分拣 页",
  tenant: '智冷仓链',
  taskId: 'TC-ADD-07',
  lineage: { 源UI用例: 'TC-ADD-07', 菜单: '仓链云仓-仓内作业价格', 租户: '智冷仓链' },
  evidence: {"api": "quoteOperateSort", "endpoint": "addOrUpdate", "probe": "逐字段留空 8 项", "result": "8/8 rejected", "messages": ["quoteName不能为空", "costCode不能为空", "settFlow不能为空", "orderType不能为空", "billingDimension不能为空", "startDate不能为空", "endDate不能为空"]},
};
