// TC-AUD-03.api.spec.js — 仓内-R1 PASS 沉淀（API 通道·接口层补验）
// 源用例：财务需求2026_云仓_仓内作业价格_11.30_测试用例_v1.md · TC-AUD-03
// 证据：接口层 quoteOperateSort：新建 id=97503 → audit(auditStatus=2) → code=200「操作成功」→ getDetail：auditStatus=2（审核驳回）、auditBy=房耀华、auditTime=1797382859370（非空）、modifyBy=null、mo
// 沉淀状态：草稿（未实跑）——R1 判定依据为网关直连 addOrUpdate/audit/delete/getPageList 实测
module.exports = {
  id: 'TC-AUD-03',
  title: "未审核记录点审核驳回→查看审核状态/审核人/审核时间/修改人/修改时间",
  tenant: '智冷仓链',
  taskId: 'TC-AUD-03',
  lineage: { 源UI用例: 'TC-AUD-03', 菜单: '仓链云仓-仓内作业价格', 租户: '智冷仓链' },
  evidence: "接口层 quoteOperateSort：新建 id=97503 → audit(auditStatus=2) → code=200「操作成功」→ getDetail：auditStatus=2（审核驳回）、auditBy=房耀华、auditTime=1797382859370（非空）、modifyBy=null、mo",
};
