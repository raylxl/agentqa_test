// TC-QRY-03.api.spec.js — 仓内-R1 PASS 沉淀（API 通道·接口层补验）
// 源用例：财务需求2026_云仓_仓内作业价格_11.30_测试用例_v1.md · TC-QRY-03
// 证据：{"api": "quoteStorage getPageList", "probe": "warmLayer=LD/LC", "result": "LD total=586 bad=0；LC total=37 bad=0；五温层均存在", "operateSort": "warmLayer 全 None，参数不生效"}
// 沉淀状态：草稿（未实跑）——R1 判定依据为网关直连 addOrUpdate/audit/delete/getPageList 实测
module.exports = {
  id: 'TC-QRY-03',
  title: "存储费页签查询区存在「温层」查询项，下拉枚举=冷冻、冷藏、常温、保鲜、其他；选择「冷冻」查询后仅返回温层=冷冻的报价；「",
  tenant: '智冷仓链',
  taskId: 'TC-QRY-03',
  lineage: { 源UI用例: 'TC-QRY-03', 菜单: '仓链云仓-仓内作业价格', 租户: '智冷仓链' },
  evidence: {"api": "quoteStorage getPageList", "probe": "warmLayer=LD/LC", "result": "LD total=586 bad=0；LC total=37 bad=0；五温层均存在", "operateSort": "warmLayer 全 None，参数不生效"},
};
