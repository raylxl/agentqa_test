// TC-IMP-11.api.spec.js — 仓内-R1 PASS 沉淀（API 通道·接口层补验）
// 源用例：财务需求2026_云仓_仓内作业价格_11.30_测试用例_v1.md · TC-IMP-11
// 证据：接口层 quoteOperateSort：新建 id=97507 → getDetail 初始 auditStatus=0、auditBy=null、auditTime=null → audit(auditStatus=1) → code=200「操作成功」→ getDetail：auditStatus=1、audit
// 沉淀状态：草稿（未实跑）——R1 判定依据为网关直连 addOrUpdate/audit/delete/getPageList 实测
module.exports = {
  id: 'TC-IMP-11',
  title: "新增（模拟导入落库）→审核通过→查看审核状态/审核人/审核时间",
  tenant: '智冷仓链',
  taskId: 'TC-IMP-11',
  lineage: { 源UI用例: 'TC-IMP-11', 菜单: '仓链云仓-仓内作业价格', 租户: '智冷仓链' },
  evidence: "接口层 quoteOperateSort：新建 id=97507 → getDetail 初始 auditStatus=0、auditBy=null、auditTime=null → audit(auditStatus=1) → code=200「操作成功」→ getDetail：auditStatus=1、audit",
};
