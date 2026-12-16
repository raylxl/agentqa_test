// TC-DEL-09.api.spec.js — 仓内-R1 PASS 沉淀（API 通道·接口层补验）
// 源用例：财务需求2026_云仓_仓内作业价格_11.30_测试用例_v1.md · TC-DEL-09
// 证据：接口层 quoteOperateSort：新建 id=97504（2027-09 窗）→ delete → code=200「操作成功」；以完全相同 7 维+同区间重新 addOrUpdate → code=200 创建 id=97505（已清理）→ 无判重拦截，auditStatus=0。
// 沉淀状态：草稿（未实跑）——R1 判定依据为网关直连 addOrUpdate/audit/delete/getPageList 实测
module.exports = {
  id: 'TC-DEL-09',
  title: "删未审核记录→重新建同值报价→查列表",
  tenant: '智冷仓链',
  taskId: 'TC-DEL-09',
  lineage: { 源UI用例: 'TC-DEL-09', 菜单: '仓链云仓-仓内作业价格', 租户: '智冷仓链' },
  evidence: "接口层 quoteOperateSort：新建 id=97504（2027-09 窗）→ delete → code=200「操作成功」；以完全相同 7 维+同区间重新 addOrUpdate → code=200 创建 id=97505（已清理）→ 无判重拦截，auditStatus=0。",
};
