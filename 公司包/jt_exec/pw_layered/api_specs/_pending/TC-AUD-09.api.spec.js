// TC-AUD-09.api.spec.js — 仓内-R1 PASS 沉淀（API 通道·接口层补验 round=4）
// 源用例：财务需求2026_云仓_仓内作业价格_11.30_测试用例_v1.md · TC-AUD-09
// 证据：接口层 quoteOperateSort：建 97513→audit(2) 驳回 → getDetail：auditStatus=2（审核驳回）、auditBy=房耀华、auditTime=1797383811670（非空）、modifyBy=null、modifyTime=null，startDate 未变（未改生效区间）→ 与「审核驳回、审核人/时间非空、修改人空、驳回不改变生效区间」一致。另：驳回后编辑 → 97513 就地改回 auditStatus=0（2→0）、modifyBy=房耀华（与 TC-EDIT-04 同源）。
// 沉淀状态：草稿（未实跑）——R1 判定依据为网关直连 addOrUpdate/audit/delete/getPageList 实测
module.exports = {
  id: 'TC-AUD-09',
  title: "存储费：查 AUD-09 读生效状态/审核状态/审核人/审核时间/修改人/修改时间 → 刷新复核",
  tenant: '智冷仓链',
  taskId: 'TC-AUD-09',
  lineage: { 源UI用例: 'TC-AUD-09', 菜单: '仓链云仓-仓内作业价格', 租户: '智冷仓链' },
  evidence: "接口层 quoteOperateSort：建 97513→audit(2) 驳回 → getDetail：auditStatus=2（审核驳回）、auditBy=房耀华、auditTime=1797383811670（非空）、modifyBy=null、modifyTime=null，startDate 未变（未改生效区间）→ 与「审核驳回、审核人/时间非空、修改人空、驳回不改变生效区间」一致。另：驳回后编辑 → 97513 就地改回 auditStatus=0（2→0）、modifyBy=房耀华（与 TC-EDIT-04 同源）。",
};
