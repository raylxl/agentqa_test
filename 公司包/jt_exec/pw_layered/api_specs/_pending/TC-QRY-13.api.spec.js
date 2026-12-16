// TC-QRY-13.api.spec.js — 仓内-R1 PASS 沉淀（API 通道·接口层补验）
// 源用例：财务需求2026_云仓_仓内作业价格_11.30_测试用例_v1.md · TC-QRY-13
// 证据：接口层 quoteOperateSort getPageList quoteCode=NOPE-1200000 → code=200、total=0、items=[] → 与预期「无命中、空结果」一致（服务端返回空集）。
// 沉淀状态：草稿（未实跑）——R1 判定依据为网关直连 addOrUpdate/audit/delete/getPageList 实测
module.exports = {
  id: 'TC-QRY-13',
  title: "按不存在的报价编码查询非空页签",
  tenant: '智冷仓链',
  taskId: 'TC-QRY-13',
  lineage: { 源UI用例: 'TC-QRY-13', 菜单: '仓链云仓-仓内作业价格', 租户: '智冷仓链' },
  evidence: "接口层 quoteOperateSort getPageList quoteCode=NOPE-1200000 → code=200、total=0、items=[] → 与预期「无命中、空结果」一致（服务端返回空集）。",
};
