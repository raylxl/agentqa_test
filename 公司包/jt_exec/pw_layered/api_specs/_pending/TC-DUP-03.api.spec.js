// TC-DUP-03.api.spec.js — 仓内-R1 PASS 沉淀（API 通道·接口层补验 round=4）
// 源用例：财务需求2026_云仓_仓内作业价格_11.30_测试用例_v1.md · TC-DUP-03
// 证据：接口层 quoteIntercept：建基准 R4-DUP03-01（costCode=W150订单拦截费、settFlow=360、orderType=3、业务仓L230302/操作仓L230304、specialAttributes=1贴单即发、区间2061-11-01~2061-11-30）→ id=93044 成功；同7维同区间再建 R4-DUP03-02 → 拦截「存在重复的报价【OIF093044】」。与预期一致（基准已删，delete 200）。
// 沉淀状态：草稿（未实跑）——R1 判定依据为网关直连 addOrUpdate/audit/delete/getPageList 实测
module.exports = {
  id: 'TC-DUP-03',
  title: "拦截费页签：按报价Z的7维逐项同值（特殊属性选贴单即发）新建 TESTD3-拦截-01，1段重量明细，保存",
  tenant: '智冷仓链',
  taskId: 'TC-DUP-03',
  lineage: { 源UI用例: 'TC-DUP-03', 菜单: '仓链云仓-仓内作业价格', 租户: '智冷仓链' },
  evidence: "接口层 quoteIntercept：建基准 R4-DUP03-01（costCode=W150订单拦截费、settFlow=360、orderType=3、业务仓L230302/操作仓L230304、specialAttributes=1贴单即发、区间2061-11-01~2061-11-30）→ id=93044 成功；同7维同区间再建 R4-DUP03-02 → 拦截「存在重复的报价【OIF093044】」。与预期一致（基准已删，delete 200）。",
};
