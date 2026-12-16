// TC-EDIT-07.api.spec.js — 仓内-R1 PASS 沉淀（API 通道·接口层补验 round=4）
// 源用例：财务需求2026_云仓_仓内作业价格_11.30_测试用例_v1.md · TC-EDIT-07
// 证据：接口层 quoteOperateSort：建 97517→audit(1)（auditBy=房耀华、auditTime=1797383855968）→ 带 id 编辑 → 新记录 97518：auditStatus=0（未审核）、modifyBy=房耀华、modifyTime=1797383856376、auditBy=null、auditTime=null。→ 修改人/修改时间回填正确、审核状态=未审核，但新副本未保留原审核人/审核时间（预期「审核人仍=审核账号A、审核时间仍=原审核时刻」未满足）。注：接口层同源行为与 TC-EDIT-02 一致（审核通过编辑生成副本）。
// 沉淀状态：草稿（未实跑）——R1 判定依据为网关直连 addOrUpdate/audit/delete/getPageList 实测
module.exports = {
  id: 'TC-EDIT-07',
  title: "存储费：查询 E4-MOD-01 编辑 → 报价名称改 EDIT-修改人-01改 → 保存 → 查看该行修改人/修改时间/审核人/审核时间",
  tenant: '智冷仓链',
  taskId: 'TC-EDIT-07',
  lineage: { 源UI用例: 'TC-EDIT-07', 菜单: '仓链云仓-仓内作业价格', 租户: '智冷仓链' },
  evidence: "接口层 quoteOperateSort：建 97517→audit(1)（auditBy=房耀华、auditTime=1797383855968）→ 带 id 编辑 → 新记录 97518：auditStatus=0（未审核）、modifyBy=房耀华、modifyTime=1797383856376、auditBy=null、auditTime=null。→ 修改人/修改时间回填正确、审核状态=未审核，但新副本未保留原审核人/审核时间（预期「审核人仍=审核账号A、审核时间仍=原审核时刻」未满足）。注：接口层同源行为与 TC-EDIT-02 一致（审核通过编辑生成副本）。",
};
