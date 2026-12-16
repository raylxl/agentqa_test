// TC-EDIT-02.api.spec.js — 仓内-R1 PASS 沉淀（API 通道·接口层补验）
// 源用例：财务需求2026_云仓_仓内作业价格_11.30_测试用例_v1.md · TC-EDIT-02
// 证据：与接口层已落账 TC-EDIT-02（FAIL）同源复核：接口层 addOrUpdate(id=已审核)= 新 id 副本、原记录不变；本条为 R1 首判后按已拍板 Q15「编辑已审核记录=直接改原记录不生成副本」口径重判 → 维持 FAIL。
// 沉淀状态：草稿（未实跑）——R1 判定依据为网关直连 addOrUpdate/audit/delete/getPageList 实测
module.exports = {
  id: 'TC-EDIT-02',
  title: "已审核通过报价点编辑→改报价名称→保存",
  tenant: '智冷仓链',
  taskId: 'TC-EDIT-02',
  lineage: { 源UI用例: 'TC-EDIT-02', 菜单: '仓链云仓-仓内作业价格', 租户: '智冷仓链' },
  evidence: "与接口层已落账 TC-EDIT-02（FAIL）同源复核：接口层 addOrUpdate(id=已审核)= 新 id 副本、原记录不变；本条为 R1 首判后按已拍板 Q15「编辑已审核记录=直接改原记录不生成副本」口径重判 → 维持 FAIL。",
};
