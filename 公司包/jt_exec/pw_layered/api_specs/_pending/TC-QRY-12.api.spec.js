// TC-QRY-12.api.spec.js — 仓内-R1 PASS 沉淀（API 通道）
// 源用例：财务需求2026_云仓_仓内作业价格_11.30_测试用例_v1.md · TC-QRY-12（P2）
// 断言口径：分页条数档位 10/20/50 生效（pageSize 入参 → 返回条数一致）
// 沉淀状态：草稿（未实跑）
module.exports = {
  id: 'TC-QRY-12',
  title: '列表分页条数档位 10/20/50 切换',
  tenant: '智冷仓链',
  taskId: 'TC-QRY-12',
  lineage: { 源UI用例: 'TC-QRY-12', 源步骤号: '1~3', 菜单: '仓链云仓-仓内作业价格', 租户: '智冷仓链' },
  steps: [
    { name: 'pageSize=10', method: 'POST', url: '/phecda/api/cwbms/quoteStorage/getPageList', body: { page: 1, pageSize: 10 }, asserts: [{ layer: 'L1' }, { layer: 'L3', path: 'data.pageSize', expect: 10, mode: 'numeric' }] },
    { name: 'pageSize=20', method: 'POST', url: '/phecda/api/cwbms/quoteStorage/getPageList', body: { page: 1, pageSize: 20 }, asserts: [{ layer: 'L1' }, { layer: 'L3', path: 'data.pageSize', expect: 20, mode: 'numeric' }] },
    { name: 'pageSize=50', method: 'POST', url: '/phecda/api/cwbms/quoteStorage/getPageList', body: { page: 1, pageSize: 50 }, asserts: [{ layer: 'L1' }, { layer: 'L3', path: 'data.pageSize', expect: 50, mode: 'numeric' }] },
  ],
};
