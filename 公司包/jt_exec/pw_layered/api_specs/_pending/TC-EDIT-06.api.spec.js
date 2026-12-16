// TC-EDIT-06.api.spec.js — 仓内-R1 PASS 沉淀（API 通道·接口层补验 round=4）
// 源用例：财务需求2026_云仓_仓内作业价格_11.30_测试用例_v1.md · TC-EDIT-06
// 证据：接口层 quoteOperateSort：建 A（2061-03-01~2061-03-15）与 B（2061-03-20~2061-03-31）→ 编辑 A 失效日期改为 2061-03-20（与 B 起日端点相接）→ 拦截「存在重复的报价【CSF097523】」；getDetail 确认 A 仍 2061-03-01~2061-03-15、auditStatus 未变。与预期「区间相接被拦、字段未变更」一致（A/B 已删，delete 200）。
// 沉淀状态：草稿（未实跑）——R1 判定依据为网关直连 addOrUpdate/audit/delete/getPageList 实测
module.exports = {
  id: 'TC-EDIT-06',
  title: "拦截费/操作：查询 E4-DUP-A 编辑 → 失效日期改 2027-04-20（与报价B起始日相接）→ 保存 → 重新查询",
  tenant: '智冷仓链',
  taskId: 'TC-EDIT-06',
  lineage: { 源UI用例: 'TC-EDIT-06', 菜单: '仓链云仓-仓内作业价格', 租户: '智冷仓链' },
  evidence: "接口层 quoteOperateSort：建 A（2061-03-01~2061-03-15）与 B（2061-03-20~2061-03-31）→ 编辑 A 失效日期改为 2061-03-20（与 B 起日端点相接）→ 拦截「存在重复的报价【CSF097523】」；getDetail 确认 A 仍 2061-03-01~2061-03-15、auditStatus 未变。与预期「区间相接被拦、字段未变更」一致（A/B 已删，delete 200）。",
};
