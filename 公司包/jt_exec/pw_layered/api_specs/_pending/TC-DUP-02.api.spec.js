// TC-DUP-02.api.spec.js — 仓内-R1 PASS 沉淀（API 通道·接口层补验 round=4）
// 源用例：财务需求2026_云仓_仓内作业价格_11.30_测试用例_v1.md · TC-DUP-02
// 证据：接口层 quoteLoadUnload：建基准 R4-DUP02-01（costCode=CP00001入库费、settFlow=360、orderType=1、billingDimension=WEIGHT、业务仓L230302/操作仓L230304、区间2061-10-01~2061-10-31）→ id=93043 成功；同 7 维同区间再建 R4-DUP02-02 → 拦截「存在重复的报价【CIO093043】」、未新增。与预期「保存被拦截、未新增重复报价」一致（基准已删，delete 200）。
// 沉淀状态：草稿（未实跑）——R1 判定依据为网关直连 addOrUpdate/audit/delete/getPageList 实测
module.exports = {
  id: 'TC-DUP-02',
  title: "装卸/出入库页签：按报价Y的7维逐项同值新建报价名称TESTD3-装车-01，1段重量明细，保存",
  tenant: '智冷仓链',
  taskId: 'TC-DUP-02',
  lineage: { 源UI用例: 'TC-DUP-02', 菜单: '仓链云仓-仓内作业价格', 租户: '智冷仓链' },
  evidence: "接口层 quoteLoadUnload：建基准 R4-DUP02-01（costCode=CP00001入库费、settFlow=360、orderType=1、billingDimension=WEIGHT、业务仓L230302/操作仓L230304、区间2061-10-01~2061-10-31）→ id=93043 成功；同 7 维同区间再建 R4-DUP02-02 → 拦截「存在重复的报价【CIO093043】」、未新增。与预期「保存被拦截、未新增重复报价」一致（基准已删，delete 200）。",
};
