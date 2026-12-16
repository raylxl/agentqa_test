// TC-ADD-12.api.spec.js — 仓内-R1 PASS 沉淀（API 通道·接口层补验）
// 源用例：财务需求2026_云仓_仓内作业价格_11.30_测试用例_v1.md · TC-ADD-12
// 证据：{"api": "quoteOperateSort addOrUpdate", "probe": "有客户无业务仓 / 客户业务仓不符", "result": "「选择客户后业务仓不能为空」/「客户合作仓与所选业务仓不一致」均拦截"}
// 沉淀状态：草稿（未实跑）——R1 判定依据为网关直连 addOrUpdate/audit/delete/getPageList 实测
module.exports = {
  id: 'TC-ADD-12',
  title: "1. 第 1 步：业务仓为空时保存被拦截，有提示信息<br>2. 第 2 步：业务仓=杭州二号仓 与客户归属仓不符，保存",
  tenant: '智冷仓链',
  taskId: 'TC-ADD-12',
  lineage: { 源UI用例: 'TC-ADD-12', 菜单: '仓链云仓-仓内作业价格', 租户: '智冷仓链' },
  evidence: {"api": "quoteOperateSort addOrUpdate", "probe": "有客户无业务仓 / 客户业务仓不符", "result": "「选择客户后业务仓不能为空」/「客户合作仓与所选业务仓不一致」均拦截"},
};
