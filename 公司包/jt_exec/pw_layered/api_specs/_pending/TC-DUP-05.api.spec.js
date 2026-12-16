// TC-DUP-05.api.spec.js — 仓内-R1 PASS 沉淀（API 通道·接口层补验 round=4）
// 源用例：财务需求2026_云仓_仓内作业价格_11.30_测试用例_v1.md · TC-DUP-05
// 证据：接口层 quotePackaging：建基准 R4-DUP05-01（costCode=W100包装服务费、settFlow=360、detailModel=MATERIAL、包材明细 materialCode=LMN230524001 哈哈包材 单价1.3、区间2061-12-01~2061-12-31）→ id=791 成功；同7维同区间再建 R4-DUP05-02 → 拦截「存在重复的报价【PSF000791】」。与预期一致（基准已删，delete 200）。
// 沉淀状态：草稿（未实跑）——R1 判定依据为网关直连 addOrUpdate/audit/delete/getPageList 实测
module.exports = {
  id: 'TC-DUP-05',
  title: "包装服务费页签：费用名称包装服务费、settFlow=360、客户空、业务仓杭州一号仓、操作仓杭州一号仓，同区间再建 TESTD3-包装-01，1行包材耗材明细",
  tenant: '智冷仓链',
  taskId: 'TC-DUP-05',
  lineage: { 源UI用例: 'TC-DUP-05', 菜单: '仓链云仓-仓内作业价格', 租户: '智冷仓链' },
  evidence: "接口层 quotePackaging：建基准 R4-DUP05-01（costCode=W100包装服务费、settFlow=360、detailModel=MATERIAL、包材明细 materialCode=LMN230524001 哈哈包材 单价1.3、区间2061-12-01~2061-12-31）→ id=791 成功；同7维同区间再建 R4-DUP05-02 → 拦截「存在重复的报价【PSF000791】」。与预期一致（基准已删，delete 200）。",
};
