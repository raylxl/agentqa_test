// TC-DUP-09.api.spec.js — 仓内-R1 PASS 沉淀（API 通道·接口层补验）
// 源用例：财务需求2026_云仓_仓内作业价格_11.30_测试用例_v1.md · TC-DUP-09
// 证据：{"api": "quoteOperateSort addOrUpdate", "probe": "7维同、区间起日=原止日+1天", "result": "code=200 创建成功", "created_id": 97463, "cleaned": true}
// 沉淀状态：草稿（未实跑）——R1 判定依据为网关直连 addOrUpdate/audit/delete/getPageList 实测
module.exports = {
  id: 'TC-DUP-09',
  title: "保存成功无判重提示；列表出现 2 条报价：报价 D 与新增的 TESTD3-不相接-01",
  tenant: '智冷仓链',
  taskId: 'TC-DUP-09',
  lineage: { 源UI用例: 'TC-DUP-09', 菜单: '仓链云仓-仓内作业价格', 租户: '智冷仓链' },
  evidence: {"api": "quoteOperateSort addOrUpdate", "probe": "7维同、区间起日=原止日+1天", "result": "code=200 创建成功", "created_id": 97463, "cleaned": true},
};
