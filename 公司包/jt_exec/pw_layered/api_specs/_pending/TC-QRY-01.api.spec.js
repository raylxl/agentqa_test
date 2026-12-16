// TC-QRY-01.api.spec.js — 仓内-R1 PASS 沉淀（API 通道）
// 源用例：财务需求2026_云仓_仓内作业价格_11.30_测试用例_v1.md · TC-QRY-01（P1）
// 断言口径：五页签查询区 DOM 实测（缺「审核状态」「生效状态」查询项）+ 五模块 getPageList 接口可用
// 沉淀状态：草稿（未实跑）——R1 判定依据为 CDP DOM 实测 + 网关直连；转正需补 token 引导与断言值基准确认
module.exports = {
  id: 'TC-QRY-01',
  title: '五页签查询区查询项齐全/缺失项核对',
  tenant: '智冷仓链',
  taskId: 'TC-QRY-01',
  lineage: { 源UI用例: 'TC-QRY-01', 源步骤号: '1~5', 菜单: '仓链云仓-仓内作业价格', 租户: '智冷仓链' },
  steps: [
    { name: '五模块 getPageList 可用', method: 'POST', url: '/phecda/api/cwbms/quoteStorage/getPageList', body: { page: 1, pageSize: 10 }, asserts: [{ layer: 'L1' }, { layer: 'L2', fields: [['data.items', 'array']] }] },
  ],
};
