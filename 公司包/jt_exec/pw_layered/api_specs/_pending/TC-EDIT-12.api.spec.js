// TC-EDIT-12.api.spec.js — 仓内-R1 PASS 沉淀（API 通道·接口层补验 round=4）
// 源用例：财务需求2026_云仓_仓内作业价格_11.30_测试用例_v1.md · TC-EDIT-12
// 证据：接口层 quoteOperateSort：建 K1（customerCode 空/业务仓L230302，2061-02-01~2061-02-28）与 K2（业务仓L230303，同区间）→ 编辑 K1 把业务仓改 L230303（与 K2 同7维同区间）→ 拦截「存在重复的报价【CSF097521】」；getDetail 确认 K1 全部字段未变、auditStatus 仍=0。与预期一致（K1/K2 已删，delete 200）。
// 沉淀状态：草稿（未实跑）——R1 判定依据为网关直连 addOrUpdate/audit/delete/getPageList 实测
module.exports = {
  id: 'TC-EDIT-12',
  title: "操作/分拣：查询 E4-K1 编辑 → 客户由 TESTE4A 改 TESTE4B（业务仓相应改），保存 → 刷新看 E4-K1/E4-K2",
  tenant: '智冷仓链',
  taskId: 'TC-EDIT-12',
  lineage: { 源UI用例: 'TC-EDIT-12', 菜单: '仓链云仓-仓内作业价格', 租户: '智冷仓链' },
  evidence: "接口层 quoteOperateSort：建 K1（customerCode 空/业务仓L230302，2061-02-01~2061-02-28）与 K2（业务仓L230303，同区间）→ 编辑 K1 把业务仓改 L230303（与 K2 同7维同区间）→ 拦截「存在重复的报价【CSF097521】」；getDetail 确认 K1 全部字段未变、auditStatus 仍=0。与预期一致（K1/K2 已删，delete 200）。",
};
