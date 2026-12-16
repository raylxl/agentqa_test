// TC-QRY-02.api.spec.js — 仓内-R1 PASS 沉淀（API 通道·接口层补验）
// 源用例：财务需求2026_云仓_仓内作业价格_11.30_测试用例_v1.md · TC-QRY-02
// 证据：{"api": "getPageList 五模块", "probe": "costCode/costName 枚举", "result": "五模块枚举与预期逐项一致"}
// 沉淀状态：草稿（未实跑）——R1 判定依据为网关直连 addOrUpdate/audit/delete/getPageList 实测
module.exports = {
  id: 'TC-QRY-02',
  title: "「操作/分拣」= 操作费、分拣费；「装卸/出入库」= 装车费、卸车费、入库费、出库费；「存储费」= 存储费；「包装服务费",
  tenant: '智冷仓链',
  taskId: 'TC-QRY-02',
  lineage: { 源UI用例: 'TC-QRY-02', 菜单: '仓链云仓-仓内作业价格', 租户: '智冷仓链' },
  evidence: {"api": "getPageList 五模块", "probe": "costCode/costName 枚举", "result": "五模块枚举与预期逐项一致"},
};
