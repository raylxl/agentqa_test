// TC-AUD-06.api.spec.js — 仓内-R1 PASS 沉淀（API 通道·接口层补验）
// 源用例：财务需求2026_云仓_仓内作业价格_11.30_测试用例_v1.md · TC-AUD-06
// 证据：{"api": "quoteOperateSort audit", "probe": "批量 auditIds 两行", "result": "两行均 auditStatus=1、auditBy=房耀华、auditTime 非空、modifyBy=null", "created_ids": [97474, 97475], "cleaned": true}
// 沉淀状态：草稿（未实跑）——R1 判定依据为网关直连 addOrUpdate/audit/delete/getPageList 实测
module.exports = {
  id: 'TC-AUD-06',
  title: "1. 操作后出现成功提示信息；<br>2. AUD-06A、AUD-06B 两行「审核状态」均由「未审核」变为「审核通过",
  tenant: '智冷仓链',
  taskId: 'TC-AUD-06',
  lineage: { 源UI用例: 'TC-AUD-06', 菜单: '仓链云仓-仓内作业价格', 租户: '智冷仓链' },
  evidence: {"api": "quoteOperateSort audit", "probe": "批量 auditIds 两行", "result": "两行均 auditStatus=1、auditBy=房耀华、auditTime 非空、modifyBy=null", "created_ids": [97474, 97475], "cleaned": true},
};
