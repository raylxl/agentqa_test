// TC-AUD-07.api.spec.js — 仓内-R1 PASS 沉淀（API 通道·接口层补验 round=4）
// 源用例：财务需求2026_云仓_仓内作业价格_11.30_测试用例_v1.md · TC-AUD-07
// 证据：接口层 quoteOperateSort 三态数据核对：A（97514，未审核 auditStatus=0）auditBy=null/auditTime=null/modifyBy=null/modifyTime=null；B（97515，auditStatus=1）auditBy=房耀华/auditTime=1797383817669、modifyBy=null/modifyTime=null；C（97516，auditStatus=2）auditBy=房耀华/auditTime=1797383817884、modifyBy=null/modifyTime=null。→ 「仅审核通过/驳回两行审核人+时间非空、未审核行空、三行修改人/时间均空」全部成立；getDetail 复读一致（三态仅界面展示形态差异，接口字段一致）。注：三行已删（delete 200）。
// 沉淀状态：草稿（未实跑）——R1 判定依据为网关直连 addOrUpdate/audit/delete/getPageList 实测
module.exports = {
  id: 'TC-AUD-07',
  title: "包装服务费：客户TESTU5A、2027-05-01~2027-05-31 查 AUD-07A/B/C 三行 → 读审核状态/审核人/审核时间/修改人/修改时间 → 刷新复核",
  tenant: '智冷仓链',
  taskId: 'TC-AUD-07',
  lineage: { 源UI用例: 'TC-AUD-07', 菜单: '仓链云仓-仓内作业价格', 租户: '智冷仓链' },
  evidence: "接口层 quoteOperateSort 三态数据核对：A（97514，未审核 auditStatus=0）auditBy=null/auditTime=null/modifyBy=null/modifyTime=null；B（97515，auditStatus=1）auditBy=房耀华/auditTime=1797383817669、modifyBy=null/modifyTime=null；C（97516，auditStatus=2）auditBy=房耀华/auditTime=1797383817884、modifyBy=null/modifyTime=null。→ 「仅审核通过/驳回两行审核人+时间非空、未审核行空、三行修改人/时间均空」全部成立；getDetail 复读一致（三态仅界面展示形态差异，接口字段一致）。注：三行已删（delete 200）。",
};
