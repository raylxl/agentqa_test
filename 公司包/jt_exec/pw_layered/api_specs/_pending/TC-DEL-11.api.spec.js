// TC-DEL-11.api.spec.js — 仓内-R1 PASS 沉淀（API 通道·接口层补验）
// 源用例：财务需求2026_云仓_仓内作业价格_11.30_测试用例_v1.md · TC-DEL-11
// 证据：接口层 quoteOperateSort：新建 id=97506（2026-12-01~2027-12-31 生效中）→ audit(auditStatus=1) 通过 → delete(deleteIds=[97506]) → 被拦「选中的报价不允许删除」（code 非 200）→ getDetail 仍在、audi
// 沉淀状态：草稿（未实跑）——R1 判定依据为网关直连 addOrUpdate/audit/delete/getPageList 实测
module.exports = {
  id: 'TC-DEL-11',
  title: "审核通过生效中记录→再勾选删除",
  tenant: '智冷仓链',
  taskId: 'TC-DEL-11',
  lineage: { 源UI用例: 'TC-DEL-11', 菜单: '仓链云仓-仓内作业价格', 租户: '智冷仓链' },
  evidence: "接口层 quoteOperateSort：新建 id=97506（2026-12-01~2027-12-31 生效中）→ audit(auditStatus=1) 通过 → delete(deleteIds=[97506]) → 被拦「选中的报价不允许删除」（code 非 200）→ getDetail 仍在、audi",
};
