// TC-QRY-06.api.spec.js — 仓内-R1 PASS 沉淀（API 通道·接口层补验 round=4）
// 源用例：财务需求2026_云仓_仓内作业价格_11.30_测试用例_v1.md · TC-QRY-06
// 证据：接口层 quoteOperateSort getPageList 受控对照：查询窗 2061-12-15~2061-12-31 查 B（2061-12-01~2061-12-14，止日早于查询起日）→ total=1 仅命中 A、B 不命中（即为空时不展示）。→ 不相接不命中成立，与预期一致（A/B 已删）。
// 沉淀状态：草稿（未实跑）——R1 判定依据为网关直连 addOrUpdate/audit/delete/getPageList 实测
module.exports = {
  id: 'TC-QRY-06',
  title: "操作/分拣：查询区生效区间 2026-11-01~2026-12-31 → 查询",
  tenant: '智冷仓链',
  taskId: 'TC-QRY-06',
  lineage: { 源UI用例: 'TC-QRY-06', 菜单: '仓链云仓-仓内作业价格', 租户: '智冷仓链' },
  evidence: "接口层 quoteOperateSort getPageList 受控对照：查询窗 2061-12-15~2061-12-31 查 B（2061-12-01~2061-12-14，止日早于查询起日）→ total=1 仅命中 A、B 不命中（即为空时不展示）。→ 不相接不命中成立，与预期一致（A/B 已删）。",
};
